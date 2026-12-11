# Founder demo access

The public founder demo is opt-in. It does not bypass workspace authorization: the backend creates a normal short-lived session for one dedicated demo account, and that account must have exactly one active `brokerage_admin` membership in a dedicated demo workspace. This gives the founder access to normal workspace operations without granting platform-wide access.

## Required deployment configuration

### Render (backend)

Set:

- `DEMO_MODE_ENABLED=true`
- `DEMO_USER_EMAIL=<dedicated-demo-account-email>`
- Keep `NODE_ENV=production`
- Keep `FRONTEND_URL` set to the exact Vercel origin, for example `https://ricoz-neobank.vercel.app`

Create a dedicated, verified, active user for the demo in the database. Give that user exactly one active membership, with role `brokerage_admin`, in a dedicated workspace populated only with demo/sample records. Do not reuse a real customer's account or workspace. The demo user must not have any other active workspace membership.

### Vercel (frontend)

Set:

- `NEXT_PUBLIC_DEMO_MODE=true`
- Keep `NEXT_PUBLIC_API_BASE_URL` pointing to the Render backend.

Redeploy both services after setting the variables.

## Behaviour

- Opening the root URL automatically requests a demo session and loads the workspace; no login screen or credentials are needed.
- Existing workspace navigation and read views are available under the dedicated demo account.
- The demo account can use normal workspace features (including create, edit, approve, and export actions) only inside its dedicated demo workspace. It must contain no real customer data. Platform-wide access and workspace ownership transfer are not granted.
- The demo endpoint returns 404 unless explicitly enabled in production, and checks the configured account and its single `brokerage_admin` membership on every new demo session.
- Normal login and session handling remain unchanged when demo mode is disabled.

Disable public access by setting `DEMO_MODE_ENABLED=false` on Render and redeploying.
