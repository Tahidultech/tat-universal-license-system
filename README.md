# TAT Universal License System

A monorepo for a Supabase-backed license service, administrator dashboard, and
reusable Android SDKs for Kotlin and Flutter.

## Repository map

- `supabase/` — database migrations and Edge Functions
- `admin-panel/` — administrator web application
- `android-sdk/` — Kotlin Android library
- `flutter-sdk/` — Flutter package
- `docs/` — architecture, API, security, and integration documentation
- `DEVELOPMENT_STATUS.md` — implementation status and environment constraints

## Security model

Mobile SDKs call Edge Functions and do not receive a Supabase service-role key.
Administrative operations require an authenticated administrator and are
performed server-side. Private license keys are generated for one-time display
and only their keyed hash is stored. Signed offline verification is limited to
72 hours and bound to an Android Keystore device key. The Edge Functions apply
database-backed request throttles and exact-origin CORS restrictions; browser
origins must be configured on the Supabase project.

## Getting started

1. Review `DEVELOPMENT_STATUS.md` and `docs/SECURITY.md`.
2. Create a Supabase project and configure its URL and publishable key in each
   client; configure server-only secrets in the Supabase project environment.
3. Apply migrations with the Supabase CLI:

   ```sh
   supabase db push
   ```

4. Follow `supabase/README.md` to bootstrap the first administrator and deploy
   Edge Functions, including `create-device-challenge`.
5. Follow the platform-specific integration guides in `docs/`.

No Supabase project, GitHub repository, or deployment is configured by this
workspace yet.
