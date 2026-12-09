# Ricoz backend

## Requirements

- Node.js
- MongoDB, available locally or through a MongoDB provider

## Configure

From the `backend` directory, copy `.env.example` to `.env` and set
`MONGODB_URI` to your own MongoDB connection string. Keep `.env` private; Git
ignores it. `FRONTEND_URL` defaults to the local Next.js address shown in the
example.

PowerShell:

```powershell
Copy-Item .env.example .env
```

## Run in development

```powershell
npm install
npm run dev
```

The server restarts when source files change and listens on port `5000` by
default. `src/server.js` loads `backend/.env`, connects to `MONGODB_URI`, and
creates rate-limit indexes before listening. Run it only after confirming that
the configured database is an isolated local/development or test database;
do not use an unknown or production connection for local verification.

## Run in production

```powershell
npm start
```

## Check the API

With the server running, open another terminal:

```powershell
curl.exe http://localhost:5000/api/health
```

The health endpoint responds with JSON when the server has connected to MongoDB.

## API foundation

The existing `GET /api/health` endpoint keeps its current response. New API
routes belong under `/api/v1`. Versioned API successes use this envelope:

The OpenAPI 3.1 specification for currently registered endpoints is
[`openapi/openapi.yaml`](./openapi/openapi.yaml). It documents implemented
routes only; the PRD's planned but unimplemented endpoints are not presented as
working APIs. Current role-permission mappings are engineering defaults, not
final product-owner-approved policy.

```json
{
  "data": {},
  "meta": { "requestId": "..." },
  "error": null
}
```

Errors use the same top-level keys, with `data: null` and an `error` containing
a stable `code` and safe `message`. Every response includes an `X-Request-Id`
header. A valid UUID request ID is propagated; otherwise, the backend creates
one. The header is exposed to the configured frontend origin.

The workspace authorization foundation validates an authenticated user's
active membership before establishing tenant context. The permission
middleware uses the centralized workspace role map and fails closed for
unmapped permissions. The role matrix is an engineering default, not a
project-lead approval. The workspace HTTP API currently supports creation,
listing, and member-only details. Workspace-scoped deal management is the first
business-resource API and uses the same membership-derived tenant context.

### Workspace, membership, and RBAC foundation

`Workspace` and `Membership` models define the tenant boundary, active or
suspended state, a required membership role, timestamps, and named indexes.
The workspace name is trimmed and limited to 120 characters. Workspace type
is intentionally absent because the PRD leaves brokerage versus solo-agent
launch scope open. Invitation and pending-membership states are not present.

Workspace roles are stored as stable codes for Brokerage Owner,
Brokerage Admin, Team Manager, Agent, Finance/Operations, and Read-only
Reviewer. The Brokerage Owner and Admin receive broad workspace-management
permissions; Team Manager and Agent defaults are operationally narrower;
Finance/Operations has financial workflow permissions; Read-only Reviewer
has view permissions only. Exact defaults are centralized in
`src/config/authorization.js` and are implementation proposals, not
project-lead-approved policy. Platform Administrator is a separate role
namespace and is not accepted as a Membership role or granted workspace
permissions.

`createWorkspaceService` provides workspace creation, a user's active
workspace listing, active-membership validation, and safe active-workspace
details. Workspace creation creates the workspace and its Brokerage Owner
membership, then records both audit events in the same MongoDB transaction. It
requires a transaction-capable replica set or sharded cluster; mock tests do
not establish real MongoDB transaction behavior.

For workspace routes, use `createRequireWorkspaceMembership` after session
authentication. It resolves the workspace from the route's `:workspaceId`
parameter and validates user, active membership, and active workspace through
the service; it ignores body-supplied workspace IDs. It attaches a frozen,
server-created context, which `requirePermission(permission)` requires before
checking the centralized role map. Unknown permissions and missing or
unvalidated context fail closed. Future resource queries must also filter by
`req.tenantContext.workspaceId`; this middleware does not implement team- or
record-level scope.

Invitation delivery/acceptance, membership management or role-change
operations, team scopes, business-resource repositories, and
platform-administrator access are not implemented.
This foundation changed `src/config/authorization.js`,
`src/utils/mongo-id.js`, `src/models/workspace.model.js`,
`src/models/membership.model.js`, `src/services/workspace.service.js`,
`src/middleware/tenant-context.js`, `src/middleware/require-permission.js`,
`src/services/audit.service.js`, and their focused tests, along with this
README and the project decision/progress documents. No dependency was added.

### Workspace HTTP API

The authenticated workspace API reuses the session, CSRF, active-membership,
and tenant-context middleware and the existing workspace service. Successful
responses use the standard API envelope.

| Endpoint | Behavior |
|---|---|
| `POST /api/v1/workspaces` | Requires an active session and session-bound CSRF proof. Accepts exactly `{"name":"..."}`; derives the creator from the authenticated session and returns the created workspace and Brokerage Owner membership with HTTP 201. The service records the workspace and membership audit events once, inside its existing transaction. |
| `GET /api/v1/workspaces` | Lists active workspaces for the authenticated user's active memberships. Client-supplied user IDs are not used. |
| `GET /api/v1/workspaces/:workspaceId` | Requires an active session and validates the route ID against the authenticated user's active membership and active workspace before returning a safe workspace summary. |

Workspace creation and details expose only allow-listed workspace and
membership fields. The route layer does not accept a client `userId` or use a
body-supplied workspace ID for authorization. Invalid request bodies and
workspace IDs return safe standard errors. No invitation or membership-role
change endpoints are available.

### Workspace-scoped Deals API

The deal API is mounted below `/api/v1/workspaces/:workspaceId/deals`. Every
request requires an authenticated session and active membership in the route
workspace. Unsafe requests additionally require the existing session-bound
CSRF proof and configured frontend Origin. The permission middleware uses the
existing `deals.view`, `deals.create`, `deals.update`, and `deals.archive`
permissions. Deal queries use only the workspace ID in validated tenant
context; request bodies cannot set or change `workspaceId`.

| Endpoint | Contract |
|---|---|
| `POST /api/v1/workspaces/:workspaceId/deals` | Requires `deals.create`. Accepts required `dealCode` and `title`, with optional `propertyReference`, `propertyAddress`, `transactionType`, `clientName`, `assignedAgentId`, `expectedCloseDate`, `source`, and `notes`. Returns `{ "deal": ... }` with HTTP 201. Assigned agents must have active membership in this workspace. |
| `GET /api/v1/workspaces/:workspaceId/deals` | Requires `deals.view`. Optional query parameters: `page` (default 1), `limit` (default 20, maximum 100), `status`, and `q` (maximum 100 characters). Offset is capped at 10,000. Archived deals are excluded unless the status filter explicitly requests `archived`. Returns `{ "deals": [...], "pagination": { "page", "limit", "total", "totalPages" } }`. |
| `GET /api/v1/workspaces/:workspaceId/deals/:dealId` | Requires `deals.view`; validates the ID and returns `{ "deal": ... }`. A record outside the active workspace is indistinguishable from a missing deal. |
| `PATCH /api/v1/workspaces/:workspaceId/deals/:dealId` | Requires `deals.update`. Accepts one or more editable deal fields from the create contract, excluding `dealCode` and `workspaceId`; returns `{ "deal": ... }`. Archived deals cannot be edited. |
| `PATCH /api/v1/workspaces/:workspaceId/deals/:dealId/status` | Requires `deals.update` for normal transitions and `deals.archive` to archive. Accepts `{ "status": "..." }`; when status is `lost`, also requires a trimmed, non-empty `reason` of at most 1,000 characters with no control characters. Other transitions do not require a reason. The reason is persisted in status history and the audit event; legacy history entries without a reason remain readable. Returns `{ "deal": ... }`. |

Deal codes are trimmed, uppercased, and unique per workspace. The initial
status is `prospecting`. The implemented provisional lifecycle is
`prospecting → qualified → negotiation → closed`, with `lost` available from
the first three stages and `archived` available from non-archived stages.
`closed` and `lost` may be archived; `archived` is terminal. Status history
records the prior/new status, actor, and time. Closing records `closedAt`;
archiving records `archivedAt` and `archivedBy`. Lost records remain
historical, while archived records are omitted from the default list.
Audit snapshots are intentionally limited to the deal code/status and updated
field names; they omit client names, property addresses, and notes.

The status names/transitions, page defaults/caps, and role permissions are
engineering proposals, not project-lead approvals. `clientName` is optional
while the PRD decision on whether it is required remains open. Team/contact
references are omitted because their models and same-workspace reference
contracts have not been defined. Each create, update, and status change plus
its audit event runs in a MongoDB transaction. Mock tests do not verify real
MongoDB transaction behavior; deployment requires a replica set or sharded
cluster. The commission-arrangement API below records terms and splits only;
payment processing and other business modules are not part of this API.

### Workspace-scoped Commissions API

Commission arrangements are mounted under `/api/v1/workspaces/:workspaceId`.
All routes require an authenticated session and active membership in that
workspace. Unsafe requests also require the existing Origin and session-bound
CSRF checks. Reads require `commissions.view`; creating and amending terms
require `commissions.manage`; confirmation requires `commissions.approve`.
These existing role mappings are reused as implementation defaults, not
project-lead-approved policy. Tenant queries use only the trusted
`req.tenantContext.workspaceId`; request bodies cannot authorize or change a
workspace.

| Endpoint | Contract |
|---|---|
| `POST /api/v1/workspaces/:workspaceId/deals/:dealId/commissions` | Requires `commissions.manage`; creates the single arrangement for an existing, non-archived deal in the validated workspace. Returns `{ "commission": ... }` with HTTP 201. Duplicate creation returns `409 COMMISSION_ALREADY_EXISTS`. |
| `GET /api/v1/workspaces/:workspaceId/commissions` | Requires `commissions.view`; lists current versions. Supports `page` (default 1), `limit` (default 20, max 100, offset max 10,000), `status` (`provisional` or `confirmed`), `dealId`, and `method` (`fixed` or `percentage`). Returns `{ "commissions": [...], "pagination": ... }`. |
| `GET /api/v1/workspaces/:workspaceId/commissions/:arrangementId` | Returns the current version; a missing or other-workspace arrangement returns `COMMISSION_NOT_FOUND`. |
| `GET /api/v1/workspaces/:workspaceId/commissions/:arrangementId/versions` | Returns paginated immutable term versions, newest first. |
| `PATCH /api/v1/workspaces/:workspaceId/commissions/:arrangementId` | Requires `commissions.manage`; accepts complete replacement terms, `expectedVersion`, and a required amendment `reason`. It creates a new provisional version and supersedes the prior version instead of overwriting its terms. A stale version returns `409 COMMISSION_VERSION_CONFLICT`. |
| `POST /api/v1/workspaces/:workspaceId/commissions/:arrangementId/confirm` | Requires `commissions.approve`; accepts `{ "expectedVersion": 1 }`. It confirms only the current provisional version after split totals and active participant memberships are revalidated. Confirmation records terms only; it is not a payment or payout. |

Fixed terms use `{ "method": "fixed", "currency": "INR", "amount": "1250.00" }`.
Percentage terms use an explicit user-entered base, for example
`{ "method": "percentage", "currency": "INR", "baseDescription": "Agreed transaction value", "baseAmount": "250000.00", "rate": "2.5" }`.
The commission amount is derived as `baseAmount * rate / 100`. All amounts are
decimal strings in the API and MongoDB `Decimal128` in storage. Calculation
uses integer `BigInt` units; JavaScript floating-point arithmetic is not used.
The current implementation supports INR only, with two paise decimal places.
Percentage results that are not exactly representable in paise are rejected;
no rounding rule is inferred while the PRD rounding/tolerance decision remains
open.

Splits may use `splitMethod: "fixed_amount"` and per-participant `amount`
strings, or `splitMethod: "percentage"` and per-participant `percentage`
strings. Each `userId` must resolve to an active Membership in the same
workspace; duplicate participants are rejected. The implementation currently
allows any active workspace role as a beneficiary because an eligible-role
policy is not defined. It does not invent users or agent IDs; there is no
membership-list API in this foundation. Provisional arrangements may retain
incomplete splits, but confirmation requires fixed split amounts to equal the
commission total exactly or percentage splits to total exactly 100%.

Each deal has one arrangement, protected by a tenant-first unique
`{ workspaceId, dealId, version }` index and a unique current-version index.
Amendments require an expected version and a non-empty reason; each creates a
new version and audit event in one MongoDB transaction. Creation, confirmation,
and their audit events also use transactions. The single-arrangement-per-deal
rule, INR-only scope, active-membership beneficiary rule, free-text percentage
base description, and exact-paise rejection are engineering assumptions, not
project-lead approvals. Multiple commission arrangements per deal, deductions,
taxes, additional currencies, rounding/tolerance, document links, and
participant-role eligibility remain open or depend on later modules.

No payment events, transfers, custody of funds, payouts, lending, or tax
calculations are implemented. Transaction and unique-index behavior has only
been exercised with mocks; production deployment requires MongoDB replica-set
or sharded-cluster transaction support and verified index creation.

### Authentication API

Implemented routes use the standard API response envelope. JSON bodies must
be objects containing exactly the documented string fields. Passwords and
raw tokens are accepted only as request inputs required by their services;
passwords, raw tokens, token hashes, session secrets, CSRF secrets, and rate
limit identities are not included in API responses or authentication logs.

| Endpoint | Request body | Status | Behavior |
|---|---|---|---|
| `POST /api/v1/auth/login` | `{"email":"...","password":"..."}` | Implemented | Verifies existing credentials and account eligibility, applies shared rate limits, creates a server-managed session, and sets session and CSRF cookies. Login failure is generic. |
| `POST /api/v1/auth/logout` | No body | Implemented | Requires configured Origin and session-bound CSRF for an active session, revokes only the caller's session, and clears both cookies. Missing/invalid sessions receive an idempotent safe success and cookies are cleared. |
| `GET /api/v1/auth/me` | No body | Implemented | Validates session expiry, idle timeout, revocation, and current user eligibility. Returns only user ID and email; it does not return the CSRF token. |
| `POST /api/v1/auth/verify-email` | `{"token":"..."}` | Implemented | Calls the email-verification service. It does not issue tokens or send email. |
| `POST /api/v1/auth/reset-password` | `{"token":"...","newPassword":"..."}` | Implemented | Calls the password-reset service. It does not deliver tokens. Reset revokes active sessions. |
| `POST /api/v1/auth/register` | Not finalized | Blocked | Independent signup versus brokerage invitation, workspace creation, and initial status are not implemented/decided. |
| `POST /api/v1/auth/forgot-password` | Not finalized | Blocked | No email provider/delivery or request workflow is implemented. A generic acknowledgement without actual delivery would misrepresent behavior. |

#### Local authentication integration verification — 2026-12-01

The documented local origins are compatible: frontend
`http://localhost:3000` and backend `http://localhost:5000`. The backend
allows credentials for the exact configured `FRONTEND_URL`; the different
ports remain same-site because the scheme and host match. Local HTTP loopback
uses the development cookie names, `SameSite=Lax`, `Path=/`, and an
`HttpOnly` session cookie; `Secure` is omitted only in this development
loopback mode.

An isolated Express app listener was started on `localhost:5000` with an
explicit local `FRONTEND_URL`, without loading `.env` or connecting to
MongoDB. The packaged `npm run dev` entry point was not started: it loads
`.env` and connects to its `MONGODB_URI`, whose target cannot be verified
without accessing that file.

Verified against the isolated app:

- CORS preflight returned `204`, exact
  `Access-Control-Allow-Origin: http://localhost:3000`, and
  `Access-Control-Allow-Credentials: true`; requested `content-type` and
  `x-csrf-token` headers were allowed.
- `GET /api/v1/auth/me` without a session returned `401
  AUTHENTICATION_REQUIRED` with credentialed CORS headers.
- `POST /api/v1/auth/login` with an intentionally invalid empty body returned
  `400 INVALID_REQUEST` for the allowed origin. No credentials were submitted.
- Anonymous `POST /api/v1/auth/logout` returned `200` and cleared the two
  development cookies. A mismatched Origin returned `403
  ORIGIN_NOT_ALLOWED`.

No dedicated test account or seed fixture was found in the repository, and no
database was queried. Therefore, credential login, valid-session restoration,
active-session logout, and live session-bound CSRF verification were not
attempted. The existing backend auth-route tests use service doubles and pass
17 tests, including active-session CSRF rejection cases; this is not live
database verification. Live login also requires an isolated database and a
valid shared `AUTH_RATE_LIMIT_HMAC_KEY` configuration. No production service
was contacted.

#### Session and cookie policy

The selected engineering defaults are a 12-hour absolute session limit and a
30-minute inactivity timeout. Server-side validation remains authoritative;
activity updates do not extend absolute expiry. Production cookies use
host-only `__Host-` names, `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, and
no `Domain`. Insecure cookies are allowed only in explicit development mode
with an HTTP loopback frontend; HTTPS origins remain secure even when
`NODE_ENV=development`. Production must use HTTPS and a same-site frontend/API
deployment. The session secret is never returned in JSON or stored raw.

The CSRF secret is session-bound; only its hash is stored in the session. The
raw CSRF value is delivered in a readable `__Host-ricoz_csrf` cookie for the
frontend to copy into `X-CSRF-Token` on unsafe cookie-authenticated requests.
The backend compares it to the stored hash in constant time. State-changing
authentication routes require the exact configured frontend `Origin`.
Frontend login/session/logout integration is implemented. Active-session
CSRF behavior still requires live verification with an approved test account,
and every future unsafe cookie-authenticated route must use the CSRF middleware.

#### Shared rate limiting and deployment requirements

Rate limiting uses atomic MongoDB counters, not process-local memory:

- Login: 5 requests per normalized account and 20 per source IP per 15
  minutes. Successful and failed attempts both count.
- Password reset: 3 attempts per reset-token identity and 10 per source IP
  per hour.

The counter key is an HMAC digest; the raw email, IP, and token are not stored.
There is no in-memory fallback. Set `AUTH_RATE_LIMIT_HMAC_KEY` to a stable,
random value of at least 32 bytes, identical across all backend instances.
Missing/short key configuration and storage failures fail closed. Model
indexes are created at server startup. For production behind a proxy, set
`TRUST_PROXY_CIDRS` only to the actual trusted proxy IPs/CIDRs. Without this,
the direct socket peer is used as the source IP; do not enable broad trust
settings.

Login and reset security events use the audit foundation with redacted
outcomes; credentials, tokens, IPs, and session values are not written to
event details. The current thresholds are engineering defaults and need
operational tuning/retention review. Email delivery, registration, forgot-
password requests, privileged-user MFA, invitation and role-change routes,
and business modules other than deals remain unimplemented. Workspace
creation, membership validation, provisional RBAC, and the deals API are
implemented. Frontend
login/session/logout integration exists, but live credential verification
against a dedicated test account remains pending.
These choices and remaining decisions are tracked in
[authentication-decisions.md](../docs/authentication-decisions.md).

## Run backend tests

From the `backend` directory:

```powershell
npm test
```

Tests use Node's built-in test runner and do not require additional packages.
As of 1 December 2026, the latest full `npm test` run passed **156 tests**;
the commission-focused money, service, and route tests passed **20 tests**.
The earlier deal API foundation run passed 13 focused tests and 136 tests in
the then-current full suite. Tests use model/service doubles where applicable;
they do not verify real MongoDB index creation, transaction commit/rollback,
or production behavior. The exact changed files and syntax-check results are
recorded in `../docs/PROJECT-PROGRESS.md`.

### Validate the OpenAPI specification

The contract test above checks that every registered endpoint is documented.
To validate the specification structure with an OpenAPI 3.1-compatible linter,
run (uses `npx`; no project dependency is added):

```powershell
npx --yes @redocly/cli@latest lint openapi/openapi.yaml
```

The authentication-flow task changed `src/config/authentication.js`,
`src/models/auth-rate-limit.model.js`, `src/models/session.model.js`,
`src/services/auth-rate-limit.service.js`, `src/services/session.service.js`,
`src/utils/auth-cookie.js`, `src/middleware/require-session.js`,
`src/middleware/require-csrf.js`, `src/routes/v1/auth.routes.js`,
`src/app.js`, `src/server.js`, `.env.example`, the related route/model/service
tests, this README, and `../docs/authentication-decisions.md` and
`../docs/PROJECT-PROGRESS.md`. No dependency or frontend file was added.

### MongoDB concurrency integration-test plan

No MongoDB replica-set test fixture, Docker Compose configuration, or
integration-test harness is present in the repository. No database was
connected for this task. The current Promise-based concurrency tests use
model doubles and do not prove MongoDB behavior.

Before claiming database concurrency behavior is verified:

1. Provide an isolated, disposable MongoDB replica set through a CI test
   service and a test-only connection setting. Never use `.env`, production,
   or shared application data.
2. Run against the real Mongoose models and indexes. For individual
   revocation, start two `revokeSession` calls for the same active session;
   verify the stored session is revoked and at most one call reports that it
   performed the transition.
3. Seed active sessions for two users plus expired and already-revoked
   records. Run `revokeAllSessionsForUser` and verify only that user's
   unexpired active records change. Repeat the operation and verify the final
   state is unchanged.
4. Exercise create-vs-revoke interleavings by coordinating actual session
   inserts and `updateMany` commands, and record command order and final
   database state. The current service does not serialize session creation
   with user-wide revocation: a session inserted after the update's matching
   work may remain active. Whether overlapping/stale-auth session creation
   must be prevented is a security contract that still needs a decision; if
   required, add an approved synchronization/versioning design before
   asserting that no new session can survive.
5. Keep the tests isolated and repeatable; do not describe `updateMany` as a
   multi-document transaction. Each matching document update is conditional,
   but all-session revocation is not an all-or-nothing transaction.

## Authentication data foundation

The current data foundation includes `User`, `Session`, and `AuthToken`
Mongoose models. The email normalizer trims and lowercases addresses, checks a
basic address shape and enforces a 254-byte maximum; it does not apply
provider-specific alias rules or verify deliverability. The user email index
is unique. The account `status` field has no enum or default because lifecycle
states are not yet approved.

Session and auth-token documents require an explicit `expiresAt`. The
authentication configuration supplies a 12-hour absolute session limit and a
30-minute inactivity timeout; token expiry still must be explicitly supplied
by the issuing caller. TTL indexes are for cleanup only, so every use checks
expiry and revocation. Session, CSRF, and auth-token values are persisted only
as hashes. The token generator
returns a raw token for a future delivery flow; callers must never persist that
raw value. Model JSON and object serialization omit password and token hashes.
The `auth-record-state` utility rejects expired or consumed auth tokens and
expired or revoked sessions; it does not implement authentication workflows.

The session service creates sessions from a verified, eligible existing user
and an explicit future `expiresAt`; the login route supplies the configured
absolute expiry. It generates opaque session and CSRF secrets, persists only
their SHA-256 hashes, and hands the raw values to cookie transport only. Do not
log these values or serialize the service result into an API response. Lookup
checks absolute expiry, revocation, idle timeout, and the associated user's
current eligibility using the same fail-closed rule as credential
authentication (`status: "active"` and a valid `emailVerifiedAt`), then
returns only safe session metadata and an allow-listed user association.
Activity touches do not extend absolute expiry. Individual and user-wide
active-session revocation use conditional database updates and are safe to
repeat, but user-wide revocation is not serialized with concurrent session
creation. Cookie transport, HTTP CSRF middleware, and frontend cookie/header
integration are implemented.

Password utilities use Node's built-in `crypto.scrypt` with a versioned
`scrypt$v1` hash format, a fresh 16-byte salt per hash, and a 64-byte derived
key. Version 1 uses a 16-byte salt, a 64-byte derived key, `N=32768`, `r=8`,
and `p=1`; these are technical defaults that should be load-tested and
reviewed before production use. A change to the format or parameters requires
an explicit compatible hash version. Raw passwords are never stored. Secure
token utilities generate 256-bit base64url tokens and provide SHA-256 token
hashes; persist only the hash and deliver the raw token once through a
separately approved flow.

The authentication service normalizes email before lookup, selects the
password hash only for verification, and uses the password utility to verify
credentials. Unknown users, incorrect passwords, malformed credentials, and
ineligible accounts receive the same safe authentication failure. Eligibility
currently fails closed unless the account has `status: "active"` and a valid
`emailVerifiedAt`; the `status` field remains unconstrained by the model, so
this does not define additional lifecycle states. Successful results contain
only the user ID and normalized email. No password or token hashes are
returned or logged. This service does not create sessions or return session
secrets; the login route composes it with the session service. Registration
routes and broader account lifecycle management are not implemented.

The registration service normalizes email, validates password input using the
existing password utility's technical constraints (non-empty and at most
1024 UTF-8 bytes), hashes the password, and creates a user with only the
model's required fields. It maps duplicate normalized-email key conflicts to
the generic `REGISTRATION_FAILED` error and returns only user ID and
normalized email. It does not return or log plaintext passwords or hashes.
Because the `User.status` field is required but its lifecycle values are
unapproved, `createRegistrationService` requires the caller to supply an
explicit `initialStatus`; the service chooses no default or lifecycle policy.
The test fixture status is not a product decision.

Registration remains a foundation only: there is no HTTP route, email
delivery, invitation acceptance, verification-token issuance, or session
creation. The account lifecycle, password minimum/composition policy, and
duplicate-account UX remain unresolved.

The email-verification service issues a random token for an existing user,
stores only its hash, and returns the raw token only to its trusted caller for
future delivery. The caller must supply an explicit future `expiresAt`; no
token lifetime is selected. Verification atomically consumes only an
unconsumed, unexpired `email_verification` token before setting
`User.emailVerifiedAt`. Invalid and reused tokens receive a generic failure.
The service does not send email or alter account status. Token consumption and
the user update are separate database operations; use a MongoDB transaction
if all-or-nothing behavior across both records is required by the deployment.

The password-reset service requires the caller to supply an explicit future
`expiresAt` and stores only the generated token hash. Issuance returns the same
generic acknowledgement whether the referenced user exists, and the raw token
is neither returned nor logged. No email delivery or other token-delivery
channel is implemented, so this service is only the persistence and reset
foundation. Reset accepts a raw token and a new password, enforces the
`password_reset` purpose, expiry, and unconsumed state, hashes the password
using the existing password service, then consumes the token, updates the
password, and revokes every unexpired active session in one MongoDB
transaction. Invalid tokens and invalid passwords receive the same generic
failure.

Atomicity across the token, user, and session records requires MongoDB
transactions; the deployment must use a replica set or sharded cluster.
The current unit tests mock transaction execution and validate the session is
passed to each operation, but do not verify real MongoDB rollback or
concurrency behavior. A standalone MongoDB deployment without transaction
support fails the reset operation rather than falling back to partial updates.

The CSRF-token utility generates cryptographically random 256-bit base64url
tokens, hashes them with SHA-256, and verifies a submitted token against its
hash using a constant-time comparison. For example, use
`generateCsrfToken()` for a token, `hashCsrfToken(token)` for the value to
persist in a session, and `verifyCsrfToken(submittedToken, storedHash)` to
validate a later submission. Verification returns `false` for missing,
malformed, or non-matching inputs. Keep the raw token only as needed for
delivery; never log the token or its hash. This utility does not implement
session creation, cookies, middleware, or HTTP endpoints.

Registration, invitation acceptance, forgot-password request/delivery, and
email delivery are not implemented. Login, logout, current-session identity,
email-verification, and reset-password routes are implemented. Session
lifetime and rate-limit settings are configured as engineering defaults;
token lifetimes remain caller-supplied. MFA, email provider, invitation
policy, frontend auth integration, and production deployment configuration
remain pending.
