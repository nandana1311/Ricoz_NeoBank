# FINBANK frontend

The frontend is a Next.js App Router application using TypeScript. It uses the
existing pinned Next.js 16.4.6 and React 19.3.0 versions. No authentication
secret belongs in a browser environment variable.

## Configure the API

Copy `.env.example` to `.env.local` and set `NEXT_PUBLIC_API_BASE_URL` to the
backend origin, without `/api/v1` (for example,
`http://localhost:5000`). This value is an API address, not a credential. Do
not put passwords, tokens, cookie values, or other secrets in `NEXT_PUBLIC_*`
variables.

The reusable client appends `/api/v1`, includes browser credentials, parses
the backend `{ data, meta, error }` envelope, and attaches the value of the
backend's readable `__Host-ricoz_csrf` or `ricoz_csrf_dev` cookie as
`X-CSRF-Token` on unsafe requests when the cookie is present. The login page
uses the existing `POST /api/v1/auth/login`, then fetches the authenticated
identity from `GET /api/v1/auth/me`. The app checks `/me` on startup to restore
an existing session and uses `POST /api/v1/auth/logout` to sign out. The
backend-managed HttpOnly session cookie is the only session credential; user
and selected-workspace state is held in React memory and is never copied to
browser storage. The UI does not simulate a session or provide a registration
link. After authentication, the app loads active workspaces and either offers
workspace setup or shows the workspace selector.

Login and logout use the backend's cookie and CSRF contract. Login sends
credentials with `credentials: "include"`; logout also sends
`X-CSRF-Token` copied from the readable CSRF cookie when available. `/me`
requests use `cache: "no-store"`. If logout fails, the UI keeps the user
signed in and shows a retryable error instead of implying that the server
session was revoked.

## Workspace setup and switching

After `/me` confirms authentication, the workspace provider requests
`GET /api/v1/workspaces`. If the list is empty, the home page shows a workspace
creation form that submits `{ "name": "..." }` to
`POST /api/v1/workspaces`. If memberships exist, the first active workspace
is selected by default and its details are fetched from
`GET /api/v1/workspaces/:workspaceId`. A workspace selector allows switching;
each selected ID is sent only to that existing details endpoint. Backend
membership validation remains authoritative.

The app also lets an authenticated user create another workspace from the
workspace view. Workspace state remains in React context and is cleared when
the authentication state changes. No workspace ID, session secret, or
password is stored in localStorage or sessionStorage. Workspace requests use
the existing credentialed API client; unsafe creation requests include the
CSRF cookie value in `X-CSRF-Token`.

Loading, no-workspace onboarding, input validation, service errors, retry,
selection failures, and session-expiry states have dedicated UI feedback.
Session-expiry responses trigger the existing `/me` session restoration
behavior. Workspace details are revalidated by the backend on initial
selection and every switch. Product workflows inside the workspace, invitation
management, and role administration are not implemented.

The backend permits credentialed requests only from its configured
`FRONTEND_URL`. For local development, use the same host (`localhost`) for
the frontend and backend, at their respective ports, and configure the
backend origin accordingly. Production must follow the backend's HTTPS,
same-site cookie and exact-origin requirements.

## Deals

The authenticated navigation links to `/deals`. The page loads deals only for
the selected workspace and uses the existing credentialed API client, so
unsafe create, edit, and status requests retain the backend CSRF behavior.
Workspace IDs are sent only as route identifiers; backend membership and
permission checks remain authoritative.

The UI uses the existing endpoints:

- `POST /api/v1/workspaces/:workspaceId/deals`
- `GET /api/v1/workspaces/:workspaceId/deals` with `page`, `limit`, `status`,
  and `q` query parameters
- `GET` and `PATCH /api/v1/workspaces/:workspaceId/deals/:dealId`
- `PATCH /api/v1/workspaces/:workspaceId/deals/:dealId/status`

The API adapter validates the backend `{ data, meta, error }` envelope and
expects deal responses under `data.deal`, or list responses under
`data.deals` and `data.pagination`. It rejects a deal response whose
`workspaceId` does not match the selected workspace. The list exposes
search/status filters, pagination, retryable loading errors, empty states,
details, editable fields, and backend-defined status transitions. Successful
mutations reload the affected data. Switching workspaces remounts the page,
clears the previous list, and ignores stale request results.

Deal creation and editing use the backend fields supported by this UI:
`dealCode`, `title`, `propertyReference`, `propertyAddress`,
`transactionType`, `clientName`, `expectedCloseDate`, `source`, and `notes`.
Agent assignment is not offered because no existing agent-selection API was
found; no fake or guessed agent data is used. Status and workspace access
remain enforced by the backend.

## Local authentication integration verification — 2026-12-01

The documented local API origin (`http://localhost:5000`) and frontend origin
(`http://localhost:3000`) match the backend's credentialed CORS contract. An
isolated Next.js development server started successfully on port `3000`, and
both `/` and `/login` returned HTTP `200`. The backend app was separately
started on loopback without loading `.env` or connecting to MongoDB.

The backend accepted the frontend's CORS preflight with credentials and the
`content-type` and `x-csrf-token` headers. A no-cookie `/api/v1/auth/me` request
returned the expected `401 AUTHENTICATION_REQUIRED`, and anonymous logout
returned `200` while clearing the development cookies. These checks do not
verify an active session: no dedicated test account or seed fixture was
available in the repository, so valid login, session restoration, active
logout, and live session-bound CSRF exchange were not attempted. The packaged
backend startup was not run because it loads `.env` and connects to the
configured `MONGODB_URI`; its target could not be verified without accessing
that file. Live login also requires an isolated database and the backend's
shared `AUTH_RATE_LIMIT_HMAC_KEY` configuration. No production service was
contacted.

The development session cookie is HttpOnly and uses `SameSite=Lax`; `Secure`
is intentionally omitted only for HTTP loopback development. Production
cookie behavior was not tested and must retain the backend's HTTPS,
host-only, `Secure`, same-site configuration.

## Install and run

From `frontend/`:

```powershell
npm install
npm run dev
```

Open `http://localhost:3000`. The home page links to `/login`.

## Validate

```powershell
npm test
npm run lint
npx tsc --noEmit
npm run build
```

Tests use Node's built-in test runner and need no extra testing package.
Workspace tests are in `test/workspace-api.test.mjs` and
`test/workspace-state.test.mjs`; deal API contract and state tests are in
`test/deal-api.test.mjs` and `test/deal-state.test.mjs`. The workspace provider,
selected workspace, and active membership remain in React memory only.
