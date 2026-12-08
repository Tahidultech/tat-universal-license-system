# Database

Apply migrations in `supabase/migrations/` with `supabase db push`.

The initial migration creates the application, license, request, audit-log,
and administrator-profile tables; checks and indexes; update-time triggers; RLS
policies; and service-role-only RPCs for registration, request submission,
private activation, request review, and binding reset.

Anonymous table access is revoked. Authenticated administrators and operators
can read management tables through RLS; there are no direct authenticated write
policies. Edge Functions validate each administrator and use service-role
access for mutations.

Create Auth users through Supabase Auth. Promote the initial trusted account
through the SQL editor using the steps in `supabase/README.md`. Do not add a
public signup path to the administrator dashboard.

Key hashes are keyed HMAC-SHA-256 values rather than plain SHA-256 digests, so
the server-side `LICENSE_KEY_HASH_SECRET` is required both to create and
activate keys. Back up and rotate the secret carefully; changing it without a
migration makes existing keys unusable.
