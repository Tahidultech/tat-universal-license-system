# Security

## Secrets

- Never put a Supabase service-role key, license hashing secret, or signing
  private key in an SDK, dashboard bundle, repository, or GitHub Pages secret
  consumed by client-side code.
- The web client uses only the Supabase publishable key.
- Configure server-only secrets in Supabase Edge Function secrets.
- Store private license keys only as keyed HMAC-SHA-256 hashes. Show a newly
  generated key once; the server cannot recover it.
- Signing uses Ed25519. The server private key is base64-encoded PKCS#8; SDKs
  pin the corresponding raw public key.

## Authorization and data exposure

- All tables have RLS enabled, and anonymous table privileges are revoked.
- Mobile licensing APIs use service-role database operations only after
  validating app, mode, state, expiry, and device binding.
- Every administrative handler obtains the user from the supplied Auth access
  token and checks their profile role server-side.
- The `admin_profiles` table has no client write policy. Bootstrap and role
  changes require a trusted database operator.
- Do not enable client-side direct mutations. Record administrative changes in
  `license_logs`.
- CORS allows only exact origins listed in the server-side
  `CORS_ALLOWED_ORIGINS` setting. It never uses a wildcard.
- Edge Function requests use atomic database-backed per-route/IP rate limits.
  The limiter stores an HMAC-derived bucket key, not the raw IP.
- Admin functions authenticate the current Supabase Auth access token and
  load the caller's current admin role for each operation. Read-only and
  mutation roles are checked separately; binding reset requires `admin`.

## Device and token boundaries

- Android ID is app/platform controlled, not immutable hardware identity; it is
  HMAC-hashed on the server before persistence.
- The SDK creates an ECDSA P-256 key pair in Android Keystore. Registration,
  request, activation, status, and verification operations require a
  short-lived, single-use server challenge signed by the non-exportable key.
- Signed tokens include a fingerprint of the bound device public key. Offline
  checks verify the token signature, key fingerprint, local Keystore key
  availability, binding version, app/license/status, expiry, and 72-hour cap.
- A binding reset increments `binding_version` and removes the old binding.
- Signed tokens are valid for at most 72 hours. Offline revocation detection is
  impossible until reconnection; local clock rollback protections reduce but
  cannot eliminate tampering on a fully controlled device.
- Do not grant access on malformed, expired, wrong-app, wrong-device, or
  unverifiable cached tokens.

## Operational hardening still required before production

- Set up secret rotation, signing-key overlap, backups, alerts, and audit-log
  retention.
- Configure and verify the exact production dashboard origin in
  `CORS_ALLOWED_ORIGINS`.
- Run integration tests against a non-production Supabase project. Offline
  revocation remains unobservable until the signed token expires or the
  device reconnects.
