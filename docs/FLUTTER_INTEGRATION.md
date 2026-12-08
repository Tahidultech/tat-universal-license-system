# Flutter SDK integration

The reusable Flutter package is under `flutter-sdk/`. Configure the Supabase
project URL, publishable key, app code, package name, and pinned Ed25519 public
key. Android ID access is provided by the Android platform channel; Flutter
code must not assume a generic Dart API can read it.

The Android plugin stores an ECDSA P-256 device key in Android Keystore and
signs the server challenges used for registration, request submission/status,
private activation, and verification. The SDK binds signed offline tokens to
that key and fails closed if the key is unavailable or has changed.

Do not open protected screens until the SDK returns an allowed result. Keep
private license keys transient, use secure storage for installation/license
state, and enforce the 72-hour signed-token expiry offline. See the package
README for setup and current implementation status.
