# Edge API Reference

All function calls use HTTPS `POST` with JSON and the Supabase publishable key
in the `apikey` header. Admin calls also require `Authorization: Bearer
<Supabase Auth access token>`. Responses use `{ "data": ... }` on success and
`{ "error": "CODE" }` on failure.

| Function | Client request / result |
|---|---|
| `check-app` | `app_code`, `package_name`; returns active app configuration |
| `create-device-challenge` | `app_code`, `package_name`, `device_uuid`, `purpose`; returns a two-minute, one-use challenge to sign with the Android Keystore device key |
| `register-open-device` | `app_code`, `package_name`, `device_uuid`, `android_id`, and signed `open-registration` proof; returns license id and signed token |
| `submit-license-request` | app/device identifiers, signed `request-submit` proof, and username, phone, email, organisation, optional note; returns request id and status |
| `check-request-status` | `app_code`, `device_uuid`, signed `request-status` proof; returns request state and associated license id |
| `activate-private-license` | `app_code`, `package_name`, `device_uuid`, `android_id`, `license_key`, and signed `private-activation` proof; returns license id and signed token |
| `verify-license` | `app_code`, `license_id`, `device_uuid`, `android_id`, and signed `license-verification` proof; validates current server state and returns a fresh signed token |
| `admin-dashboard-stats` | Authenticated administrator; returns counts and recent activity |
| `admin-license-logs` | Authenticated administrator; returns recent audit events |
| `admin-manage-app` | `list`, `create`, `update`, or `archive` action |
| `admin-manage-license` | `list`, `create`, `activate`, `deactivate`, or `revoke` action |
| `admin-manage-request` | `list`, `approve`, or `deny` action |
| `admin-manage-profile` | `get` or update the current administrator's display name |
| `admin-reset-device-binding` | `license_id`; admin-only atomic reset |

Validation and authorization errors are returned as error codes. Never use a
client-supplied mode, activation result, role, or expiry as an authorization
decision. Requests are rate-limited per route and IP; browser origins must be
listed exactly in the server-side `CORS_ALLOWED_ORIGINS` configuration.
