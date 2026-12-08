enum LicenseMode { open, request, private }

enum LicenseState {
  allowed,
  requestRequired,
  pending,
  denied,
  privateActivationRequired,
  expired,
  deactivated,
  revoked,
  deviceNotAuthorized,
  applicationDisabled,
  verificationRequired,
  error,
}

class LicenseResult {
  const LicenseResult({
    required this.state,
    required this.mode,
    this.message,
    this.licenseId,
    this.requestId,
    this.deviceUuid,
    this.offline = false,
  });

  final LicenseState state;
  final LicenseMode? mode;
  final String? message;
  final String? licenseId;
  final String? requestId;
  final String? deviceUuid;
  final bool offline;

  bool get allowed => state == LicenseState.allowed;
}
