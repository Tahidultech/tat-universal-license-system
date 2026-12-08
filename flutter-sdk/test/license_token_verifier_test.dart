import 'dart:convert';

import 'package:cryptography/cryptography.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tat_license_sdk/src/license_token_verifier.dart';

void main() {
  test('verifies a valid Ed25519 license token', () async {
    final algorithm = Ed25519();
    final keyPair = await algorithm.newKeyPair();
    final publicKey = await keyPair.extractPublicKey();
    final header = _base64Url(jsonEncode({'alg': 'EdDSA', 'typ': 'JWT'}));
    final payload = _base64Url(jsonEncode({
      'app_code': 'TAT_SAMPLE',
      'status': 'APPROVED',
      'binding_version': 1,
    }));
    final content = '$header.$payload';
    final signature = await algorithm.sign(
      utf8.encode(content),
      keyPair: keyPair,
    );
    final token = '$content.${_base64UrlBytes(signature.bytes)}';

    final claims = await LicenseTokenVerifier.verify(
      token: token,
      rawPublicKeyBase64: base64.encode(publicKey.bytes),
    );

    expect(claims?['app_code'], 'TAT_SAMPLE');
    expect(claims?['binding_version'], 1);
  });

  test('rejects a payload changed after signing', () async {
    final algorithm = Ed25519();
    final keyPair = await algorithm.newKeyPair();
    final publicKey = await keyPair.extractPublicKey();
    final header = _base64Url(jsonEncode({'alg': 'EdDSA', 'typ': 'JWT'}));
    final payload = _base64Url(jsonEncode({'status': 'APPROVED'}));
    final content = '$header.$payload';
    final signature = await algorithm.sign(utf8.encode(content), keyPair: keyPair);
    final changedPayload = _base64Url(jsonEncode({'status': 'REVOKED'}));

    final result = await LicenseTokenVerifier.verify(
      token: '$header.$changedPayload.${_base64UrlBytes(signature.bytes)}',
      rawPublicKeyBase64: base64.encode(publicKey.bytes),
    );

    expect(result, isNull);
  });
}

String _base64Url(String value) => _base64UrlBytes(utf8.encode(value));

String _base64UrlBytes(List<int> value) =>
    base64Url.encode(value).replaceAll('=', '');
