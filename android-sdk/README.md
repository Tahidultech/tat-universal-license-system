# TAT Kotlin Android SDK

The Android library exposes a coroutine-first API, encrypted Android Keystore
state, server-side licensing calls, Ed25519 token verification, and the 72-hour
offline policy.

## Add the module

Include `android-sdk/license-core` as a Gradle module, then add:

```kotlin
implementation(project(":license-core"))
```

The module targets Android API 28+ and Java 17.

## Initialize and gate content

Initialize once from the host `Application` class, not an Activity, so the
configuration is present if Android recreates the process while the license
screen is open.

```kotlin
LicenseManager.initialize(
    context = applicationContext,
    configuration = LicenseConfiguration(
        supabaseUrl = "https://YOUR_PROJECT.supabase.co",
        publishableKey = "YOUR_SUPABASE_PUBLISHABLE_KEY",
        appCode = "TAT_REELS",
        packageName = packageName,
        verificationPublicKey = "BASE64_RAW_ED25519_PUBLIC_KEY",
    ),
)

lifecycleScope.launch {
    val result = LicenseManager.checkLicense(context)
    if (result.allowed) {
        showProtectedApplication()
    } else {
        showLicenseActivationScreen(result)
    }
}
```

`checkLicense` performs network work on `Dispatchers.IO`. The host app must keep
protected UI hidden unless `result.allowed` is true. Use
`submitRequest(...)` for request mode and `activatePrivateLicense(...)` for
private mode. Do not persist private keys or log them.

## UI

`LicenseResult` is intentionally UI-neutral so applications can localize and
customize request, pending, private activation, expiry, blocked, and offline
screens. For the built-in native screens, start the gate with
`LicenseGateActivity.createIntent(context, ProtectedActivity::class.java)` and
finish the launcher activity. The protected Activity is launched only after
successful verification.

The signing public key is base64 for the raw 32-byte Ed25519 key. Never package
the server signing private key or service-role key.
