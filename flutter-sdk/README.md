# TAT Flutter License SDK

This package provides Android installation identity, secure state storage,
license API calls, Ed25519 token verification, and a reusable gate widget.

## Setup

Add the package to the host app, then initialize before building protected UI:

```dart
await LicenseManager.initialize(
  supabaseUrl: 'https://YOUR_PROJECT.supabase.co',
  publishableKey: 'YOUR_SUPABASE_PUBLISHABLE_KEY',
  appCode: 'TAT_REELS',
  verificationPublicKey: 'BASE64_RAW_ED25519_PUBLIC_KEY',
);

final result = await LicenseManager.checkLicense();
```

`package_info_plus` reads the installed package name. The Android plugin reads
Android ID through `Settings.Secure`; Android ID is not treated as immutable
hardware identity. Device UUID and verification state are held in
`flutter_secure_storage`.

Wrap the application root with `LicenseGate(child: const MainApp())` to keep
protected UI hidden until verification succeeds. The widget includes request
and private-key entry forms. Applications can instead call `checkLicense()`,
`submitRequest(...)`, and `activatePrivateLicense(...)` and provide their own
screens.

## Signed offline token

Supply only the server's base64-encoded 32-byte Ed25519 public key. The SDK
validates the JWT signature and the app, license, device, status, issue time,
and 72-hour expiry before allowing offline access. Set up a key rotation plan
before changing the pinned key. Offline revocations are only observed after
reconnection.

## Tests

Run `flutter pub get`, `flutter analyze`, and `flutter test` from this folder.
Integration tests require a dedicated non-production Supabase project.
