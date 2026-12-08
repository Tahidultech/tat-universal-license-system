import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:cryptography/cryptography.dart';
import 'package:http/http.dart' as http;
import 'package:package_info_plus/package_info_plus.dart';

import 'license_result.dart';
import 'license_token_verifier.dart';

class LicenseApiException implements Exception {
  const LicenseApiException(this.code, [this.statusCode]);

  final String code;
  final int? statusCode;

  @override
  String toString() => code;
}

class LicenseManager {
  LicenseManager._({
    required String supabaseUrl,
    required String publishableKey,
    required String appCode,
    required String packageName,
    required String publicKey,
    required http.Client client,
  })  : _baseUrl = supabaseUrl.replaceFirst(RegExp(r'/+$'), ''),
        _publishableKey = publishableKey,
        _appCode = appCode,
        _packageName = packageName,
        _publicKey = publicKey,
        _client = client,
        _storage = const FlutterSecureStorage();

  static LicenseManager? _instance;

  static Future<void> initialize({
    required String supabaseUrl,
    required String publishableKey,
    required String appCode,
    required String verificationPublicKey,
    String? packageName,
    http.Client? httpClient,
  }) async {
    final parsedUrl = Uri.tryParse(supabaseUrl);
    if (parsedUrl == null || parsedUrl.scheme != 'https' || parsedUrl.host.isEmpty) {
      throw ArgumentError.value(supabaseUrl, 'supabaseUrl', 'Must be an absolute URL.');
    }
    final resolvedPackage = packageName ?? (await PackageInfo.fromPlatform()).packageName;
    if (publishableKey.isEmpty || appCode.isEmpty || resolvedPackage.isEmpty) {
      throw ArgumentError('publishableKey, appCode, and package name are required.');
    }
    final key = base64.decode(base64.normalize(verificationPublicKey));
    if (key.length != 32) {
      throw ArgumentError.value(
        verificationPublicKey,
        'verificationPublicKey',
        'Expected a base64-encoded 32-byte Ed25519 public key.',
      );
    }
    _instance = LicenseManager._(
      supabaseUrl: supabaseUrl,
      publishableKey: publishableKey,
      appCode: appCode,
      packageName: resolvedPackage,
      publicKey: verificationPublicKey,
      client: httpClient ?? http.Client(),
    );
  }

  static LicenseManager get _current =>
      _instance ?? (throw StateError('Call LicenseManager.initialize first.'));

  static Future<LicenseResult> checkLicense() => _current._checkLicense();

  static Future<LicenseResult> submitRequest({
    required String username,
    required String phone,
    required String email,
    required String organisation,
    String? note,
  }) =>
      _current._submitRequest(
        username: username,
        phone: phone,
        email: email,
        organisation: organisation,
        note: note,
      );

  static Future<LicenseResult> activatePrivateLicense(String licenseKey) =>
      _current._activatePrivateLicense(licenseKey);

  static Future<LicenseResult> retryRequestStatus() => _current._checkLicense();

  final String _baseUrl;
  final String _publishableKey;
  final String _appCode;
  final String _packageName;
  final String _publicKey;
  final http.Client _client;
  final FlutterSecureStorage _storage;

  String get _installationKey => 'tat-license.$_appCode';

  Future<LicenseResult> _checkLicense() async {
    final saved = await _readState();
    try {
      final config = await _post('check-app', {
        'app_code': _appCode,
        'package_name': _packageName,
      });
      final mode = _parseMode(config['security_mode']);
      if (config['is_active'] != true) {
        return _result(LicenseState.applicationDisabled, mode);
      }

      var deviceUuid = saved['device_uuid'] as String?;
      var licenseId = saved['license_id'] as String?;
      var requestId = saved['request_id'] as String?;

      if (mode == LicenseMode.private && licenseId == null) {
        return _result(LicenseState.privateActivationRequired, mode);
      }
      if (deviceUuid == null) {
        deviceUuid = await _newDeviceUuid();
        await _writeState({...saved, 'device_uuid': deviceUuid});
      }

      if (mode == LicenseMode.request && licenseId == null) {
        if (requestId == null) {
          return _result(
            LicenseState.requestRequired,
            mode,
            deviceUuid: deviceUuid,
          );
        }
        final proof = await _deviceProof('request-status', deviceUuid);
        final status = await _post('check-request-status', {
          'app_code': _appCode,
          'package_name': _packageName,
          'device_uuid': deviceUuid,
          ...proof,
        });
        final requestStatus = status['status'];
        if (requestStatus == 'PENDING') {
          return _result(
            LicenseState.pending,
            mode,
            requestId: status['request_id'] as String? ?? requestId,
            deviceUuid: deviceUuid,
          );
        }
        if (requestStatus == 'DENIED') {
          return _result(
            LicenseState.denied,
            mode,
            requestId: status['request_id'] as String? ?? requestId,
            deviceUuid: deviceUuid,
          );
        }
        if (requestStatus == 'APPROVED' && status['license_id'] is String) {
          licenseId = status['license_id'] as String;
          await _writeState({...saved, 'device_uuid': deviceUuid, 'license_id': licenseId});
        } else {
          return _result(LicenseState.verificationRequired, mode, deviceUuid: deviceUuid);
        }
      }

      if (mode == LicenseMode.open && licenseId == null) {
        final proof = await _deviceProof('open-registration', deviceUuid);
        final registration = await _post('register-open-device', {
          'app_code': _appCode,
          'package_name': _packageName,
          'device_uuid': deviceUuid,
          'android_id': await _androidId(),
          ...proof,
        });
        return await _acceptOnline(registration, mode);
      }

      final proof = await _deviceProof('license-verification', deviceUuid);
      final verification = await _post('verify-license', {
        'app_code': _appCode,
        'package_name': _packageName,
        'license_id': licenseId,
        'device_uuid': deviceUuid,
        'android_id': await _androidId(),
        ...proof,
      });
      return await _acceptOnline(verification, mode);
    } on LicenseApiException catch (error) {
      return _result(_stateForError(error.code), _savedMode(saved), message: error.code);
    } on SocketException {
      return _offlineOrRequired(saved);
    } on http.ClientException {
      return _offlineOrRequired(saved);
    } on TimeoutException {
      return _offlineOrRequired(saved);
    } on PlatformException catch (error) {
      return _result(
        LicenseState.error,
        _savedMode(saved),
        message: 'DEVICE_IDENTIFIER_UNAVAILABLE: ${error.code}',
      );
    }
  }

  Future<LicenseResult> _submitRequest({
    required String username,
    required String phone,
    required String email,
    required String organisation,
    String? note,
  }) async {
    final saved = await _readState();
    final deviceUuid = saved['device_uuid'] as String?;
    if (deviceUuid == null) {
      return _result(LicenseState.verificationRequired, LicenseMode.request);
    }
    try {
      final proof = await _deviceProof('request-submit', deviceUuid);
      final response = await _post('submit-license-request', {
        'app_code': _appCode,
        'package_name': _packageName,
        'device_uuid': deviceUuid,
        'android_id': await _androidId(),
        'username': username.trim(),
        'phone': phone.trim(),
        'email': email.trim(),
        'organisation': organisation.trim(),
        'note': note?.trim(),
        ...proof,
      });
      final requestId = response['request_id'] as String;
      await _writeState({...saved, 'request_id': requestId, 'mode': 'request'});
      return _result(
        LicenseState.pending,
        LicenseMode.request,
        requestId: requestId,
        deviceUuid: deviceUuid,
      );
    } on LicenseApiException catch (error) {
      return _result(LicenseState.error, LicenseMode.request, message: error.code);
    } on SocketException {
      return _result(LicenseState.verificationRequired, LicenseMode.request);
    } on http.ClientException {
      return _result(LicenseState.verificationRequired, LicenseMode.request);
    } on TimeoutException {
      return _result(LicenseState.verificationRequired, LicenseMode.request);
    } on PlatformException catch (error) {
      return _result(LicenseState.error, LicenseMode.request, message: error.code);
    }
  }

  Future<LicenseResult> _activatePrivateLicense(String licenseKey) async {
    if (licenseKey.trim().isEmpty) {
      return _result(
        LicenseState.privateActivationRequired,
        LicenseMode.private,
        message: 'Enter a license key.',
      );
    }
    try {
      final saved = await _readState();
      final deviceUuid = saved['device_uuid'] as String? ?? await _newDeviceUuid();
      await _writeState({...saved, 'device_uuid': deviceUuid});
      final proof = await _deviceProof('private-activation', deviceUuid);
      final response = await _post('activate-private-license', {
        'app_code': _appCode,
        'package_name': _packageName,
        'device_uuid': deviceUuid,
        'android_id': await _androidId(),
        'license_key': licenseKey.trim(),
        ...proof,
      });
      return await _acceptOnline(response, LicenseMode.private);
    } on LicenseApiException catch (error) {
      return _result(_stateForError(error.code), LicenseMode.private, message: error.code);
    } on SocketException {
      return _result(LicenseState.verificationRequired, LicenseMode.private);
    } on http.ClientException {
      return _result(LicenseState.verificationRequired, LicenseMode.private);
    } on TimeoutException {
      return _result(LicenseState.verificationRequired, LicenseMode.private);
    } on PlatformException catch (error) {
      return _result(LicenseState.error, LicenseMode.private, message: error.code);
    }
  }

  Future<LicenseResult> _acceptOnline(
    Map<String, dynamic> response,
    LicenseMode mode,
  ) async {
    final token = response['token'];
    final licenseId = response['license_id'];
    final previous = await _readState();
    final deviceUuid = response['device_uuid'] ?? previous['device_uuid'];
    final resolvedDevice = deviceUuid ?? previous['device_uuid'];
    if (token is! String || licenseId is! String || resolvedDevice is! String) {
      return _result(LicenseState.verificationRequired, mode, message: 'INVALID_SERVER_RESPONSE');
    }
    final claims = await _verifyToken(token);
    if (claims == null ||
        claims['app_code'] != _appCode ||
        claims['license_id'] != licenseId ||
        claims['device_uuid'] != resolvedDevice ||
        claims['binding_version'] is! int ||
        claims['security_mode'] != mode.name ||
        claims['device_key_fingerprint'] != await _deviceKeyFingerprint() ||
        claims['status'] != 'APPROVED' ||
        claims['app_active'] != true) {
      return _result(LicenseState.verificationRequired, mode, message: 'INVALID_VERIFICATION_TOKEN');
    }

    final now = DateTime.now().millisecondsSinceEpoch;
    final issuedAt = claims['iat'];
    final expiresAt = claims['exp'];
    final nowSeconds = now ~/ 1000;
    if (issuedAt is! int ||
        expiresAt is! int ||
        expiresAt <= nowSeconds ||
        issuedAt > nowSeconds + 60 ||
        expiresAt - issuedAt > const Duration(hours: 72).inSeconds) {
      return _result(LicenseState.verificationRequired, mode, message: 'INVALID_VERIFICATION_TOKEN');
    }
    await _writeState({
      ...previous,
      'mode': mode.name,
      'license_id': licenseId,
      'device_uuid': resolvedDevice,
      'binding_version': claims['binding_version'],
      'token': token,
      'last_seen_epoch_ms': now,
      if (response['request_id'] is String) 'request_id': response['request_id'],
      if (mode == LicenseMode.private) 'request_id': null,
    });
    return _result(
      LicenseState.allowed,
      mode,
      licenseId: licenseId,
      deviceUuid: resolvedDevice,
    );
  }

  Future<LicenseResult> _offlineOrRequired(Map<String, dynamic> saved) async {
    final mode = _savedMode(saved);
    final token = saved['token'];
    if (token is! String) {
      if (mode == LicenseMode.request && saved['request_id'] is String) {
        return _result(
          LicenseState.pending,
          mode,
          requestId: saved['request_id'] as String,
          deviceUuid: saved['device_uuid'] as String?,
        );
      }
      return _result(LicenseState.verificationRequired, mode);
    }
    final claims = await _verifyToken(token);
    final challenge = base64UrlEncode(
      List<int>.generate(32, (_) => Random.secure().nextInt(256)),
    ).replaceAll('=', '');
    final now = DateTime.now().millisecondsSinceEpoch;
    final previousTime = saved['last_seen_epoch_ms'];
    if (claims == null ||
        previousTime is! int ||
        now < previousTime ||
        claims['app_code'] != _appCode ||
        claims['license_id'] != saved['license_id'] ||
        claims['device_uuid'] != saved['device_uuid'] ||
        claims['binding_version'] != saved['binding_version'] ||
        claims['security_mode'] != mode?.name ||
        claims['device_key_fingerprint'] != await _deviceKeyFingerprint() ||
        claims['status'] != 'APPROVED' ||
        claims['app_active'] != true) {
      return _result(LicenseState.verificationRequired, mode);
    }
    final locallyVerified = await const MethodChannel('tat_license_sdk/device')
        .invokeMethod<bool>('verifyDeviceChallenge', {'payload': challenge});
    if (locallyVerified != true) {
      return _result(LicenseState.verificationRequired, mode);
    }
    final issuedAt = claims['iat'];
    final expiresAt = claims['exp'];
    final nowSeconds = now ~/ 1000;
    if (claims['security_mode'] != mode?.name ||
        issuedAt is! int ||
        expiresAt is! int ||
        issuedAt > nowSeconds + 60 ||
        expiresAt <= nowSeconds ||
        expiresAt - issuedAt > const Duration(hours: 72).inSeconds) {
      return _result(LicenseState.verificationRequired, mode);
    }
    await _writeState({...saved, 'last_seen_epoch_ms': now});
    return _result(
      LicenseState.allowed,
      mode,
      licenseId: saved['license_id'] as String?,
      deviceUuid: saved['device_uuid'] as String?,
      offline: true,
    );
  }

  Future<Map<String, dynamic>?> _verifyToken(String token) async {
    return LicenseTokenVerifier.verify(
      token: token,
      rawPublicKeyBase64: _publicKey,
    );
  }

  Future<Map<String, dynamic>> _post(
    String function,
    Map<String, dynamic> body,
  ) async {
    final uri = Uri.parse('$_baseUrl/functions/v1/$function');
    final response = await _client
        .post(
          uri,
          headers: {
            'Content-Type': 'application/json',
            'apikey': _publishableKey,
            'Authorization': 'Bearer $_publishableKey',
          },
          body: jsonEncode(body),
        )
        .timeout(const Duration(seconds: 15));
    dynamic decoded;
    try {
      decoded = jsonDecode(response.body);
    } on FormatException {
      throw LicenseApiException('INVALID_SERVER_RESPONSE', response.statusCode);
    }
    if (decoded is! Map<String, dynamic>) {
      throw LicenseApiException('INVALID_SERVER_RESPONSE', response.statusCode);
    }
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw LicenseApiException(
        decoded['error'] is String ? decoded['error'] as String : 'HTTP_${response.statusCode}',
        response.statusCode,
      );
    }
    if (decoded['data'] is! Map<String, dynamic>) {
      throw LicenseApiException('INVALID_SERVER_RESPONSE', response.statusCode);
    }
    return decoded['data'] as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> _deviceProof(String purpose, String deviceUuid) async {
    final challenge = await _post('create-device-challenge', {
      'app_code': _appCode,
      'package_name': _packageName,
      'device_uuid': deviceUuid,
      'purpose': purpose,
    });
    final signingPayload = challenge['signing_payload'];
    final challengeId = challenge['challenge_id'];
    final nonce = challenge['challenge'];
    if (signingPayload is! String || challengeId is! String || nonce is! String) {
      throw const LicenseApiException('INVALID_SERVER_RESPONSE');
    }
    final key = await const MethodChannel('tat_license_sdk/device')
        .invokeMethod<String>('devicePublicKey');
    final signature = await const MethodChannel('tat_license_sdk/device')
        .invokeMethod<String>('signDeviceChallenge', {'payload': signingPayload});
    if (key == null || signature == null) {
      throw const LicenseApiException('DEVICE_KEY_UNAVAILABLE');
    }
    return {
      'challenge_id': challengeId,
      'challenge': nonce,
      'device_public_key': key,
      'device_signature': signature,
    };
  }

  Future<String> _deviceKeyFingerprint() async {
    final key = await const MethodChannel('tat_license_sdk/device')
        .invokeMethod<String>('devicePublicKey');
    if (key == null) throw const LicenseApiException('DEVICE_KEY_UNAVAILABLE');
    final bytes = await Sha256().hash(base64.decode(key));
    return base64UrlEncode(bytes.bytes).replaceAll('=', '');
  }

  Future<String> _androidId() async {
    final value = await const MethodChannel('tat_license_sdk/device')
        .invokeMethod<String>('androidId');
    if (value == null || value.isEmpty) {
      throw PlatformException(code: 'ANDROID_ID_UNAVAILABLE');
    }
    return value;
  }

  Future<String> _newDeviceUuid() async {
    final uuid = await const MethodChannel('tat_license_sdk/device')
        .invokeMethod<String>('newUuid');
    if (uuid == null || uuid.isEmpty) {
      throw PlatformException(code: 'DEVICE_UUID_UNAVAILABLE');
    }
    return uuid;
  }

  Future<Map<String, dynamic>> _readState() async {
    final raw = await _storage.read(key: _installationKey);
    if (raw == null) return <String, dynamic>{};
    try {
      final decoded = jsonDecode(raw);
      return decoded is Map<String, dynamic> ? decoded : <String, dynamic>{};
    } on FormatException {
      await _storage.delete(key: _installationKey);
      return <String, dynamic>{};
    }
  }

  Future<void> _writeState(Map<String, dynamic> state) =>
      _storage.write(key: _installationKey, value: jsonEncode(state));

  LicenseMode _parseMode(Object? value) => switch (value) {
        'open' => LicenseMode.open,
        'request' => LicenseMode.request,
        'private' => LicenseMode.private,
        _ => throw const LicenseApiException('INVALID_SECURITY_MODE'),
      };

  LicenseMode? _savedMode(Map<String, dynamic> saved) {
    return switch (saved['mode']) {
      'open' => LicenseMode.open,
      'request' => LicenseMode.request,
      'private' => LicenseMode.private,
      _ => null,
    };
  }

  LicenseResult _result(
    LicenseState state,
    LicenseMode? mode, {
    String? message,
    String? licenseId,
    String? requestId,
    String? deviceUuid,
    bool offline = false,
  }) =>
      LicenseResult(
        state: state,
        mode: mode,
        message: message,
        licenseId: licenseId,
        requestId: requestId,
        deviceUuid: deviceUuid,
        offline: offline,
      );

  LicenseState _stateForError(String error) {
    if (error.contains('EXPIRED')) return LicenseState.expired;
    if (error.contains('REVOKED')) return LicenseState.revoked;
    if (error.contains('DEVICE_')) return LicenseState.deviceNotAuthorized;
    if (error.contains('DEACTIVATED') || error.contains('NOT_FOUND')) {
      return LicenseState.deactivated;
    }
    if (error.contains('APPLICATION_DISABLED')) return LicenseState.applicationDisabled;
    if (error.contains('SECURITY_MODE_MISMATCH')) {
      return LicenseState.privateActivationRequired;
    }
    if (error.contains('KEY_RESET') || error.contains('USED') || error.contains('INVALID')) {
      return LicenseState.privateActivationRequired;
    }
    return LicenseState.error;
  }
}
