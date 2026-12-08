# TAT License Admin

## Local development

```sh
npm ci
npm run dev
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in the local
development environment. These are public client settings. Never set the
service-role key in the dashboard environment.

The dashboard signs in with Supabase Auth and uses authenticated Edge Functions
for application, license, request, profile, and audit-log operations. The
backend must have an `admin_profiles` record for each authorized user.

Run `npm run build` for a production build. Deployment is handled by
`.github/workflows/pages.yml` after the repository owner configures the public
GitHub Actions variables and enables Pages.
