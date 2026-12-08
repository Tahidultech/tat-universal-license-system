# Architecture

## Trust boundaries

1. Android apps keep only the Supabase URL, publishable key, local installation
   identifier, and pinned signing public key.
2. Mobile clients call public licensing Edge Functions over HTTPS. The functions
   validate the app code, package name, security mode, license state, expiry,
   and device binding on every online verification.
3. Administrative functions validate the Supabase Auth access token and look
   up the caller's `admin_profiles` role before any service-role operation.
4. PostgreSQL RLS denies anonymous access. Authenticated administrators have
   read-only direct access; application writes use Edge Functions.
5. License verification tokens are Ed25519-signed, expire 72 hours after issue,
   and include the license's binding version.

## Request flows

- **Open:** client creates and stores an installation UUID; `register-open-device`
  upserts exactly one active license for `(app_code, device_uuid)`.
- **Request:** client submits validated contact details; a partial unique index
  ensures one pending request per `(app_code, device_uuid)`. An administrator
  review RPC atomically changes the request and creates/activates its license.
- **Private:** administrator creates a high-entropy key and sees it once.
  PostgreSQL stores only an HMAC-SHA-256 hash. Activation locks the license row
  and atomically consumes it while assigning a server-generated device UUID.
- **Offline:** SDKs verify the Ed25519 signature locally and enforce the signed
  72-hour expiry. Revocations are observed on the next online verification.

## Deployment shape

Supabase hosts PostgreSQL and Edge Functions. `admin-panel/` is a static React
application intended for GitHub Pages. Kotlin and Flutter SDKs are separate
reusable packages and are not published by this repository automatically.
