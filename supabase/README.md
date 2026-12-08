# Supabase

## Apply database migrations

Install the Supabase CLI, authenticate through its official interface, link the
intended project, and run `supabase db push`. Do not commit access tokens or
service-role keys.

## Bootstrap the first administrator

Create the administrator account using Supabase Auth, then insert that user's
UUID into `public.admin_profiles` through the trusted Supabase SQL editor:

```sql
insert into public.admin_profiles (id, display_name, role)
values ('<AUTH_USER_UUID>', '<ADMIN_DISPLAY_NAME>', 'admin');
```

Only an existing `admin` can reset device bindings. Admin/operator roles can
review requests. Never expose the service-role key to an application or
dashboard bundle.

## Edge Function secrets

Set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
`LICENSE_KEY_HASH_SECRET`, and `LICENSE_TOKEN_PRIVATE_KEY` in the Supabase
project's server-side function secrets. The signing key is a base64-encoded
Ed25519 PKCS#8 private key. Embed only its raw 32-byte public key in SDK builds.
Use a high-entropy hashing secret and rotate signing keys with a planned
overlap period.

Set `CORS_ALLOWED_ORIGINS` to a comma-separated list of exact HTTPS web origins
that host the administrator dashboard (for example, the final GitHub Pages
origin after the repository and Pages URL are known). Do not use `*`, paths,
or a guessed repository URL. Native SDK requests without an `Origin` header
remain supported. Requests from browser origins are denied unless listed.

The Edge Functions enforce shared database-backed per-route/IP rate limits
using an HMAC of the gateway IP and route; no raw client IP is persisted.
Device-bound operations require a one-use, two-minute server challenge signed
by an ECDSA P-256 private key held in Android Keystore.

The migration intentionally grants no anonymous table access. Public SDK
requests must be validated and handled by Edge Functions using server-side
credentials. Administrative Edge Functions must verify the caller's Auth
session and role before using service-role database access.

Existing licenses or requests created before device keys were enabled cannot
be silently upgraded because the server has no proof for their prior binding.
After deploying the hardening migration, require re-enrollment: reset an
existing binding from the admin panel and have the client verify/register
again. For legacy pending requests, have the user clear the old local request
state and submit a fresh request; do not directly copy a new public key onto an
old row.
