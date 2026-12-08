import 'dart:convert';

import 'package:cryptography/cryptography.dart';

class LicenseTokenVerifier {
  const LicenseTokenVerifier._();

  static Future<Map<String, dynamic>?> verify({
    required String token,
    required String rawPublicKeyBase64,
  }) async {
    try {
      final parts = token.split('.');
      if (parts.length != 3) return null;
      final header = _decodeJson(parts[0]);
      if (header['alg'] != 'EdDSA' || header['typ'] != 'JWT') return null;
      final publicBytes = base64.decode(base64.normalize(rawPublicKeyBase64));
      final signatureBytes = _decodeBase64(parts[2]);
      final algorithm = Ed25519();
      final publicKey = SimplePublicKey(publicBytes, type: KeyPairType.ed25519);
      final valid = await algorithm.verify(
        utf8.encode('${parts[0]}.${parts[1]}'),
        signature: Signature(signatureBytes, publicKey: publicKey),
      );
      if (!valid) return null;
      return _decodeJson(parts[1]);
    } on FormatException {
      return null;
    } on ArgumentError {
      return null;
    }
  }

  static Map<String, dynamic> _decodeJson(String segment) {
    final decoded = jsonDecode(utf8.decode(_decodeBase64(segment)));
    if (decoded is! Map<String, dynamic>) {
      throw const FormatException('Expected a JSON object.');
    }
    return decoded;
  }

  static List<int> _decodeBase64(String segment) =>
      base64Url.decode(base64Url.normalize(segment));
}
