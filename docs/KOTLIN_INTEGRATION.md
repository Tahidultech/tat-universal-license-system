# Kotlin SDK integration

The reusable Android library is under `android-sdk/`. Configure the Supabase
project URL, publishable key, app code, package name, and pinned Ed25519 public
key in the host app. Keep device identifiers in encrypted local storage and do
not open protected screens until the SDK returns an allowed result.

The SDK generates its ECDSA P-256 device key in Android Keystore and signs
short-lived server challenges during activation, request, status, and
verification calls. Do not copy or migrate the app's local license state to
another device; a moved state will not have the corresponding private key.

Request-mode screens must collect username, phone, email, and organisation.
Private-mode keys should be sent only over TLS and never logged or persisted in
plaintext. See the SDK README for setup and current implementation status.
