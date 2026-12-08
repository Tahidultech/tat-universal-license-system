# Development Status

## Project

TAT Universal License System — centralized licensing for Android applications
using Kotlin and Flutter.

## Environment inspection

- Workspace was initially empty; the project is not currently a Git repository.
- Git is installed; no repository has been initialized or published.
- Flutter 3.50.1 and Dart 3.14.0 are installed.
- Java 17 and a cached Gradle 8.9 wrapper are available.
- Node.js 26.14.0, npm 11.21.3, and Deno are installed. On this Windows setup,
  npm builds use `npm.cmd` with `C:\Program Files\nodejs` prepended to `PATH`.
- Supabase CLI, Docker, and `psql` are unavailable; SQL validation uses a parser
  and does not execute migrations against PostgreSQL.
- GitHub CLI is authenticated, but no GitHub operation has been authorized.
- No Supabase URL or keys are configured in the environment.
- No credentials or external account access have been assumed.

## Implementation plan and progress

| Phase | Scope | Status |
|---|---|---|
| 1 | Initialize the monorepo and inspect local tooling | Complete |
| 2 | PostgreSQL schema, RLS, indexes, and atomic licensing operations | Implemented; SQL parsed |
| 3 | Secure Supabase Edge Functions and API validation | Implemented; Deno type-check passed |
| 4 | Admin dashboard and production build | Implemented; production build passed |
| 5 | Reusable Kotlin Android SDK | Implemented; Android sample build passed after key binding |
| 6 | Reusable Flutter SDK | Implemented; analysis, tests, and APK build passed after key binding |
| 7 | Integration examples and test applications | Implemented; Android sample builds |
| 8 | Security review, tests, fixes, and documentation | Local hardening implemented and validated; live-backend checks pending |
| 9 | GitHub preparation and deployment instructions | Prepared; not published or deployed |

## Constraints and decisions

- All application-client access will go through Edge Functions; no anonymous
  table policies will be introduced.
- Administrator bootstrap must be an explicit, documented database operation.
- Private license keys and signing secrets must remain server-side.
- Deployment and publishing will not occur without explicit authorization.
- No Supabase project identifiers or credentials were supplied. No Supabase
  project was linked, no migration was applied to a database, and no function
  was deployed or integration-tested.
- No Git repository exists in this folder. GitHub CLI authentication is
  available, but no repository was created and no code was pushed.

## Remaining production requirements

- Configure and explicitly link a real Supabase project, install server-only
  signing/hash secrets, bootstrap the first admin, apply migrations, and deploy
  all Edge Functions. None of these live steps have been performed.
- Run database-backed tests against that non-production project for OPEN,
  REQUEST, and PRIVATE flows; rate-limit concurrency; one-license/one-device;
  binding reset; administrator role denial; expiry; deactivation; and offline
  verification.
- Confirm the deployed Edge runtime supplies a trustworthy client-IP header
  used by the rate limiter, set exact `CORS_ALLOWED_ORIGINS`, and monitor
  throttling/abuse.
- Legacy licenses/requests without a device public key fail closed after the
  hardening migration. Re-enroll existing installations via admin binding
  reset; legacy pending requests must be resubmitted with the updated SDK.
- Offline revocation cannot be observed while disconnected. A token remains
  usable only until its signed expiry (at most 72 hours and no later than
  license expiry); local clock rollback checks cannot defeat a fully controlled
  device.
- Configure exact GitHub repository variables `SUPABASE_URL` and
  `SUPABASE_PUBLISHABLE_KEY`, enable Pages after repository details are known,
  and set the matching server-side CORS origin. No repository was created,
  pushed, or published.
- Plan signing-key rotation/overlap, backups, alerts, and audit-log retention
  before using production data.

## Work log

- Phase 1: inspected the empty workspace; confirmed Flutter, Dart, Java,
  Android SDK, Git, GitHub CLI, and available build prerequisites.
- Phase 2: added tables, constraints, indexes, RLS, audit logging, and
  transaction-safe RPCs for registration, requests, private activation,
  review, and binding reset; PostgreSQL parser accepted the migration.
- Phase 3: added the requested client and admin Edge Function endpoints, shared
  validation/auth/HMAC/Ed25519 utilities, and passed `deno check`.
- Phase 4: implemented Auth-backed React dashboard and static Pages workflow;
  `npm ci` and `npm run build` succeeded.
- Phases 5–7: added Kotlin and Flutter SDKs, native request/activation screens,
  sample apps, and Ed25519 token checks. Kotlin `assembleDebug`, Flutter
  `analyze`, Flutter tests, example tests, and Flutter debug APK build passed.
- Phase 8: static validation is complete for available tooling. Live Supabase
  behavior and deployment remain blocked on project setup and administrator
  authorization.
- Security hardening: added atomic database-backed per-route/IP rate limits,
  exact-origin CORS enforcement, single-use two-minute device challenges,
  ECDSA P-256 Android Keystore proof across all three licensing modes,
  public-key-bound offline tokens, safe binding conflict handling, and
  production Pages variable validation. Existing direct table grants are
  explicitly revoked from `PUBLIC`, `anon`, and `authenticated`.
- Security test/build results: Deno checked all 14 Edge Function entrypoints;
  six local Deno tests passed (device signature/tamper, exact CORS, role
  policy, 72-hour expiry cap, license-expiry cap, and expired-license reject);
  both SQL migrations and the SQL security-contract test parsed; Kotlin
  `assembleDebug`, Flutter analysis/tests and example APK build, and the
  dashboard production build passed.
- Not verified locally: PostgreSQL migration execution, concurrent limiter
  behavior, live admin authorization, or end-to-end OPEN/REQUEST/PRIVATE
  lifecycle behavior. Those require a linked non-production Supabase project.
  The new pgTAP contract suite is ready for `supabase test db` but was not run
  because Supabase CLI, Docker, and PostgreSQL are unavailable.
- Final local readiness rerun: Deno checked all 14 Edge Function entrypoints
  and all six Deno tests passed; both SQL migrations and the SQL security
  contract parsed; Kotlin `assembleDebug`, Flutter SDK/example analysis and
  tests, Flutter debug APK, and dashboard production build passed. Node.js
  26.14.0, npm 11.21.3, and GitHub CLI authentication were confirmed. Supabase
  CLI and Docker remain unavailable; no project or repository was linked.
