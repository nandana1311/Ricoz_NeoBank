# Ricoz Idea 33 — Project Progress

**Project:** Ricoz Idea 33 – Neobank for Real Estate Agents & Brokers  
**Status snapshot:** 2 December 2026
**Source of truth:** The supplied Ricoz PRD v2.0 and the existing project
documents. This tracker records implementation evidence separately from
product scope and proposals.

## Latest Task Details — Product Readiness Review and Payment API Contract — 2026-12-09

**Status:** Added an evidence-based product-readiness review and aligned the OpenAPI contract with the existing backend payment-event routes. This is documentation/API-contract work only; no runtime application code or product policy was changed.

- Added `docs/PRODUCT-READINESS-ROADMAP.md` with the PRD-to-implementation assessment, prioritized delivery plan, product-owner decision gates, release gates, and explicit verification limits.
- Corrected the payment capability assessment: payment-event model/service/routes already exist for workspace-scoped receipt recording/listing against confirmed commission arrangements. The backend supports INR decimal amounts, outstanding-balance checks, idempotency, transaction-wrapped writes and audit events. This is recordkeeping only, not payment initiation, money custody or payouts.
- Updated `backend/openapi/openapi.yaml` to describe the existing nested payment POST/GET endpoints, permission requirements, request/response schemas and relevant error codes. The payment frontend, outstanding-balance endpoint, expense workflow and document/receipt lifecycle remain incomplete.
- No registration, invitation, role matrix, record-scope, email-provider, tax, commission deduction or other open product-owner decision was guessed or implemented.
- **Verification:** GitHub compare confirms this feature branch is three commits ahead of `master` and zero commits behind at this snapshot. The OpenAPI YAML was edited against the existing route/service contract but has not yet been parser-validated. Application tests, lint, type-check, browser tests, MongoDB integration tests and production checks were not run in this review environment. No completion percentage is claimed.
- **Files added:** `docs/PRODUCT-READINESS-ROADMAP.md`.
- **Files modified:** `backend/openapi/openapi.yaml`, `docs/PRODUCT-READINESS-ROADMAP.md`.

## Latest Status Summary

- The backend has an Express/Mongoose foundation, health endpoint, API
  response/error/request-ID infrastructure, authentication models/services,
  audit foundation, Workspace and Membership models, transactional workspace
  service, active-membership tenant resolution, centralized role permissions,
  authentication rate-limit persistence, authenticated workspace
  create/list/details endpoints, and workspace-scoped deal management
  endpoints with tenant-scoped service operations and audit events. The
  commission-record foundation now supports workspace-scoped, versioned
  arrangements linked to deals, validated splits, audit events, and
  transaction-wrapped writes. It does not initiate payments or payouts.
- Implemented authentication routes now include login, logout, `/me`, email
  verification, and password reset. Registration and forgot-password/email
  delivery remain unimplemented; this is not a complete onboarding flow.
- Login uses existing authentication/session services, server-managed
  hash-only sessions, CSRF cookies and middleware, exact-origin checks,
  current-user eligibility checks, and MongoDB-backed shared rate limits.
  Defaults and deployment requirements are recorded in
  [authentication-decisions.md](./authentication-decisions.md); these are
  engineering choices and not project-lead approvals.
- Latest full backend suite: 161 passed, 0 failed; latest commission-focused
  money, service, and route tests passed 20. All 9 commission-task JavaScript
  files passed `node --check`, and `git diff --check` passed. The earlier
  deal-service and deal-route focused run passed 21 tests. Tests use
  model/service doubles where applicable; no MongoDB connection or production
  behavior is claimed.
- The six workspace-role permission defaults are an engineering proposal, not
  project-lead approval. Platform Administrator is separate from workspace
  Membership roles. Workspace create/list/details routes are implemented;
  membership changes/invitations, record/team scopes, and platform-admin
  authorization remain pending.
- A security follow-up now prevents Agents from mutating deals assigned to a
  different member and from assigning/reassigning a deal to another member.
  This is a narrow guard, not an approved own/team/workspace policy; unassigned
  deals retain prior mutation behavior. Deal list/details reads remain
  workspace-scoped only and are blocked on the product-owner scope decision.
- Commission assumptions remain proposals, not project-lead approvals:
  INR-only with exact paise precision, one arrangement per deal, any active
  workspace member may be named as a beneficiary, and inexact percentage
  results are rejected rather than rounded. Real MongoDB transactions and
  unique-index enforcement remain unverified; deployment needs replica-set or
  sharded-cluster transaction support and verified indexes.
- A security-review follow-up added fail-closed handling and focused coverage
  for malformed stored expiry values. Real MongoDB concurrency remains
  unverified; the backend README now records an integration-test plan and the
  create-vs-revoke limitation.
- The TypeScript Next.js frontend now integrates login, session restoration,
  current-user lookup, and logout through the existing auth endpoints. Session
  state lives only in React memory; the server-managed HttpOnly cookie remains
  the authentication credential. Workspace setup, default selection, and
  server-validated switching are implemented. The Deals frontend MVP now
  provides workspace-scoped deal listing, creation, details, editing and
  status changes. Registration, recovery, invitations, and other MVP business
  workflows remain unimplemented.
- Latest frontend verification: **29 tests passed, 0 failed**; ESLint passed;
  `npx tsc --noEmit` passed; `npm run build` passed with Next.js 16.4.6 and
  Turbopack, prerendering `/`, `/deals`, `/login`, and `/_not-found`. The build
  emitted a non-blocking warning that a parent `package-lock.json` was outside
  the repository and ignored. Earlier auth and workspace UI test counts are
  preserved in their historical entries.
- A local HTTP smoke check subsequently returned **200** for
  `GET http://localhost:3000/deals`; the Next.js server was stopped and port
  3000 was verified free afterward.
- The frontend sends cookie credentials, reads the backend's readable CSRF
  cookie for unsafe requests, and parses the `/api/v1` response envelope. It
  does not store passwords/session secrets in browser storage or implement
  fake authentication, registration, or business workflows.
- Local integration checks subsequently started the frontend and an
  Express-only backend listener without `.env` or MongoDB. CORS preflight,
  allowed-origin behavior, unauthenticated `/me`, anonymous logout/cookie
  clearing, wrong-Origin rejection, and the empty-body login validation
  response matched the documented contract. No valid login or active-session
  CSRF/logout was attempted because no dedicated test account was available.
- The packaged backend server was not started: it loads `.env`, connects to
  `MONGODB_URI`, and creates indexes. Its database target could not be verified
  without accessing the prohibited file. No production service was contacted.
- Git history includes the verified initial commit
  `51caeb1ddefe563646a5a3782423506a661d481e`, pushed to the configured
  `origin` remote (`Ricoz_NeoBank`). The current `master` branch tracks
  `origin/master` with no ahead/behind indication. The deal task changes are
  local, uncommitted, and not pushed; see the latest task entry for final
  worktree status.
- Product and technical decisions remain open as recorded in
  [phase-0-product-confirmation.md](./phase-0-product-confirmation.md) and
  [authentication-decisions.md](./authentication-decisions.md). Chosen
  authentication defaults remain engineering implementation choices, not
  approvals from the project lead.
- No completion percentage is claimed. The PRD analysis contains a planning
  proxy for its audited snapshot; that proxy is not refreshed or represented
  as current progress here.

## Latest Task Details — Agent Deal Mutation Scope Guard — 2026-12-02

**Status:** Added a narrow, service-level guard against Agents mutating deals
explicitly assigned to another workspace member. The guard does not define or
approve a role-to-own/team/workspace mapping.

- **Mutation behavior:** Agent deal update and status-change lookups and atomic
  writes include a predicate limited to deals assigned to that Agent or
  unassigned deals. Attempts to update another member's assigned deal return
  the existing non-disclosing `DEAL_NOT_FOUND` response. Agents cannot create
  a deal assigned to another member, reassign their deal to another member, or
  clear an existing assignment through the update endpoint. Existing
  workspace-level behavior for non-Agent roles was not changed. The route
  permission continues to deny Agent archiving.
- **Important limitation:** Unassigned deals remain mutable by Agents to
  preserve the existing workflow; this is not product-approved record scope.
  `GET /api/v1/workspaces/:workspaceId/deals` and
  `GET /api/v1/workspaces/:workspaceId/deals/:dealId` still use workspace-only
  record filters. An Agent with `deals.view` can therefore read deals assigned
  to other members. Read/list scope, treatment of unassigned records, and any
  team or financial-data scope remain blocked pending an approved
  own/team/workspace policy. No read-scope rule was invented or implemented.
- **Files changed by this task:** `backend/src/services/deal.service.js`,
  `backend/test/deal.service.test.js`, `docs/authentication-decisions.md`,
  and `docs/PROJECT-PROGRESS.md`. The service and test files were already
  present as untracked workspace work; they were preserved and edited in
  place. No commission behavior was changed.
- **Verification:** Focused deal service and route tests passed (**21 tests,
  0 failures**); full backend suite passed (**161 tests, 0 failures**);
  `git diff --check` passed. Tests use doubles and do not verify live MongoDB
  concurrency or deployed authorization behavior.
- **Git:** Existing uncommitted work was preserved. Nothing was staged,
  committed, or pushed.

## Latest Task Details — Deals Frontend MVP — 2026-12-01

**Status:** Implemented the authenticated Deals page using the existing
Next.js App Router, authentication and workspace providers, API client, and
the backend deal contract. No backend code, endpoint, or authorization rule
was changed.

- **API integration:** Added a deal API adapter for
  `POST /api/v1/workspaces/:workspaceId/deals`,
  `GET /api/v1/workspaces/:workspaceId/deals`,
  `GET`/`PATCH /api/v1/workspaces/:workspaceId/deals/:dealId`, and
  `PATCH /api/v1/workspaces/:workspaceId/deals/:dealId/status`. It sends the
  backend's `page`, `limit`, `status`, and `q` list query parameters, validates
  the `{ data, meta, error }` response envelope and expected deal/pagination
  shapes, and rejects deal records whose returned `workspaceId` differs from
  the selected workspace. Requests use the existing credentialed API client
  and its CSRF behavior.
- **UI and state:** Added authenticated navigation to `/deals` and a responsive
  deals screen with list, search, status filter, pagination, details, create
  and permitted-field edit forms, status transitions, validation and API
  errors, loading/empty/retry states, and post-mutation refresh. Status choices
  follow the backend lifecycle; archive is hidden when the current workspace
  role lacks the existing archive permission. Workspace switching remounts
  the screen, clears prior workspace data, and request identifiers/reducer
  guards discard stale results.
- **Fields and assumptions:** The UI uses `dealCode`, `title`,
  `propertyReference`, `propertyAddress`, `transactionType`, `clientName`,
  `expectedCloseDate`, `source`, and `notes`. Agent assignment is intentionally
  omitted because the frontend has no existing API to load and select eligible
  workspace agents; it does not accept invented agent choices or identifiers.
  Backend authorization remains the final authority. No product-lead approval
  is implied by these UI choices.
- **Exact files created:** `frontend/app/deals/page.tsx`,
  `frontend/components/app-navigation.tsx`,
  `frontend/components/deals-page.tsx`, `frontend/lib/deal-api.mjs`,
  `frontend/lib/deal-api.d.mts`, `frontend/lib/deal-lifecycle.mjs`,
  `frontend/lib/deal-lifecycle.d.mts`, `frontend/lib/deal-state.mjs`,
  `frontend/lib/deal-state.d.mts`, `frontend/test/deal-api.test.mjs`, and
  `frontend/test/deal-state.test.mjs`.
- **Exact files modified:** `frontend/components/app-shell.tsx`,
  `frontend/app/globals.css`, `frontend/README.md`, and this progress
  document.
- **Verification:** From `frontend/`, `npm test` — **29 passed, 0 failed**;
  `npm run lint` — passed; `npx tsc --noEmit` — passed; `npm run build` —
  passed. The build used Next.js 16.4.6/Turbopack and prerendered `/`,
  `/deals`, `/login`, and `/_not-found`. It emitted a non-blocking warning
  about a parent `package-lock.json` outside the repository. A standalone
  runtime-validation plan also ran `npm test` (exit 0) and probed
  `GET http://localhost:3000/deals` (HTTP 200). The runtime tool did not parse
  the Node test output into counts (`framework=unknown`, `parse-failed`); the
  direct test run above confirms **29 passed, 0 failed**. The runtime-started
  Next server was stopped using its identified process IDs, and a follow-up
  check confirmed no listener on port 3000. No project dependency was added.
- **Local-only validation files:** Created
  `frontend/.tsupgrader/runtime-validation/eval-plan.json` and added that
  directory to `.git/info/exclude`; `git check-ignore` confirmed the plan is
  ignored. These validation artifacts are not project-tracked changes.
- **Limitations:** Tests use mocked API responses; no browser-based
  authenticated flow, live backend, MongoDB, or production service was
  exercised. The UI does not provide agent assignment, commissions, payouts,
  payment processing, or other business modules. Existing backend deal
  transaction and MongoDB behavior remain mock-tested only as recorded in the
  backend task entry. No `.env` file was opened, printed, or queried directly;
  Next.js may implicitly load environment files during a build, and that
  behavior was not independently inspected. The current branch remains
  `master` tracking `origin/master`; these frontend changes and the preceding
  backend Deals foundation are uncommitted, and no commit or push was made.

## Latest Task Details — Deals Module Backend Foundation — 2026-12-01

**Status:** Implemented the first workspace-scoped business resource: deal
model, service operations, status transitions, and authenticated API routes.
All deal reads and writes derive `workspaceId` from a tenant context created
after active membership validation. No frontend or authentication behavior
was changed.

- **Model and validation:** Added a Mongoose Deal model with workspace
  ownership, required normalized per-workspace `dealCode`, required title,
  optional property reference/address, transaction type, client name,
  assigned agent, expected close date, source and notes, status history,
  close/archive metadata, actor IDs, timestamps, strict schema validation,
  and workspace-first query indexes. Duplicate deal codes are prevented by a
  unique `{ workspaceId, dealCode }` index and translated to a safe conflict.
  Assigned agents are accepted only when they have active membership in that
  workspace.
- **Service and API:** Added create, list, get, update, and status-change
  operations. Every query is workspace-scoped; request bodies cannot provide
  a workspace ID, and updates cannot change the workspace or deal code.
  Listing supports status/search filters and stable pagination (page 1,
  limit 20 by default; limit maximum 100; maximum offset 10,000). Creates,
  updates, and status transitions record audit events within the same
  transaction. Audit snapshots omit client names, property addresses, and
  notes. Invalid IDs and missing/cross-workspace records return
  distinct safe errors. Endpoints are `POST`/`GET
  /api/v1/workspaces/:workspaceId/deals`,
  `GET`/`PATCH /api/v1/workspaces/:workspaceId/deals/:dealId`, and
  `PATCH /api/v1/workspaces/:workspaceId/deals/:dealId/status`.
- **Security and authorization:** Routes reuse session authentication,
  session-bound CSRF checks for unsafe methods, membership validation,
  middleware-verified tenant context, and existing `deals.view`,
  `deals.create`, `deals.update`, and `deals.archive` permissions. Archiving
  requires `deals.archive`; normal status changes require `deals.update`.
  Existing role defaults were reused without modification.
- **Assumptions, not project-lead approvals:** The provisional lifecycle is
  `prospecting → qualified → negotiation → closed`; `lost` can be reached
  from the first three states, and non-archived states can be archived.
  `closed` and `lost` may be archived, while archived is terminal. Lost deals
  remain historical; archived deals are excluded by default. Page/search
  limits and role permission assignments are engineering choices. `clientName`
  is optional because the PRD leaves its requirement open. Team/contact
  references were omitted because their models and same-workspace reference
  contracts are unresolved. `closedAt` is set on the transition to closed.
- **Exact files created:** `backend/src/config/deal-lifecycle.js`,
  `backend/src/models/deal.model.js`,
  `backend/src/routes/v1/deal.routes.js`,
  `backend/src/services/deal.service.js`,
  `backend/test/deal.routes.test.js`, and
  `backend/test/deal.service.test.js`.
- **Exact files modified:** `backend/src/middleware/tenant-context.js`
  (exported a boolean validator for contexts marked by membership middleware),
  `backend/src/routes/v1/workspace.routes.js` (mounted the nested deal router),
  `backend/README.md`, and this progress document.
- **Verification:** From `backend/`, `node --test
  test/deal.service.test.js` — **10 passed, 0 failed**;
  `node --test test/deal.routes.test.js` — **3 passed, 0 failed**;
  `npm test` — **136 passed, 0 failed**; `node --check` passed for all 8
  changed JavaScript files. The first route-focused run found a malformed
  deal ID was not rejected by the route when a service double was used; route
  parameter validation was added and the focused tests passed on rerun.
- **Limitations and pending work:** MongoDB was not accessed. Transaction
  commit/rollback behavior, unique-index creation/enforcement, and concurrent
  update behavior have not been verified against a real MongoDB replica set.
  Deployment must use a replica set or sharded cluster for the mutation/audit
  transactions. No commissions, payouts, payment processing, invitation
  flows, frontend deal UI, or related modules were implemented. No
  dependency was added. Current Git status is local-only and uncommitted;
  no commit or push was made.

## Latest Task Details — Frontend Workspace Setup and Switching — 2026-12-01

**Status:** Authenticated users now load their active workspaces, create a
first workspace when none exist, and select/switch between active workspaces.
Selected workspace state is scoped to the React provider and cleared when
authentication changes.

- **API integration:** Added a typed workspace API wrapper over the existing
  API client. It calls `GET /api/v1/workspaces`, `POST /api/v1/workspaces`
  with `{ name }`, and `GET /api/v1/workspaces/:workspaceId`. Requests retain
  credential inclusion, no-store reads, and the API client's CSRF header
  behavior for workspace creation. The initial selection defaults to the
  first active membership; each initial selection and switch fetches server-
  validated details. The workspace ID is only used as the details route
  identifier; server-side membership checks remain authoritative.
- **UI and state:** Added a React workspace provider with race guards and
  in-memory state, a responsive workspace setup form, active workspace
  selector, additional workspace creation control, loading/retry/error states,
  form validation, and session-expiry recovery through the existing auth
  provider. The home route now shows the workspace flow for authenticated
  users and retains the public landing page for anonymous users. Login keeps
  the existing flow and links signed-in users to the workspace screen.
- **Security:** No session credential, password, or workspace ID is written
  to localStorage or sessionStorage. The frontend does not use a client-
  selected ID to authorize access; workspace details are revalidated by the
  backend on each selection. No backend code or endpoints were changed.
- **Exact files created:** `frontend/lib/workspace-api.mjs`,
  `frontend/lib/workspace-api.d.mts`, `frontend/lib/workspace-state.mjs`,
  `frontend/lib/workspace-state.d.mts`,
  `frontend/lib/workspace-errors.mjs`,
  `frontend/lib/workspace-errors.d.mts`,
  `frontend/components/workspace-provider.tsx`,
  `frontend/components/workspace-home.tsx`, and
  `frontend/test/workspace-api.test.mjs`.
- **Exact files modified:** `frontend/app/page.tsx`,
  `frontend/app/layout.tsx`, `frontend/app/login/page.tsx`,
  `frontend/app/globals.css`, `frontend/README.md`, and
  `docs/PROJECT-PROGRESS.md`.
- **Verification:** From `frontend/`, focused workspace tests passed
  **10 tests**, full `npm test` — **22 passed, 0 failed**,
  `npm run lint` — passed, `npx tsc --noEmit` — passed, and `npm run build` —
  passed. The build prerendered `/`, `/login`, and `/_not-found`; it emitted a
  non-blocking warning about a parent `package-lock.json` outside the repo.
  No dependency was added.
- **Limitations:** No live authenticated browser/API flow was exercised; the
  frontend tests use response doubles and state-reducer checks. A real user
  needs an existing authenticated account and an isolated backend database to
  exercise workspace creation and switching end-to-end. Workspace-specific
  deals, commissions, and other business UI, invitations, and membership role
  administration remain unimplemented. No `.env` or MongoDB was accessed; no
  commit or push.

## Latest Task Details — Workspace HTTP API — 2026-12-01

**Status:** Authenticated workspace creation, listing, and member-only details
routes are implemented. The API reuses the existing session, CSRF,
membership-validation, tenant-context, workspace-service, and response
conventions. No invitations or membership-role changes were added.

- **Endpoints:** `POST /api/v1/workspaces` accepts exactly a workspace `name`,
  derives the creator from `req.auth.user.id`, requires a valid session and
  session-bound CSRF proof, and returns HTTP 201. `GET /api/v1/workspaces`
  lists the authenticated user's active workspaces. `GET
  /api/v1/workspaces/:workspaceId` validates the path ID against the
  authenticated user's active membership and active workspace before
  returning an allow-listed summary.
- **Validation and safety:** Request bodies reject missing, non-string, and
  unexpected fields. The route layer does not accept a client user ID or use
  body-supplied workspace IDs for authorization. Workspace details use the
  validated server-created tenant context. Standard response/error envelopes
  and request IDs are preserved.
- **Audit behavior:** Creation audit events remain owned by the existing
  workspace service and its transaction; the route does not create duplicate
  audit events. Listing and detail reads do not add audit records.
- **Exact files created or modified:** Created
  `backend/src/routes/v1/workspace.routes.js` and
  `backend/test/workspace.routes.test.js`. Modified
  `backend/src/routes/v1/index.routes.js`,
  `backend/src/routes/v1/auth.routes.js`,
  `backend/src/utils/auth-cookie.js`,
  `backend/src/services/workspace.service.js`,
  `backend/test/workspace-rbac.test.js`, `backend/README.md`,
  `docs/authentication-decisions.md`, and `docs/PROJECT-PROGRESS.md`.
  The auth-cookie settings helper is shared by the workspace and auth routers;
  its development/production security behavior is preserved.
- **Verification:** From `backend/`, focused
  `npm test -- test\\workspace.routes.test.js test\\workspace-rbac.test.js` —
  **24 passed, 0 failed**; full `npm test` — **123 passed, 0 failed**;
  `node --check` — passed for all **7 changed JavaScript files**.
- **Limitations and pending work:** No `.env` was accessed, no MongoDB or
  production service was contacted, and no dependency was added. Workspace
  creation transaction and audit atomicity remain mock-tested only; deployment
  needs a replica set or sharded cluster. At that backend API task checkpoint,
  workspace switching UX was still pending; it is now implemented in the
  following frontend task entry. Invitations, role changes, business-resource
  APIs, record/team scopes, and platform-admin access remain pending. No commit
  or push.

## Previous Task Details — Workspace, Membership, and RBAC Foundation

**Status:** Workspace/Membership models, service operations, audit recording,
and active-membership authorization middleware are implemented. The permission
matrix is a provisional engineering default, not project-lead approval.

- **Models:** `Workspace` validates a trimmed 1–120 character name, active or
  suspended status, and immutable creator reference. `Membership` links a
  user/workspace, validates the six workspace roles and active/suspended
  status, and has a unique workspace/user index plus lookup indexes. Workspace
  type and invitation-pending membership are omitted because launch type and
  invitation policy remain open.
- **Roles and permissions:** Centralized in
  `backend/src/config/authorization.js`. Brokerage Owner receives the full
  workspace permission set; Brokerage Admin lacks ownership transfer;
  Team Manager and Agent have narrower operational permissions;
  Finance/Operations has financial workflow permissions; Read-only Reviewer
  receives view permissions only. Platform Administrator is a separate
  namespace and is not accepted as a Membership role or authorized by this
  workspace map.
- **Service operations:** `createWorkspaceService` validates creator
  eligibility, creates a workspace and Brokerage Owner membership in one
  MongoDB transaction, lists only active workspaces for active memberships,
  and validates user eligibility, active membership, and active workspace.
  Workspace and initial membership creation each produce redacted audit
  events in that transaction.
- **Authorization:** `createRequireWorkspaceMembership` uses authenticated
  `req.auth.user.id` and the route `:workspaceId` parameter, validates active
  membership via the service, and attaches a frozen, server-created context.
  It does not use a body workspace ID. A private context marker ensures
  `requirePermission` only accepts context produced by that membership
  middleware. Unknown permissions and missing/invalid context fail closed.
- **API and scope boundary at that task:** Workspace HTTP routes,
  invitations, membership/role changes, business-resource APIs,
  team/record-level scoping, or platform-admin access were not added then.
  Future workspace-owned queries must include the validated
  `req.tenantContext.workspaceId`; the role middleware alone is not
  record-level authorization.
- **Exact files created or modified:** `backend/src/config/authorization.js`
  (new); `backend/src/utils/mongo-id.js` (new);
  `backend/src/models/workspace.model.js` (new);
  `backend/src/models/membership.model.js` (new);
  `backend/src/services/workspace.service.js` (new);
  `backend/src/middleware/tenant-context.js`;
  `backend/src/middleware/require-permission.js`;
  `backend/src/services/audit.service.js`;
  `backend/test/workspace-rbac.test.js` (new);
  `backend/test/authorization-foundation.test.js`;
  `backend/test/audit-foundation.test.js`; `backend/README.md`;
  `docs/authentication-decisions.md`; and `docs/PROJECT-PROGRESS.md`.
- **Verification:** Focused RBAC/audit tests — **25 passed, 0 failed**;
  complete backend `npm test` — **115 passed, 0 failed**; `node --check`
  passed for all **11 changed JavaScript files**.
- **Limitations:** No `.env` was accessed and no MongoDB/production service
  was contacted. Transaction execution and rollback are mock-tested only;
  deployment requires a replica set or sharded cluster. The role matrix,
  workspace type, record/team scope, membership administration, and routes
  remain unapproved or unimplemented as stated above. No dependency, commit,
  or push.

## Previous Task Details — Local Authentication Integration Verification

**Status:** Local frontend/API origin compatibility and unauthenticated HTTP
behavior were verified using isolated development listeners. Credential-based
authentication, valid-session restoration, active-session logout, and live
session-bound CSRF remain unverified; no test account or safe database target
was available to confirm.

- **Backend startup:** The Express app module was started on
  `localhost:5000` with an explicit local frontend origin, without loading
  `.env` or connecting to MongoDB. The normal server entry was not started
  because it loads `.env`, connects to `MONGODB_URI`, and creates indexes; the
  target could not be verified without reading that file.
- **Frontend startup:** An isolated Next.js dev server started on
  `localhost:3000` with `NEXT_PUBLIC_API_BASE_URL=http://localhost:5000`.
  `GET /` and `GET /login` both returned HTTP `200`.
- **Configuration/CORS:** The example origins (`FRONTEND_URL=http://localhost:3000`
  and `NEXT_PUBLIC_API_BASE_URL=http://localhost:5000`) are compatible. CORS
  preflight returned `204`, the exact allowed origin, credential permission,
  and the requested `content-type` and `x-csrf-token` headers. The two
  localhost ports are same-site; the backend still requires an exact Origin.
- **Cookie behavior:** Anonymous logout returned `200` and cleared the
  development session and CSRF cookie names. Observed loopback cookies use
  `SameSite=Lax` and `Path=/`; the session cookie is `HttpOnly`. `Secure` is
  intentionally omitted for the HTTP loopback development mode only.
  Production HTTPS cookie behavior was not tested.
- **Endpoint probes:** No-cookie `GET /api/v1/auth/me` returned `401
  AUTHENTICATION_REQUIRED`. An empty-body login request from the allowed Origin
  returned `400 INVALID_REQUEST`; no credentials or account lookup were
  attempted. Anonymous logout returned `200`; logout with a mismatched Origin
  returned `403 ORIGIN_NOT_ALLOWED`.
- **Login/session/CSRF outcome:** No dedicated test account or seed fixture
  was found in the repository. No database was queried or account created/
  modified. Valid login, authenticated `/me`, active-session logout, and the
  live session-bound CSRF exchange were not attempted. The frontend and
  backend tests exercise these contracts with mocks, not a live session.
- **Verification:** `backend`: `node --test test\\auth.routes.test.js` —
  17 passed; `node --check` passed for `src\\server.js`, `src\\app.js`, and
  `src\\routes\\v1\\auth.routes.js`. `frontend`: `npm test` — 12 passed;
  `npm run lint` — passed. The frontend dev server and API app-only listener
  started successfully; the HTTP probes above completed. The packaged backend
  server and MongoDB were not started.
- **Exact files changed:** `backend/README.md`, `frontend/README.md`,
  `docs/authentication-decisions.md`, and `docs/PROJECT-PROGRESS.md`.
  No application code was changed.
- **Limitations:** A test account and isolated non-production database are
  needed to verify successful login, valid session restoration, active-session
  CSRF/logout, and database-backed rate limiting; live login additionally
  requires a valid shared `AUTH_RATE_LIMIT_HMAC_KEY`. Production cookie/CORS
  behavior and the configured full-server startup remain unverified. No
  `.env` was accessed, no production service was contacted, and no commit or
  push was made.

## Previous Task Details — Frontend Authentication Integration

**Status:** Login, session restoration, current-user display, and logout are
integrated with the existing backend contract. The backend remains the source
of truth for authentication; no session credential is stored in browser
storage.

- **Flow:** The login form sends `POST /api/v1/auth/login` with credentials,
  then calls `GET /api/v1/auth/me` before marking the user authenticated. The
  app checks `/me` on startup and holds only the safe user ID/email in React
  memory. Logout sends `POST /api/v1/auth/logout`; the existing API client
  includes credentials and copies the readable CSRF cookie to
  `X-CSRF-Token` for unsafe requests. `/me` uses `cache: "no-store"`.
- **Error behavior:** Login errors are mapped to user-safe validation,
  authentication, throttling, and service-unavailable messages. Failed
  session restoration offers a retry. Failed logout does not clear client
  authentication state or claim the server session was revoked.
- **Exact files created or modified:** `frontend/lib/auth-api.mjs`;
  `frontend/components/auth-provider.tsx`;
  `frontend/components/auth-header.tsx`;
  `frontend/components/app-shell.tsx`; `frontend/app/layout.tsx`;
  `frontend/app/login/page.tsx`; `frontend/app/globals.css`;
  `frontend/test/auth-api.test.mjs`; `frontend/README.md`; and
  `docs/PROJECT-PROGRESS.md`.
- **Verification:** From `frontend/`, `npm test` — 12 passed, 0 failed;
  `npm run lint` — passed; `node --check .\lib\auth-api.mjs` — passed.
  `npm run build` — passed with default Turbopack in an isolated copy using
  local dependencies; TypeScript passed and `/`, `/login`, and `/_not-found`
  were prerendered. The browser rendered `/login`, its email/password fields,
  and the retry state for unavailable session restoration.
- **Limitations:** No `.env` was accessed, no MongoDB was connected, and no
  backend was running during that browser-preview verification; real
  cookie/CORS and successful login/logout behavior against the backend was not
  exercised at that time. The later isolated HTTP checks are recorded above.
  The backend auth contract was not modified. Registration, password-recovery
  UI, protected workspace UI routes, and business workflows remain pending. No
  commit or push.

## Previous Task Details — Next.js Frontend Foundation

**Status:** Frontend foundation completed; authentication UI is a login
foundation only. Registration, recovery, protected workspace pages, business
features, and production deployment remain pending.

- **Implementation:** Retained the existing Next.js 16.4.6 and React 19.3.0
  versions. Added an App Router shell and landing page, a login form using the
  existing `POST /api/v1/auth/login` endpoint, and a reusable API client that
  appends `/api/v1`, includes cookie credentials, reads the backend's CSRF
  cookie for unsafe requests, and validates the standard response envelope.
  The login page has loading and generic error states and does not simulate
  authentication or expose registration.
- **Exact files created or modified:** `frontend/.env.example`;
  `frontend/README.md`; `frontend/package.json`;
  `frontend/app/page.tsx`; `frontend/app/layout.tsx`;
  `frontend/app/globals.css`; `frontend/app/login/page.tsx`;
  `frontend/components/app-shell.tsx`; `frontend/lib/api-client.mjs`;
  `frontend/test/api-client.test.mjs`;
  `docs/authentication-decisions.md`; and
  `docs/PROJECT-PROGRESS.md`.
- **Documentation correction:** The authentication decisions now accurately
  note that the existing authentication service performs dummy password
  hashing for unknown accounts and malformed stored hashes as a timing
  mitigation, not as a guarantee of timing equivalence.
- **Verification:** From `frontend/`, `npm test` — 6 passed, 0 failed;
  `npm run lint` — passed; `node --check .\lib\api-client.mjs` — passed.
  `npm run build` — passed in an isolated copy using local dependencies and
  the default Turbopack builder; TypeScript passed and `/`, `/login`, and
  `/_not-found` were prerendered. Browser checks of `/` and `/login` returned
  HTTP 200.
- **Limitations:** No backend code or authentication behavior was changed.
  No `.env` was accessed and no MongoDB was connected. The isolated build
  used `NEXT_PUBLIC_API_BASE_URL=http://localhost:5000`; deployment origins
  still need configuration. No registration, password-reset UI, protected
  workspace routes, MFA enrollment, or end-to-end authenticated workspace
  flow exists. No commit or push.

## Previous Task Details — MVP Authentication Flow

**Status:** Login, logout, and current-user routes are implemented and
verified with the complete backend test suite. Registration, forgot-password
delivery, MFA, frontend integration, and production deployment verification
remain pending.

- **Implemented endpoints:** `POST /api/v1/auth/login`,
  `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`,
  `POST /api/v1/auth/verify-email`, and `POST /api/v1/auth/reset-password`.
- **Security behavior:** Existing authentication and session services are
  reused. Session and CSRF secrets are persisted only as hashes. Production
  cookies use host-only `__Host-` names with `HttpOnly`, `Secure`,
  `SameSite=Lax`, `Path=/`, and no `Domain`; insecure cookies are limited to
  development with an HTTP loopback frontend. `/me` returns only user ID and
  email. Logout requires Origin and session-bound CSRF when a valid session
  exists, revokes only the caller's session, and clears both cookies. Unsafe
  cookie-authenticated requests use CSRF middleware.
- **Rate limiting:** Shared atomic MongoDB counters enforce 5 account and 20
  IP login requests per 15 minutes, plus 3 reset-token and 10 IP reset
  attempts per hour. HMAC keys are stored instead of raw identities.
  `AUTH_RATE_LIMIT_HMAC_KEY` must be stable and at least 32 bytes across
  instances; missing configuration or database failure fails closed.
  Configure `TRUST_PROXY_CIDRS` only for actual trusted proxies. No
  in-memory fallback is used.
- **Defaults:** 12-hour absolute session limit and 30-minute inactivity
  timeout; email/password login; active-and-verified eligibility; generic
  login failures. Password minimum policy, role-specific MFA, email delivery,
  registration flow, and forgot-password request/delivery are not completed.
- **Exact files changed:** `backend/.env.example`;
  `backend/src/config/authentication.js`;
  `backend/src/models/auth-rate-limit.model.js`;
  `backend/src/models/session.model.js`;
  `backend/src/services/auth-rate-limit.service.js`;
  `backend/src/services/session.service.js`;
  `backend/src/utils/auth-cookie.js`;
  `backend/src/middleware/require-session.js`;
  `backend/src/middleware/require-csrf.js`;
  `backend/src/routes/v1/auth.routes.js`;
  `backend/src/app.js`; `backend/src/server.js`;
  `backend/test/auth-rate-limit.service.test.js`;
  `backend/test/auth.routes.test.js`;
  `backend/test/session.service.test.js`;
  `backend/test/auth-data-foundation.test.js`;
  `backend/test/api-foundation.test.js`;
  `backend/README.md`; `docs/authentication-decisions.md`; and
  `docs/PROJECT-PROGRESS.md`.
- **Verification:** `npm test` from `backend` — **99 passed, 0 failed**.
  `node --check` passed for all 16 changed backend JavaScript files.
- **Limitations/blockers:** No `.env` was accessed and no MongoDB was
  connected. Model doubles do not verify real MongoDB transaction/index/
  concurrency behavior. User-wide revocation is not serialized with
  concurrent session creation. Deployment needs a transaction-capable
  replica set or sharded cluster for password reset, stable HMAC-key
  provisioning, HTTPS/same-site origins, and correctly configured trusted
  proxy CIDRs. Frontend CSRF-cookie/header integration and security testing
  remain pending. No commit or push was made.

## 1. Project Overview

### Project name and purpose

Ricoz Idea 33 – Neobank for Real Estate Agents & Brokers is an India-first,
responsive web product for organizing the financial workflow around real-estate
deals. The PRD describes recording and tracking financial information; the MVP
does not provide banking, lending, money movement, payment custody, or
automated tax filing.

### Target market

The initial market is India, including independent agents and brokerage
organizations. The exact pilot segment and whether solo-agent and brokerage
workspaces launch together remain open. The PRD specifies INR as the default
currency and UTC storage for timestamps, with the user's selected Indian time
zone as the default display.

### Required technology stack

- **Frontend:** Next.js (current package uses Next.js 16 and React 19).
- **Backend:** Node.js and Express.js.
- **Database:** MongoDB, accessed through Mongoose in the backend.
- **Source control and collaboration:** Git and GitHub. Git is initialized
  locally; no remote is currently configured.

### MVP scope and major feature groups

The PRD's MVP includes:

1. Account registration/invitation, authentication, and account lifecycle.
2. Organization workspaces, membership, agent management, and role-based
   access control.
3. Deal records and lifecycle.
4. Commission terms and splits.
5. Payment events and reconciliation; the product does not initiate or hold
   payments.
6. Expense records and receipt/document handling.
7. Tax-record organization and export; tax fields and optional tax-reserve
   planning require decisions and must not imply statutory calculations.
8. Dashboards, filters, search, reports, and CSV exports.
9. Audit events and a separate platform-administration area.

Notifications, some tax scope, and several workflows remain conditional or
open. The PRD excludes direct lending, credit underwriting, wallets, payment
custody/initiation, automated tax filing, statutory tax calculations, and
unapproved integrations.

## 2. Completed Work

Statuses below describe existing source or test evidence, not production
readiness.

### Backend and API foundations

- **Completed foundation:** Express app setup and server entry point exist.
  MongoDB connection configuration uses Mongoose and `MONGODB_URI`; this
  tracker does not claim a live database connection was verified.
- **Completed foundation:** `GET /api/health` is registered under `/api`.
  Automated API tests verify the health response.
- **Completed foundation:** `/api/v1` is mounted with a versioned router and
  standard API response/error handling. Implemented auth endpoints are login,
  logout, `/me`, email verification, and password reset; no business-workflow
  endpoints exist.
- **Completed foundation:** request IDs are generated or validated and
  propagated in responses; JSON validation, not-found, and error middleware
  are present.
- **Completed foundation:** CORS is configured from the frontend origin, and
  the request-ID response header is exposed.
- **Completed foundation:** tenant-context middleware resolves the route
  workspace through the membership service, validates the authenticated
  user's active membership and workspace, and attaches a frozen server-side
  tenant context. Permission middleware requires that validated context and
  checks the centralized workspace role map; unknown permissions fail
  closed. The selected role matrix remains unapproved, and no workspace
  routes/business data APIs are implemented.

### Data models and shared utilities

- **Completed:** `User`, `Session`, and `AuthToken` Mongoose models are
  implemented. Sensitive password/token hashes are excluded from normal
  selection/serialization; sessions and tokens require explicit expiries.
- **Completed:** an append-only `AuditEvent` model and redacting audit service
  foundation exist. Integration with all business operations, audit search,
  retention, and platform administration remains pending. The audit service
  can append records through an existing MongoDB transaction session.
- **Completed foundation:** `Workspace` and `Membership` models define
  validated names/roles/statuses, timestamps, tenant references, and
  named indexes. Platform Administrator is intentionally excluded from
  Membership roles.
- **Completed:** email normalization trims/lowercases and validates a basic
  address shape and maximum length. It does not establish deliverability or
  apply provider-specific alias rules.
- **Completed:** secure-token utilities generate 256-bit base64url tokens and
  produce SHA-256 token hashes.
- **Completed:** authentication-record-state helpers check token consumption
  and expiry, and session revocation and expiry.
- **Completed:** CSRF-token utility supports generation, hashing, and
  constant-time verification. It is now integrated into the session service
  for hash-only CSRF persistence and service-level verification, with HTTP
  middleware enforcing session-bound CSRF for unsafe cookie-authenticated
  requests.
- **Completed foundation:** MongoDB-backed rate-limit model/service uses
  atomic fixed-window counters keyed by HMAC digests and fails closed if its
  shared key/store is unavailable. It is not an in-memory limiter.

### Authentication-related services

- **Completed foundation:** password service uses versioned Node.js `scrypt`
  hashes and validates the existing technical input limits. Product password
  policy and production cost/load review remain open.
- **Completed foundation:** session service creates sessions with
  caller-supplied future expiry, stores only opaque session/CSRF secret hashes,
  checks expiry/revocation and the current authentication eligibility rule,
  returns safe session/user metadata, verifies CSRF at service level, and
  conditionally revokes one or all active sessions. Idle expiry and atomic
  activity touches are implemented using the configured 30-minute timeout;
  absolute expiry remains caller-supplied. Session and CSRF secrets are
  handed from the service to cookie transport and are not returned in JSON.
  User-wide revocation is not serialized with concurrent session creation.
- **Completed foundation:** authentication service normalizes email, verifies
  passwords, checks current eligibility conditions, and returns a generic
  failure for invalid credentials. It does not create sessions; the login
  route composes it with the session service.
- **Completed foundation:** registration service normalizes email, hashes the
  password, requires a caller-supplied initial account status, and returns
  allowlisted user data. Registration routes and lifecycle policy are not
  implemented.
- **Completed foundation:** email-verification service stores token hashes,
  requires caller-supplied expiry, and conditionally consumes a valid
  `email_verification` token before marking the email verified. It does not
  send email; token consumption and user update are separate database
  operations, not a verified cross-record transaction.
- **Completed foundation:** password-reset service stores only token hashes,
  requires an explicitly supplied expiry, responds generically for known and
  unknown user IDs, validates purpose/expiry/consumption, updates the password
  through the existing password service, and revokes unexpired active
  sessions in a MongoDB transaction. It neither returns nor delivers the raw
  reset token. The transaction behavior has only been exercised with mocks.
- **Completed foundation:** workspace service creates an active workspace
  and an active Brokerage Owner membership in one transaction, lists only
  active workspaces for eligible users with active memberships, and validates
  active membership plus workspace status. Creation and initial membership
  are audited in that same transaction. Real MongoDB transaction behavior
  remains unverified.
- **Completed foundation:** `POST /api/v1/auth/verify-email` and
  `POST /api/v1/auth/reset-password` validate exact JSON body fields, delegate
  to the existing services, and use the standard response envelope. They do
  not expose request tokens or passwords. `POST /login`, `POST /logout`, and
  `GET /me` are also implemented with cookie/session/CSRF/rate-limit
  enforcement as documented in the latest task details above.

### Existing project documentation

- [PRD-analysis.md](./PRD-analysis.md) — PRD scope, requirement mapping,
  roadmap, and open decisions.
- [phase-0-product-confirmation.md](./phase-0-product-confirmation.md) —
  confirmed PRD direction, roadmap state, and product-owner decisions still
  open.
- [authentication-decisions.md](./authentication-decisions.md) — implemented
  engineering authentication defaults and remaining product, security, and
  deployment decisions; chosen defaults are not project-lead approvals.
- [backend/README.md](../backend/README.md) — backend setup, API foundation,
  services, and implementation limitations.
- [frontend/README.md](../frontend/README.md) — frontend setup, API contract,
  and validation instructions.
- [PROJECT-PROGRESS.md](./PROJECT-PROGRESS.md) — this project status and
  development history tracker.

## Previous Task Details — Authentication Policy Proposal

**Status:** Historical proposal, superseded for engineering defaults by the
latest authentication implementation. No lead or product-owner approvals were
recorded; its proposals were not product approvals.

- **Proposal scope:** The authentication decision document now compares
  recommended MVP defaults with PRD requirements, trade-offs, and approval
  needs for registration/onboarding, email verification, login method, idle
  and absolute session expiry, cookie attributes, CSRF delivery, password
  policy, login/reset rate limits, privileged-user MFA, and logout/revocation.
- **Proposed defaults:** Hybrid onboarding (solo-agent self-registration only
  into a personal workspace; brokerage membership by invitation), verified
  accounts before protected access, email/password login, 30-minute idle and
  12-hour absolute session limits, a `__Host-` secure HTTP-only cookie,
  synchronizer-token CSRF, a 12-code-point password minimum, explicit
  account/IP rate thresholds, TOTP for privileged roles, and idempotent
  current-session logout. These are proposals, not PRD mandates or approvals.
- **PRD-confirmed boundaries:** Authentication and registration/invitation
  are MVP capabilities; unverified accounts cannot access protected data;
  adaptive password hashing and rate-limited/logged repeated failures are
  required; cookie attributes, login method, thresholds, MFA scope, and
  session lifetime remain open.
- **Unresolved blockers:** The project lead must confirm the solo-workspace
  and invitation model, email verification and delivery, login method,
  password policy, session lifetimes, cookie/CSRF contract, rate limits,
  privileged MFA roles/recovery, logout scope, and revocation triggers.
  Security/technical approval is also needed for hash cost, shared rate-limit
  storage, cookie deployment settings, CSRF enforcement, and the session
  creation/revocation race.
- **Files changed:** `docs/authentication-decisions.md` and
  `docs/PROJECT-PROGRESS.md` only. No application code, frontend, dependency,
  or configuration was changed.
- **Verification:** Documentation-only update; no tests were run. No `.env`
  or MongoDB access; no commit or push.

## 4. Previous Task Details — Session Management Foundation

**Status:** Service foundation implemented and tested. Cookie/CSRF transport,
HTTP middleware, login/logout behavior, and session policy remain blocked on
the approvals in [authentication-decisions.md](./authentication-decisions.md).

- **Implemented:** `createSession(userId, expiresAt)` requires an explicit
  future expiry and an existing account meeting the same active-and-verified
  eligibility check currently used by credential authentication. It generates
  opaque session and CSRF secrets and persists only their hashes.
- **Secret handoff:** The trusted internal caller receives the raw values
  under explicit `sessionSecret` and `csrfToken` fields for future transport.
  They are not included in session metadata, lookup results, or logs; do not
  serialize the creation result into an API response.
- **Implemented:** `findValidSession` checks expiry and revocation, fails
  closed for missing or ineligible associated users, and returns safe
  allow-listed user information without hashes. `verifySessionCsrf` reuses
  the CSRF utility without adding transport or HTTP enforcement.
- **Implemented:** Individual revocation uses a conditional atomic update;
  user-wide revocation uses a conditional `updateMany` over unexpired active
  sessions. Both are safe to repeat. Multi-document all-or-nothing behavior is
  not claimed.
- **Not implemented:** Session lifetime defaults, idle timeout, renewal,
  concurrent-session policy, cookies, CSRF delivery/rotation policy,
  middleware, routes, or frontend behavior.
- **Files changed:** `backend/src/services/session.service.js`,
  `backend/src/services/authentication.service.js` (exports the existing
  eligibility predicate for reuse), `backend/test/session.service.test.js`,
  `backend/README.md`, `docs/authentication-decisions.md`, and
  `docs/PROJECT-PROGRESS.md`.
- **Verification:** Focused session tests — 13 passed; full backend suite —
  81 passed; `node --check` passed for both changed service files and the
  session test file.
- **Limitations:** Tests use model doubles; real MongoDB atomicity and
  concurrent behavior were not verified. No MongoDB connection or `.env`
  access occurred. No commit or push was made.
- **Security-review follow-up:** Missing, null, non-date, and invalid-Date
  stored expiries now fail closed for lookup, individual revocation, and CSRF
  verification without propagating the expiry utility's `TypeError`. A
  focused integration-test plan was added to the backend README.
- **Concurrency limitation:** No replica-set fixture or integration-test
  harness is present, and no database was accessed. The mock `Promise.all`
  tests do not establish actual MongoDB behavior. User-wide `updateMany` is
  conditional per matching record but does not serialize with concurrent
  session creation; an insert after its matching work may remain active.
  Whether to prevent stale-auth session creation during revocation remains a
  security contract to decide.
- **Follow-up verification:** Focused session tests — 14 passed; full backend
  suite — 82 passed; syntax checks passed for both JavaScript files changed in
  the follow-up. No dependency was added.

## 5. Previous Task Details — Authentication API Route Foundation

**Status:** Two routes implemented; five requested auth endpoints remain
blocked. No session, cookie, CSRF, email-delivery, or frontend behavior was
added.

- **Implemented:** `POST /api/v1/auth/verify-email` with `{ "token": "..." }`
  delegates to the email-verification service.
- **Implemented:** `POST /api/v1/auth/reset-password` with
  `{ "token": "...", "newPassword": "..." }` delegates to the password-reset
  service.
- **Blocked:** `POST /register` needs an approved registration mode and
  initial account status; `POST /login` needs approved session/login/security
  contracts; `POST /logout` and `GET /me` need a session transport and
  authentication contract; `POST /forgot-password` needs account lookup and
  approved token-delivery/email behavior.
- **Files changed:** `backend/src/routes/v1/auth.routes.js` (new),
  `backend/src/routes/v1/index.routes.js`, `backend/test/auth.routes.test.js`
  (new), `backend/README.md`, and `docs/PROJECT-PROGRESS.md`.
- **Security behavior:** Request bodies are field/type validated; responses
  use the standard API envelope; route success and error responses omit raw
  tokens/passwords; unexpected errors log only the request ID through the
  existing handler. Blocked endpoints are not registered.
- **Verification:** `node --test test\\auth.routes.test.js` — 6 passed;
  `npm test` — 74 passed; syntax checks passed for all three changed
  JavaScript files.
- **Limitations:** No database was connected and `.env` was not accessed.
  Email verification's existing service uses separate token-consumption and
  user-update operations. Reset transaction behavior remains mock-tested
  only and requires a replica set or sharded cluster at runtime.

## 6. Previous Task Details — Password Reset Service

**Status:** Completed as a backend service foundation; not an end-to-end
account-recovery flow.

- Service: [password-reset.service.js](../backend/src/services/password-reset.service.js)
- Tests: [password-reset.service.test.js](../backend/test/password-reset.service.test.js)
- Documentation updated: [backend/README.md](../backend/README.md)
- Only token hashes are persisted. Passwords, raw tokens, and hashes are not
  returned by the reset service or logged by it.
- The caller must provide a valid future token expiry. No default lifetime was
  introduced.
- Issuance returns the same generic acknowledgement whether the referenced
  account exists or not.
- Reset checks token hash, `password_reset` purpose, future expiry, and
  unconsumed state. Conditional consumption, password update, and revocation
  of unexpired active user sessions are passed the same MongoDB transaction
  session.
- Tests cover issuance, successful reset, malformed/expired/reused/wrong-
  purpose tokens, invalid passwords, session revocation, and repeated or
  concurrent attempts.
- At the time of this service task, no HTTP route was wired. The subsequent
  authentication route task added the reset endpoint; email/token delivery,
  cookies, and frontend behavior remain unimplemented.
- Transaction behavior in the tests is mocked. Real MongoDB rollback and
  concurrent transaction behavior have not been verified. Deployment must
  support transactions through a replica set or sharded cluster; unsupported
  transaction execution must fail rather than fall back to partial writes.

## 7. Pending Work

The following work is not complete. Product-dependent implementation must
wait for the applicable decision or be explicitly approved.

### Foundation and authentication

- Implement registration and forgot-password request/delivery after defining
  onboarding, account lifecycle, and email-provider contracts.
- Verify successful frontend login, authenticated `/me`, active-session logout,
  and session-bound CSRF against a dedicated test account and isolated
  non-production database. Protect every future unsafe cookie-authenticated
  route with CSRF middleware.
- Configure and validate production HTTPS, same-site frontend/API origins,
  trusted proxy CIDRs, and shared `AUTH_RATE_LIMIT_HMAC_KEY` provisioning.
- Add privileged-account MFA only after roles, enrollment, recovery, and
  support policies are defined.
- Resolve how session creation is coordinated with user-wide revocation
  before claiming strict invalidation under concurrent credential changes.
- Define and implement email/token delivery for verification and password
  reset. No email provider or delivery integration is present.
- Tune shared rate limits and define audit/security-event retention.
- Verify transaction behavior against a replica-set or sharded MongoDB test
  environment before relying on password-reset atomicity in deployment.

### Workspace, membership, and authorization

- Implement workspace-specific business views and ensure every future
  workspace-owned API call uses the selected workspace only as an identifier
  while the backend independently validates active membership.
- Implement invitations, membership administration/lifecycle, and role
  assignment only after their contracts are approved.
- Obtain project-lead approval for the implemented role/permission defaults;
  define record/team scopes and enforce them in each protected business
  operation. Deal update/status services now block Agents from mutating deals
  assigned to another member, but deal list/details remain workspace-scoped
  only. This narrow guard is not a substitute for the approved scope matrix.
- Add agent/team management and negative cross-user/cross-workspace access
  tests.

### MVP workflows and visibility

- Complete deal workflows against the PRD; the deal model, lifecycle, API, and
  initial frontend flow exist, but read/list record scope, approved assignment
  rules, and broader dashboard/report workflows remain pending.
- Complete commission workflows against the PRD; the current arrangement
  foundation is not a complete payment/reconciliation workflow. Confirm
  applicable record visibility before exposing financial data beyond the
  workspace-level permission model.
- Implement payment-event records, reconciliation, idempotency, and
  correction/reversal history; do not initiate money movement.
- Implement expenses and any approved review/reimbursement workflow.
- Implement private document/receipt upload and authorized access, with
  approved file limits, storage, scanning, and retention.
- Implement approved tax-record fields and exports; do not add statutory tax
  calculations or tax filing.
- Implement dashboards, metric definitions, search, filters, pagination,
  reports, and CSV exports with tenant- and permission-scoped data.
- Implement the separate platform-admin interface/API and audit search/access
  controls. The audit service/model foundation is not a complete audit
  product.
- Implement notifications only if their MVP scope and delivery channels are
  approved.

### Frontend, QA, and operations

- Replace the default Next.js starter with the approved Ricoz product UI,
  extending the existing login/logout and workspace setup/switching UI with
  approved MVP workflows. Registration and password-recovery UI remain
  pending.
- Establish and document the design system and accessible responsive flows.
- Complete security testing, tenant-isolation and authorization testing,
  financial calculation tests, integration/E2E tests, and pilot readiness.
- Choose and configure hosting, production/staging environments, MongoDB
  topology, file storage, email, monitoring, CI/CD, backups, restore, rollback,
  and operational targets.
- Prepare approved onboarding, support, and pilot processes.

## 8. Open Decisions

### Decisions explicitly recorded as approved by the project lead

No individual project-lead approvals are recorded in the existing
decision documents inspected for this tracker.

The PRD and Phase 0 document record product direction as confirmed by the PRD:
India-first responsive web product, multi-tenant workspaces, and the financial
workflow scope described above. These source statements are not evidence of
individual project-lead sign-off on the unresolved decisions below.

### Product-owner decisions still open

The PRD analysis and Phase 0 document list these as unresolved:

- Brokerage-only or solo-agent launch, workspace types, and whether both
  launch together.
- Open self-registration versus invitation-led onboarding.
- Identity/email provider, OTP/SMS alternatives, MFA, and account lifecycle;
  email/password is the selected engineering login default, not a recorded
  project-lead approval.
- Default roles and detailed action/record-scope permission matrix. An
  engineering-default matrix now exists, but it is not project-lead approved
  and does not implement record/team scope.
- For deals, approve which roles may read/list own, team, unassigned, and
  workspace-wide records, and define the team relationships and financial-data
  visibility rules. Until approved, deal list/details remain workspace-scoped
  only; no own/team/workspace mapping is inferred by engineering.
- Required deal fields, including whether client name is mandatory.
- Commission deductions, split rules, percentage bases, and rounding/tolerance.
- Deal-level receipts versus downstream payout tracking.
- Expense approval, reimbursement, and self-approval rules.
- GST/TDS fields in MVP and whether optional tax-reserve planning is enabled.
- Document size/type limits, storage, retention, and deletion policy.
- Whether notifications are in MVP and their channels/providers.
- Dashboard metrics, thresholds, and pilot success targets.
- Billing/subscription scope, platform support access, and audit retention/export
  rights.
- CSV import priority and additional languages.

### Authentication choices and remaining approvals

The implementation uses the selected engineering defaults documented in
[authentication-decisions.md](./authentication-decisions.md). No project-lead
approval is recorded for those defaults. Remaining decisions include:

- Onboarding/registration, account lifecycle beyond active-and-verified, and
  email provider/delivery.
- User-facing password minimum policy and production password-hash
  cost/load review.
- Operational rate-limit tuning, privacy/retention, and forgot-password
  request throttling.
- Production origin topology, trusted proxy CIDRs, and shared HMAC-key
  provisioning.
- Privileged-user MFA requirements, recovery, and support workflow.
- Approval of the provisional workspace role/permission matrix and definition
  of own/team/workspace record scopes.
- Administrative revocation authorization/audit and user-wide revocation
  synchronization with concurrent session creation.
- Reset/verification token lifetimes, resend, and delivery; service callers
  must currently supply explicit expiry values.
- Registration, invitation, verification-resend, and forgot-password
  response/flow contracts.

### Engineering and operational decisions still open

Hosting/deployment provider, MongoDB hosting and transaction topology, object
storage, email, monitoring, money representation/serialization, availability
and recovery targets, and legal/privacy/tax/document-retention reviews require
documented choices. No vendors or production service targets are inferred here.

## 9. Testing and Verification Log

| Date / task | Command or evidence | Result | Limitations |
|---|---|---|---|
| 2026-12-02 — Agent deal mutation scope guard | `Set-Location .\\backend; node --test .\\test\\deal.service.test.js .\\test\\deal.routes.test.js` | **Passed: 21 tests, 0 failures.** | Deal service and HTTP route tests use doubles; no live MongoDB or production authorization behavior was verified. |
| 2026-12-02 — Agent deal mutation scope guard | `Set-Location .\\backend; npm test` | **Passed: 161 tests, 0 failures.** | Backend tests use model/service doubles where applicable; no live MongoDB, transaction race, or deployed behavior was verified. |
| 2026-12-02 — Agent deal mutation scope guard | `git diff --check` | **Passed.** | Checks whitespace only. |
| 2026-12-01 — MVP authentication flow | `node --test test\\auth.routes.test.js test\\session.service.test.js test\\auth-rate-limit.service.test.js test\\auth-data-foundation.test.js test\\api-foundation.test.js` | **Passed: 59 tests, 0 failures.** | Route/service/model doubles; no MongoDB connection or production deployment verification. |
| 2026-12-01 — MVP authentication flow | `cd backend; npm test` | **Passed: 99 tests, 0 failures.** | Route, service, and database behavior is exercised with test doubles where applicable. No MongoDB connection, transaction/index behavior, or deployment behavior was verified. |
| 2026-12-01 — MVP authentication flow | `node --check` on 16 changed backend JavaScript files | **Passed: 16 files, 0 syntax errors.** | Syntax checks only. |
| 2026-12-01 — password-reset service | `cd backend; npm test` | **Passed: 68 tests, 0 failures.** The run covered the API, auth foundations and services, audit, CSRF, registration, sessions, and password reset. | Unit tests use mocks for MongoDB transaction execution. No live database, transaction rollback, or replica-set concurrency test was performed. |
| 2026-12-01 — password-reset service | `node --check src\\services\\password-reset.service.js` | **Passed** (exit code 0). | Syntax check only. |
| 2026-12-01 — password-reset service | `node --check test\\password-reset.service.test.js` | **Passed** (exit code 0). | Syntax check only. |
| 2026-12-01 — authentication API routes | `node --test test\\auth.routes.test.js` | **Passed: 6 tests, 0 failures.** Covers implemented route behavior, request validation, safe envelopes, generic failures, sanitized logging, and blocked endpoint 404s. | Route tests inject service doubles; no MongoDB connection or live session behavior. |
| 2026-12-01 — authentication API routes | Initial focused route-test run | **Failed: 5 passed, 1 failed.** The test expected route validation for top-level JSON `null`; existing Express JSON middleware reports `INVALID_JSON` first. The test was corrected to assert that existing behavior. | No application behavior was changed to accommodate this test mismatch. |
| 2026-12-01 — authentication API routes | `node --check src\\routes\\v1\\auth.routes.js`; `node --check src\\routes\\v1\\index.routes.js`; `node --check test\\auth.routes.test.js` | **Passed** (all exit code 0). | Syntax checks only. |
| 2026-12-01 — authentication API routes | `npm test` | **Passed: 74 tests, 0 failures.** | No database connection; service and MongoDB transaction behavior remains covered by unit mocks only. |
| 2026-12-01 — session management foundation | Initial focused `node --test test\\session.service.test.js` | **Failed: 10 passed, 2 failed.** Assertions compared separately-instantiated `Date` objects by identity; assertions were changed to compare timestamps. | The failure was in test assertions, not service behavior. The final focused and full reruns passed. |
| 2026-12-01 — session management foundation | `node --test test\\session.service.test.js` | **Passed: 13 tests, 0 failures.** Covers creation/hash-only persistence, explicit expiry, safe associated-user validation, expired/revoked/malformed cases, individual/all revocation, CSRF verification, idempotency, concurrency, and surfaced persistence errors. | Model doubles only; no real MongoDB connection or concurrency verification. |
| 2026-12-01 — session management foundation | `npm test` | **Passed: 81 tests, 0 failures.** | No live MongoDB; database atomicity and concurrent behavior are not established by mocks. |
| 2026-12-01 — session security-review follow-up | `node --test test\\session.service.test.js` | **Passed: 14 tests, 0 failures.** Adds coverage for absent, null, string, and invalid-Date persisted expiries across lookup, single-session revocation, and CSRF verification. | Model doubles only; no real MongoDB concurrency verification. |
| 2026-12-01 — session security-review follow-up | `npm test` | **Passed: 82 tests, 0 failures.** | No live MongoDB; real concurrent writes and replica-set behavior remain unverified. |
| 2026-12-01 — session security-review follow-up | `node --check src\\services\\session.service.js`; `node --check test\\session.service.test.js` | **Passed** (both exit code 0). | Syntax checks only. |
| API foundation | `backend/test/api-foundation.test.js` source and full-suite results | Tests verify health response/status, request-ID behavior, error envelopes, JSON handling, and CORS behavior; included in the 68-test password-reset and 74-test route-foundation runs. | Does not establish MongoDB connectivity or production deployment health. |
| Authentication route documentation | README and progress-tracker updates | Documentation updated with endpoint statuses, blockers, decisions, exact files, and verification results. | Documentation edits were not separately tested. |
| Project progress document | No tests run; documentation-only change. | Not applicable. | This tracker was not separately linted or validated by a documentation test. |
| 2026-12-01 — authentication policy proposal | Documentation review of PRD analysis, Phase 0 confirmation, existing decision/progress documents, and authentication/session/password-reset/CSRF services | **Completed; no tests run.** Documentation-only change; proposed defaults and required approvals are recorded, and no application code was modified. | No lead/product-owner decisions were supplied or recorded; every recommendation remains unapproved. No `.env` or MongoDB access. |
| 2026-12-01 — Next.js frontend foundation | Initial `npm test` invocation from the repository root | **Did not run:** the repository root has no `test` script. | Reran from `frontend/`; all 6 frontend tests passed. This was a working-directory mistake, not a frontend test failure. |
| 2026-12-01 — Next.js frontend foundation | `cd frontend; npm test` | **Passed: 6 tests, 0 failures.** Covers API envelope validation, CSRF cookie/header behavior, credentialed login request shape, and safe error metadata. | Node built-in test runner; no backend or browser integration is claimed by this test suite. |
| 2026-12-01 — Next.js frontend foundation | `cd frontend; npm run lint`; `node --check lib\\api-client.mjs` | **Passed.** ESLint and Node syntax check completed without errors. | Static checks only. |
| 2026-12-01 — Next.js frontend foundation | `npm run build` in an isolated frontend copy with local dependencies and `NEXT_PUBLIC_API_BASE_URL=http://localhost:5000` | **Passed.** Default Next.js 16.4.6 Turbopack build and TypeScript check succeeded; `/`, `/login`, and `/_not-found` were prerendered. | Isolated copy used to avoid implicit `.env` loading; no project `.env` was accessed. This does not verify production deployment or backend connectivity. |
| 2026-12-01 — Next.js frontend foundation | Browser checks of `/` and `/login` | **Passed: both returned HTTP 200.** | Route availability/UI rendering only; no authenticated end-to-end flow was exercised. |
| 2026-12-01 — frontend authentication integration | Initial `npm run lint` | **Failed:** React's `set-state-in-effect` rule flagged synchronous session restoration from the initial effect. | Session restoration was scheduled asynchronously; final lint run passed. |
| 2026-12-01 — frontend authentication integration | Initial isolated `npm run build` attempt | **Failed:** copying local dependencies exhausted available disk space. | Removed the two scratch copies and repeated the build successfully in one isolated copy. No project files were removed. |
| 2026-12-01 — frontend authentication integration | `cd frontend; npm test` | **Passed: 12 tests, 0 failures.** Covers login success/failure, session-confirmation failure, safe session restoration, CSRF header behavior, logout request, credentials, and API error handling. | API/network responses are mocked; no live backend session or cookie exchange was exercised. |
| 2026-12-01 — frontend authentication integration | `cd frontend; npm run lint`; `node --check lib\\auth-api.mjs` | **Passed.** | Static checks only. |
| 2026-12-01 — frontend authentication integration | `npm run build` in an isolated copy with local dependencies and `NEXT_PUBLIC_API_BASE_URL=http://localhost:5000` | **Passed.** Default Turbopack build and TypeScript check succeeded; `/`, `/login`, and `/_not-found` were prerendered. | Build copy excluded project environment files; no `.env` was accessed. |
| 2026-12-01 — frontend authentication integration | Browser rendering of `/login` in isolated Next.js preview | **Passed:** login page, email/password fields, and session-restoration retry state rendered. | `/api/v1/auth/me` could not connect because no backend was running. No successful live login/logout or backend cookie/CORS behavior was verified. |
| 2026-12-01 — local authentication integration verification | Started an isolated frontend dev server and Express app-only listener with explicit localhost origins; requested `/`, `/login`, CORS preflight, `/me`, invalid-body login, anonymous logout, and wrong-Origin logout | **Passed:** frontend routes `200`; preflight `204` with exact origin/credentials/headers; no-cookie `/me` `401`; invalid-body login `400`; anonymous logout `200` with development cookies cleared; wrong-Origin logout `403`. | No valid test account or seed fixture was available; no database was queried. Successful login, valid-session restoration, active-session logout/CSRF, rate-limit storage, production cookies, and packaged backend startup were not tested. No `.env` or production service was accessed. |
| 2026-12-01 — local authentication integration verification | `backend`: `node --test test\\auth.routes.test.js`; `node --check` on `src\\server.js`, `src\\app.js`, and `src\\routes\\v1\\auth.routes.js`; `frontend`: `npm test`; `npm run lint` | **Passed:** 17 backend auth-route tests, 12 frontend tests, frontend lint, and all three backend syntax checks. | Backend route tests use service doubles; frontend flow tests mock API responses. No live authenticated session or database behavior is established. |
| 2026-12-01 — local authentication integration verification | Documentation updates to backend/frontend READMEs, authentication decisions, and this tracker | **Completed.** | Documentation-only edits; no separate documentation test or lint was available. |
| 2026-12-01 — workspace/membership/RBAC foundation | Initial focused test invocation from repository root | **Did not run:** Node could not resolve the `test\\...` paths from the repository root. | Reran the command with `backend/` as the working directory; no code or test failure occurred in this invocation. |
| 2026-12-01 — workspace/membership/RBAC foundation | Initial focused `node --test test\\workspace-rbac.test.js test\\authorization-foundation.test.js test\\audit-foundation.test.js` | **Failed: 23 passed, 1 failed.** A mock assertion compared separately-instantiated ObjectIds by reference. | Changed the assertion to compare normalized ObjectId strings; final focused and full-suite runs passed. |
| 2026-12-01 — workspace/membership/RBAC foundation | `node --test test\\workspace-rbac.test.js test\\authorization-foundation.test.js test\\audit-foundation.test.js` | **Passed: 25 tests, 0 failures.** Covers schema validation/indexes, role permissions, platform-role separation, verified tenant context, cross-workspace and invalid membership denial, workspace service operations, audit transaction options, and failure cases. | Model/database and transaction behavior use test doubles; no MongoDB connection. |
| 2026-12-01 — workspace/membership/RBAC foundation | `npm test` from `backend/` | **Passed: 115 tests, 0 failures.** | Mock tests do not establish real MongoDB transaction or rollback behavior. |
| 2026-12-01 — workspace/membership/RBAC foundation | `node --check` on all 11 changed backend JavaScript files | **Passed: 11 files, 0 syntax errors.** | Syntax checks only. |

No live MongoDB integration, production deployment, or complete security
assessment is claimed by this log.

## 10. Git History and Repository Status

**Snapshot date:** 2 December 2026.

- Current branch: `master`, tracking `origin/master` with no ahead/behind
  indication.
- Latest commit: `51caeb1ddefe563646a5a3782423506a661d481e`
  (`Initial commit: Ricoz Idea 33 platform foundation`).
- Remote: `origin` points to `https://github.com/nandana1311/Ricoz_NeoBank`.
- The worktree contains pre-existing modified and untracked application work,
  including the deal/commission slices. This task preserved that work and did
  not stage, commit, push, reset, clean, or discard anything. The full current
  status is reported in the task response.

## 11. Development Rules

1. Update this document after every completed development task.
2. Record the exact files changed for each task.
3. Record actual test commands, counts, results, and known limitations; do not
   infer results from code presence.
4. Label work clearly as **completed**, **partially completed**, **pending**, or
   **blocked**. A service foundation is not an end-to-end product capability.
5. Distinguish PRD-confirmed scope, decisions explicitly confirmed by the
   project lead, and unapproved proposals.
6. Never invent completion percentages. If a planning proxy is quoted, cite
   its source, date/snapshot, and limitations.
7. Preserve previous history: append dated entries rather than rewriting old
   entries. Keep the latest status summary current.
8. Do not mark a feature complete without verifiable code and test evidence.
9. Do not commit or push unless separately requested.

## Development History

### 2026-12-01 — Workspace, membership, and RBAC foundation

- **Status:** Workspace/Membership models, transactional workspace service,
  active-membership tenant resolution, centralized permissions, and audit
  integration completed. Role defaults are engineering proposals, not
  project-lead approvals.
- **Files created or modified:** `backend/src/config/authorization.js` (new);
  `backend/src/utils/mongo-id.js` (new);
  `backend/src/models/workspace.model.js` (new);
  `backend/src/models/membership.model.js` (new);
  `backend/src/services/workspace.service.js` (new);
  `backend/src/middleware/tenant-context.js`;
  `backend/src/middleware/require-permission.js`;
  `backend/src/services/audit.service.js`;
  `backend/test/workspace-rbac.test.js` (new);
  `backend/test/authorization-foundation.test.js`;
  `backend/test/audit-foundation.test.js`; `backend/README.md`;
  `docs/authentication-decisions.md`; and `docs/PROJECT-PROGRESS.md`.
- **Verification:** Focused RBAC/audit tests — 25 passed; full backend suite —
  115 passed; `node --check` passed for all 11 changed JavaScript files.
- **Limitations:** No `.env` or MongoDB access. MongoDB transaction and
  rollback behavior are mocked; a replica set or sharded cluster is required
  in deployment. Workspace routes, invitations, membership administration,
  team/record scope, and platform-admin access remain pending. No commit or
  push.

### 2026-12-01 — Password-reset service foundation

- **Status:** Completed as a service foundation; delivery and API integration
  remain pending.
- **Files changed:** `backend/src/services/password-reset.service.js`,
  `backend/test/password-reset.service.test.js`, and `backend/README.md`.
- **Verification:** `npm test` — 68 passed; both changed JavaScript files
  passed `node --check`.
- **Limitations:** MongoDB transaction behavior was mocked, not integration
  tested. No email delivery, route, or frontend was added. No commit or push.

### 2026-12-01 — Project progress tracker created

- **Status:** Completed; this document is the initial project progress log.
- **Files changed:** `docs/PROJECT-PROGRESS.md` only.
- **Verification:** Documentation-only; no test command run.
- **Git:** Not committed or pushed.

### 2026-12-01 — Authentication API route foundation

- **Status:** Two routes completed; registration, login, logout, `/me`, and
  forgot-password remain blocked pending approved contracts.
- **Files changed:** `backend/src/routes/v1/auth.routes.js` (new),
  `backend/src/routes/v1/index.routes.js`, `backend/test/auth.routes.test.js`
  (new), `backend/README.md`, and `docs/PROJECT-PROGRESS.md`.
- **Verification:** Focused route tests — 6 passed; full backend suite —
  74 passed; all three changed JavaScript files passed `node --check`.
- **Limitations:** No MongoDB connection, email delivery, session creation,
  cookies, CSRF enforcement, or frontend changes. Not committed or pushed.

### 2026-12-01 — Session management foundation

- **Status:** Service foundation completed. HTTP transport and policy remain
  pending.
- **Files changed:** `backend/src/services/session.service.js`,
  `backend/src/services/authentication.service.js`,
  `backend/test/session.service.test.js`, `backend/README.md`,
  `docs/authentication-decisions.md`, and `docs/PROJECT-PROGRESS.md`.
- **Verification:** Focused session tests — 13 passed; full backend suite —
  81 passed; all three changed JavaScript files passed `node --check`.
- **Limitations:** No real MongoDB concurrency/atomicity verification, routes,
  cookies, CSRF middleware, or frontend changes. Not committed or pushed.

### 2026-12-01 — Session security-review follow-up

- **Status:** Malformed stored-expiry handling and its unit coverage completed;
  real MongoDB concurrency verification remains pending.
- **Files changed:** `backend/src/services/session.service.js`,
  `backend/test/session.service.test.js`, `backend/README.md`, and
  `docs/PROJECT-PROGRESS.md`.
- **Verification:** Focused session tests — 14 passed; full backend suite —
  82 passed; syntax checks passed for both changed JavaScript files.
- **Limitations:** No replica-set test environment or integration harness was
  available in the repository; no database was accessed. The README now
  defines a real-replica-set integration plan and documents the user-wide
  revocation versus concurrent session-creation race. No commit or push.

### 2026-12-01 — Authentication policy proposal

- **Status:** Proposal documented; no lead or product-owner approvals were
  recorded at that point. The proposal preceded and was superseded by the
  later user-authorized authentication implementation.
- **Files changed:** `docs/authentication-decisions.md` and
  `docs/PROJECT-PROGRESS.md` only.
- **Verification:** Documentation-only review; no tests run.
- **Limitations:** All recommended values and choices remain proposals.
  Email delivery, role definitions, cookie deployment topology, shared
  rate-limit storage, and session-creation/revocation coordination still need
  decisions. No application code, `.env`, or MongoDB was accessed. No commit
  or push.

### 2026-12-01 — MVP authentication flow

- **Status:** Login, logout, and `/me` implemented; registration,
  forgot-password request/delivery, MFA, frontend integration, and production
  verification remain pending.
- **Files changed:** `backend/.env.example`;
  `backend/src/config/authentication.js`;
  `backend/src/models/auth-rate-limit.model.js`;
  `backend/src/models/session.model.js`;
  `backend/src/services/auth-rate-limit.service.js`;
  `backend/src/services/session.service.js`;
  `backend/src/utils/auth-cookie.js`;
  `backend/src/middleware/require-session.js`;
  `backend/src/middleware/require-csrf.js`;
  `backend/src/routes/v1/auth.routes.js`;
  `backend/src/app.js`; `backend/src/server.js`;
  `backend/test/auth-rate-limit.service.test.js`;
  `backend/test/auth.routes.test.js`;
  `backend/test/session.service.test.js`;
  `backend/test/auth-data-foundation.test.js`;
  `backend/test/api-foundation.test.js`;
  `backend/README.md`; `docs/authentication-decisions.md`; and
  `docs/PROJECT-PROGRESS.md`.
- **Verification:** Focused authentication/session/rate-limit/API tests
  passed; full `npm test` — 99 passed, 0 failed; `node --check` — 16 changed
  JavaScript files passed.
- **Limitations:** No `.env` access or MongoDB connection. Mock tests do not
  establish real transaction, index, or concurrent session creation/revocation
  behavior. Production must provision a transaction-capable MongoDB topology,
  shared HMAC key, trusted proxies, HTTPS, and same-site origins. No commit or
  push.

### 2026-12-01 — Next.js frontend foundation

- **Status:** Frontend foundation completed. Authentication is limited to the
  login UI and API-client contract; recovery UI, protected workspace pages, and
  MVP product workflows remain pending.
- **Files created or modified:** `frontend/.env.example`;
  `frontend/README.md`; `frontend/package.json`;
  `frontend/app/page.tsx`; `frontend/app/layout.tsx`;
  `frontend/app/globals.css`; `frontend/app/login/page.tsx`;
  `frontend/components/app-shell.tsx`; `frontend/lib/api-client.mjs`;
  `frontend/test/api-client.test.mjs`;
  `docs/authentication-decisions.md`; and
  `docs/PROJECT-PROGRESS.md`.
- **Verification:** From `frontend/`, `npm test` — 6 passed, 0 failed;
  `npm run lint` — passed; `node --check .\lib\api-client.mjs` — passed.
  `npm run build` — passed with default Turbopack in an isolated copy using
  local dependencies; TypeScript checks passed and `/`, `/login`, and
  `/_not-found` were prerendered. Browser checks of `/` and `/login` returned
  HTTP 200.
- **Limitations:** The build used an isolated copy to avoid loading a project
  `.env`; no `.env` was accessed and no MongoDB was connected. The API origin
  must be configured for each deployment. No registration, recovery flow,
  protected workspace UI, MFA enrollment, or business workflow was added.
  No backend behavior was changed. No commit or push.

### 2026-12-01 — Frontend authentication integration

- **Status:** Login, session restoration, current-user display, and logout
  integrated with existing backend endpoints. Backend authentication behavior
  was not modified.
- **Files created or modified:** `frontend/lib/auth-api.mjs`;
  `frontend/components/auth-provider.tsx`;
  `frontend/components/auth-header.tsx`;
  `frontend/components/app-shell.tsx`; `frontend/app/layout.tsx`;
  `frontend/app/login/page.tsx`; `frontend/app/globals.css`;
  `frontend/test/auth-api.test.mjs`; `frontend/README.md`; and
  `docs/PROJECT-PROGRESS.md`.
- **Verification:** `npm test` — 12 passed, 0 failed; `npm run lint` —
  passed; `node --check .\lib\auth-api.mjs` — passed; isolated `npm run build`
  — passed with TypeScript checking and static prerendering of `/`, `/login`,
  and `/_not-found`. Browser rendered `/login` and its no-backend session
  retry state.
- **Limitations:** The tests mock HTTP responses and do not verify a live
  backend session, browser cookie exchange, CORS, or MongoDB behavior. No
  `.env` was accessed and no MongoDB was connected. Registration, recovery
  UI, protected workspace UI routes, and business workflows remain pending.
  No commit or push.

### 2026-12-01 — Commissions backend foundation

- **Status:** Implemented a workspace-scoped commission-record foundation
  linked to existing deals. It supports initial provisional arrangements,
  exact amount and split validation, listing/details/version history,
  reasoned amendments, confirmation, and audit events. It records terms only;
  payments, transfers, custody, payouts, lending, and tax calculations are
  not implemented.
- **Files created:** `backend/src/config/commission-lifecycle.js`;
  `backend/src/utils/commission-money.js`;
  `backend/src/models/commission-arrangement.model.js`;
  `backend/src/services/commission.service.js`;
  `backend/src/routes/v1/commission.routes.js`;
  `backend/test/commission-money.test.js`;
  `backend/test/commission.service.test.js`; and
  `backend/test/commission.routes.test.js`.
- **Files modified:** `backend/src/routes/v1/workspace.routes.js` mounts the
  commissions router; `backend/README.md` documents the API contracts,
  financial representation, security, assumptions, and limitations; and
  `docs/PROJECT-PROGRESS.md` records this task.
- **Endpoints:** `POST /api/v1/workspaces/:workspaceId/deals/:dealId/commissions`;
  `GET /api/v1/workspaces/:workspaceId/commissions`;
  `GET /api/v1/workspaces/:workspaceId/commissions/:arrangementId`;
  `GET /api/v1/workspaces/:workspaceId/commissions/:arrangementId/versions`;
  `PATCH /api/v1/workspaces/:workspaceId/commissions/:arrangementId`; and
  `POST /api/v1/workspaces/:workspaceId/commissions/:arrangementId/confirm`.
  Reads use `commissions.view`; creation/amendment use
  `commissions.manage`; confirmation uses `commissions.approve`. All access
  is scoped by the validated active-workspace tenant context, and every split
  participant is checked against an active membership in that workspace.
- **Financial representation:** API amounts are decimal strings, persisted
  as MongoDB Decimal128, and calculations use integer BigInt paise/rate units,
  not JavaScript floating-point arithmetic. The implementation is INR-only
  with two fractional digits and rejects percentage results that cannot be
  represented exactly in paise. Fixed splits must equal the commission amount
  and percentage splits must total 100% before confirmation. Mutations and
  corresponding audit events run in MongoDB transactions. Amendments create
  a reasoned new version and supersede the old one; stale `expectedVersion`
  values are rejected.
- **Assumptions (not lead-approved):** One arrangement per deal; any active
  workspace role is eligible as a beneficiary because an eligible-role policy
  and membership-list API do not exist; callers provide explicit percentage
  base description and amount; and no rounding/tolerance policy is inferred.
  Provisional arrangements may have incomplete splits, but confirmation
  revalidates exact totals and active memberships.
- **Verification:** From `backend/`, focused `node --test
  test/commission-money.test.js test/commission.service.test.js
  test/commission.routes.test.js` — 20 passed, 0 failed; full `npm test` —
  156 passed, 0 failed; `node --check` passed for all 9 commission-task
  JavaScript files; `git diff --check` passed.
- **Limitations and pending work:** All transaction, rollback, and index tests
  use mocks; no MongoDB was accessed, so real transaction support, index
  creation/enforcement, and rollback behavior have not been verified.
  Deployment requires a replica set or sharded cluster. Multiple arrangements
  per deal, additional currencies, rounding/tolerance, deductions, tax,
  document links, an approved beneficiary-role policy, and later payment
  workflows require product decisions or future modules. No `.env` was
  accessed; no files were staged, committed, or pushed.
- **Git status:** Worktree remains uncommitted on `master`, which tracks
  `origin/master`; this task preserved the existing local Deals backend and
  frontend changes and did not stage, commit, or push.

### 2026-12-02 — Agent deal mutation scope guard

- **Status:** Added service-level protection preventing Agents from updating
  or changing the status of deals explicitly assigned to another workspace
  member. Agents also cannot create or change an assignment to another member.
  Unassigned deals retain existing Agent mutation behavior; this is a narrow
  mitigation, not an approved record-scope policy.
- **Security finding:** Deal list and detail reads still filter by workspace
  only. Agent access to deals assigned to others remains possible until the
  product owner approves role-based own/team/workspace read scopes, unassigned
  record handling, and team relationships. See
  [authentication-decisions.md](./authentication-decisions.md).
- **Files modified:** `backend/src/services/deal.service.js`,
  `backend/test/deal.service.test.js`, `docs/authentication-decisions.md`, and
  `docs/PROJECT-PROGRESS.md`. Service and test files were pre-existing
  untracked worktree files and were preserved in place.
- **Verification:** Focused deal service/routes — 21 passed; full backend
  suite — 161 passed; `git diff --check` — passed. Tests use doubles and do
  not establish live MongoDB or production authorization behavior.
- **Git:** Existing worktree changes were preserved. No files were staged,
  committed, or pushed.
