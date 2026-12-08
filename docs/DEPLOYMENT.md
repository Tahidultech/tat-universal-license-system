# Deployment

## Supabase

1. Create a Supabase project through the official Supabase interface.
2. Install and authenticate the Supabase CLI; link the project explicitly.
3. Apply migrations with `supabase db push`.
4. Bootstrap the first administrator as described in `supabase/README.md`.
5. Configure the required server-side function secrets there.
6. Configure `CORS_ALLOWED_ORIGINS` with the exact production admin-dashboard
   origin once GitHub Pages has established it. Never set `*`.
7. Deploy all function entrypoints (or run `supabase functions deploy` to deploy
   the full functions directory):

   ```text
   check-app
   create-device-challenge
   register-open-device
   submit-license-request
   check-request-status
   activate-private-license
   verify-license
   admin-dashboard-stats
   admin-license-logs
   admin-manage-app
   admin-manage-license
   admin-manage-profile
   admin-manage-request
   admin-reset-device-binding
   ```

8. Test all three license modes and administrator roles against a non-production
   project before using real user data.

Run the database security contract tests in a local Supabase test stack with
`supabase start` followed by `supabase test db`. They cover direct table/RPC
permissions, rate-limit counters, challenge replay, open-device rebinding,
request approval key preservation, private activation/expiry, and admin-only
binding reset. These tests are present but have not run here because the
Supabase CLI and PostgreSQL test stack are unavailable.

For existing pre-hardening installations, do not auto-assign a new device
public key to an old license or request. Reset an existing license binding
through the admin panel and re-verify/register with the updated SDK. Legacy
pending requests must be cleared and submitted again so a fresh device
challenge binds the new key.

This repository does not contain project credentials and has not been deployed.

## Admin dashboard / GitHub Pages

Build `admin-panel/` with `npm ci` and `npm run build`. Configure
`VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` as build-time variables;
these values are public client configuration, not secrets. Never expose a
service-role key as a `VITE_` variable. The GitHub Pages workflow builds only
the static dashboard and does not deploy Supabase resources.

Repository publishing and GitHub Pages activation require explicit owner
approval and are not performed by this project setup.

Before enabling Pages, configure the GitHub repository variables
`SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. The workflow fails rather than
publishing a dashboard with missing configuration. The URL must use HTTPS.
These are public dashboard build values; never add service-role or signing
secrets as repository variables.

After the final Pages URL is known, add it to Supabase Auth's Site URL and
allowed redirect URLs. Set `CORS_ALLOWED_ORIGINS` to the URL's origin only
(scheme and host, without a repository path).

Generate the server signing keypair and hash secret in a trusted environment.
For example, OpenSSL can create an Ed25519 PEM key; convert the private key to
base64-encoded DER PKCS#8 for `LICENSE_TOKEN_PRIVATE_KEY`, and extract the
32-byte raw public key for SDK configuration. Generate
`LICENSE_KEY_HASH_SECRET` from at least 32 cryptographically random bytes.
Never paste either private value into this repository or a client build.
