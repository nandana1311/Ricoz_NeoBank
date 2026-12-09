# Ricoz Authentication Decision Document

## Status and source basis

**Status: MVP authentication-flow defaults selected 2026-12-01 under explicit
user authorization.** These engineering decisions are not project-lead
approvals or new PRD requirements. Product choices outside this flow remain
open; implementation details and deployment prerequisites are recorded below.

This document uses the checked-in [PRD analysis](./PRD-analysis.md), which maps
requirements to PRD sections, and [Phase 0 product confirmation](./phase-0-product-confirmation.md).
The PRD is the product source of truth; the analysis explicitly says the
authentication, onboarding, and session choices remain open. The
[backend README](../backend/README.md) and current backend authentication
foundation are implementation context, not product approval.

In this document:

- **PRD confirms** means the analysis identifies this as a PRD requirement or
  capability.
- **Selected engineering default** means it was chosen for this implementation
  under the current user authorization; it is not a project-lead sign-off.
- **Open** means the choice remains unimplemented or requires a product/
  deployment decision.

## MVP authentication decisions at a glance

| Area | Current decision | PRD status | Trade-off / remaining scope |
|---|---|---|---|---|
| Registration | Still open; prior independent-agent/single-user plus brokerage-invitation approach remains a proposal only. No registration route was added. | Registration/invitation is MVP scope; launch mode is open (§§8, 10–11). | Requires workspace, inviter, and membership rules. |
| Email verification | Required before login/session issuance and protected access, using existing eligibility checks. No email provider/delivery is selected. | Unverified users cannot access protected data (§10). | A verified address is required; delivery remains separate. |
| Login | Normalized email + password; generic `401` for invalid, unknown, unverified, inactive, or suspended accounts. | Authentication required; method is open (§§10, 37). | Reuses the existing credential service; password guessing is bounded by the shared limiter. |
| Sessions | 12-hour absolute expiry, 30-minute inactivity timeout, no sliding absolute renewal; server checks expiry, revocation, activity, and current account eligibility. | Expiry handling is required; values are open (§§10, 37). | Idle activity requires a database touch; session creation/revocation still has a documented race. |
| Cookies | Production uses host-only `__Host-ricoz_session`, `HttpOnly; Secure; SameSite=Lax; Path=/`, no `Domain`; non-secure cookies are allowed only for development with an HTTP loopback frontend. | Secure UX is required; exact transport/settings are unspecified (§§7, 36, 42). | Browser clients must use the configured same-site HTTPS deployment in production. |
| CSRF | Hash-only, session-bound token in a client-readable CSRF cookie; unsafe cookie-authenticated requests must send the same value in `X-CSRF-Token`. Also require exact configured `Origin`. `/me` does not return the token. | Required for cookie sessions; delivery/header details are unspecified (§§37, 42–54). | Current frontend auth code reads the cookie and attaches the header. Active-session CSRF still needs live verification with an approved test account. |
| Password policy | No new minimum/composition rule was added; the existing password service accepts 1–1024 UTF-8 bytes and uses versioned scrypt. | Adaptive hashing required; exact user-facing policy remains open (§§10, 36, 44). | The earlier 12-character proposal is not enforced. |
| Rate limiting | MongoDB atomic fixed windows: login 5/account and 20/IP per 15 minutes; reset 3/token and 10/IP per hour. Counts include all attempts; keys use HMAC; no in-memory fallback. | Repeated failed authentication must be limited/logged; exact values are not in PRD (§§10, 42–54). | Requires shared MongoDB, a shared HMAC key of at least 32 bytes, indexes, and correctly trusted proxy IPs. |
| MFA | Enrollment/challenge not implemented. Login has a clear pre-session boundary for a future MFA gate; role and MFA state do not yet exist. | MFA scope is open (§10). | Do not expose privileged business operations until role policy and MFA enforcement are designed. |
| Logout | Idempotently revokes only the current valid session and clears both auth cookies; active sessions require Origin and CSRF validation. | Login/logout and revocation are in scope (§§10, 25–27, 40). | User-wide reset revocation remains non-serialized with concurrent session creation. |

These are engineering defaults for the implemented routes, not evidence that
the project lead approved the broader product policy. The PRD does not specify
the numeric thresholds/lifetimes or the cookie and CSRF details.

## 1. Account registration and invitation-led onboarding

- **Decision required:** Choose whether users may self-register, whether
  onboarding is invitation-only, and which workspace types (brokerage or
  solo-agent) can be created or joined at launch. Define invitation lifetime,
  revocation, and acceptance rules.
- **PRD explicitly confirms:** Account registration/invitation and workspace
  onboarding are MVP capabilities. The PRD analysis leaves self-registration
  and the solo-agent versus brokerage launch model open. Invitation tokens are
  to be stored hashed; expired or revoked invitations must fail. Workspace
  ownership transfer requires confirmation and audit.
- **Recommended MVP default (unapproved):** Allow independent-agent
  self-registration only into a single-user workspace. Require invitations
  for joining a brokerage; do not allow public brokerage workspace creation.
  Use a high-entropy, single-use invitation token, persist only its hash, and
  reject expired or revoked invitations. A seven-day invitation lifetime is a
  proposal, not a PRD value. If the lead does not approve solo workspaces,
  use brokerage invitation-only onboarding and explicitly defer independent
  self-registration.
- **Trade-off:** The hybrid preserves a path for both target personas while
  keeping brokerage membership controlled, but creates separate onboarding
  paths and depends on a confirmed solo-workspace and ownership model.
- **Lead/product-owner approval required:** **Yes.** Registration mode,
  workspace launch types, and invitation lifetime affect product onboarding
  and abuse controls.
- **Dependencies and implementation impact:** Requires approved workspace
  types, inviter permissions, invitation recipient matching, and membership
  rules. Add invitation persistence and atomic acceptance/revocation behavior;
  enforce tenant isolation and audit acceptance and ownership changes. The
  PRD's requirement to work without unapproved external integrations must be
  reconciled with delivery of invitations.

## 2. Email verification and account eligibility

- **Decision required:** Define when an account becomes eligible for protected
  access, whether email verification is required for every onboarding path,
  and which account lifecycle states and transitions are supported.
- **PRD explicitly confirms:** Unverified accounts cannot access protected
  data. Account status, email verification, and authentication-provider
  references belong in the account lifecycle. The email provider and
  authentication choices remain open.
- **Selected engineering default (implemented):** Deny protected
  access until the email address is verified and the account is in an
  explicitly eligible state. Keep lifecycle states and transitions
  server-controlled; fail closed for unknown or suspended states. Do not treat
  invitation acceptance alone as email verification unless the approved flow
  establishes that the invited address is controlled by the recipient.
- **Current boundary:** An unverified account may complete the minimum signup or
  invitation-acceptance steps needed to verify its address, but cannot obtain
  an authenticated session or access workspace data before verification.
- **Trade-off:** This honors the PRD access boundary but makes a reliable
  verification-delivery method a launch dependency. No email provider or
  verification-token lifetime is selected here. The existing active-and-
  verified eligibility predicate is reused; no lifecycle enum is invented.
- **Still open:** Email provider/delivery, invitation verification behavior,
  and lifecycle states beyond the existing fail-closed eligibility check.
- **Dependencies and implementation impact:** The current `User` model has
  `emailVerifiedAt`, but `status` has no enum or default. The current email
  normalizer trims and lowercases the entire address and performs basic
  shape/length checks; it does not verify deliverability or apply
  provider-specific alias rules. Confirm that canonicalization behavior is
  acceptable before relying on it for account lookup and uniqueness. The
  existing verification service stores token hashes and updates
  `emailVerifiedAt` only after a valid token is consumed, but no email-delivery
  provider or token lifetime is approved. Its token-consumption and user-update
  operations are separate; transaction behavior has not been verified against
  a live database.

## 3. Password policy and scrypt configuration

- **Decision required:** Set the user-facing password length/policy, maximum
  accepted input, and production password-hash parameters and upgrade policy.
- **PRD explicitly confirms:** Passwords must not be stored in plaintext;
  password storage must use an adaptive hash. The PRD does not prescribe a
  password composition rule, minimum length, or algorithm parameters.
- **Selected engineering default:** The authentication routes add no new
  password minimum or composition rule. Continue to rely on the current
  password service's non-empty, 1024 UTF-8-byte technical bounds and its
  versioned `scrypt$v1` format (`N=32768`, `r=8`, `p=1`, 16-byte salt,
  64-byte derived key).
- **Trade-off:** This preserves existing credentials and service behavior but
  does not establish a user-facing minimum policy. The earlier 12-code-point
  proposal is not implemented.
- **Still open:** Choose and enforce a new-password minimum, user messaging,
  production hash cost/load targets, and hash-upgrade behavior before
  registration or password-policy changes.
- **Dependencies and implementation impact:** The current password service
  already validates non-empty passwords up to 1024 UTF-8 bytes and verifies
  supported hashes with constant-time key comparison. Decide the minimum and
  whether existing records must be rehashed after successful login. Login
  handling must treat malformed/unsupported stored hashes as a safe
  authentication failure, not expose storage details, and avoid returning
  different public errors for unknown users and wrong passwords.

## 4. Login failure throttling

- **Decision required:** Approve throttling dimensions, thresholds, delay or
  lockout behavior, reset rules, and security-event retention.
- **PRD explicitly confirms:** Repeated failed authentication attempts must be
  rate-limited and logged. Auth security events must be logged with safe
  account-existence responses.
- **Selected engineering default (implemented):** Use MongoDB atomic fixed
  windows shared by all API instances. Login permits 5 requests per normalized
  account and 20 requests per source IP per 15 minutes. Password reset permits
  3 attempts per raw reset-token identity and 10 per source IP per hour.
  Counters include successful login attempts as well as failures. Exceeding a
  limit returns a generic `429` with `Retry-After`; the bucket resets at its
  fixed-window boundary. There is no permanent account lockout or progressive
  delay.
- **Trade-off:** Shared atomic counters work across instances and restarts;
  account/IP thresholds can affect shared office networks and can temporarily
  inconvenience a targeted account. Per-token reset throttling is not a
  substitute for the unimplemented forgot-password request controls.
- **Selected storage and failure behavior:** Counter keys are HMACs of scope,
  identity, and time bucket; raw email, IP, and reset tokens are not stored.
  MongoDB is the shared store. If `AUTH_RATE_LIMIT_HMAC_KEY` is absent or
  shorter than 32 bytes, login and reset fail closed with `503`; there is no
  in-memory fallback. Database errors also prevent authentication. The key
  must be at least 32 random bytes and identical across instances. Unique and
  TTL indexes are created at startup.
- **Source IP requirement:** Express does not trust forwarded headers by
  default. Configure `TRUST_PROXY_CIDRS` only with actual trusted proxy
  addresses/CIDRs; otherwise the limiter uses the direct peer address and may
  group clients behind a proxy.
- **Still open:** Threshold tuning, retention/privacy review, and rate
  limiting for a future forgot-password request remain operational decisions.

## 5. Session lifetime, renewal, and revocation

- **Decision required:** Set idle and absolute lifetime, renewal behavior,
  concurrent-session policy, and the events that revoke one or all sessions.
- **PRD explicitly confirms:** Login/logout and expired-session behavior are
  required. Session lifetime is explicitly open. The PRD includes session
  revocation as an administrative capability and requires secure session
  handling.
- **Selected engineering default (implemented):** Use a 30-minute inactivity
  timeout and a 12-hour absolute lifetime. Track `lastActivityAt` server-side;
  activity touches never extend the absolute `expiresAt`. Re-evaluate account
  eligibility on each session lookup.
- **Trade-off:** Shorter inactivity windows reduce unattended-session
  exposure but can interrupt long forms or field work. No sliding renewal is
  simpler to reason about but requires a fresh login after the absolute limit.
  The chosen 30-minute/12-hour values are engineering defaults, not PRD values.
- **Dependencies and implementation impact:** The current `Session` model
  requires `expiresAt`, and the session service requires the caller to supply
  an explicit future expiry. It creates opaque session and CSRF tokens, stores
  only their hashes, checks expiry/revocation, reuses the current
  authentication service's fail-closed active-and-email-verified eligibility
  check, and conditionally revokes one or all active sessions. This describes
  current code, not project-lead approval of the lifecycle rule. The route
  hands raw session/CSRF values only to cookie transport and never returns or
  logs them. The service enforces idle expiry when given the explicit timeout
  and atomically touches valid sessions. Absolute expiry and revocation remain
  authoritative. TTL indexes are cleanup only; every use checks expiry and
  revocation.
- **Known implementation limitation:** The current user-wide `updateMany`
  revocation does not serialize with concurrent session creation. An
  in-flight login could create a session after a password-reset revocation
  unless issuance and revocation use an approved synchronization/versioning
  design. The existing mock tests do not establish this race's behavior on
  MongoDB; resolve the required guarantee before relying on revocation as a
  strict credential-change boundary.

## 6. Session cookie security

- **Decision required:** Decide whether browser authentication uses
  cookie-backed sessions or another transport, and define cookie scope,
  persistence, and development behavior.
- **PRD explicitly confirms:** The frontend must not store long-lived
  sensitive tokens in `localStorage`; secure session UX is required. CSRF is
  required where cookie sessions are chosen. The PRD does not select the
  session transport or cookie attributes.
- **Selected engineering default (implemented):** Use a
  `__Host-ricoz_session` cookie with `HttpOnly`, `Secure`, `SameSite=Lax`,
  `Path=/`, and no `Domain`, over HTTPS in production. Cookie expiry aligns
  with the 12-hour absolute session limit. Insecure cookie mode is restricted
  to development plus an HTTP loopback frontend; HTTPS origins remain secure
  even if `NODE_ENV=development`.
- **Trade-off:** These attributes reduce script access, transport exposure,
  and cookie-scope risk. Cross-site frontend/API deployment may require
  `SameSite=None; Secure`, credentialed CORS, and a reviewed domain/origin
  design; that deployment-dependent alternative is not selected by this
  proposal.
- **Still open:** Deployment must use HTTPS and a same-site frontend/API
  arrangement. If deployment is cross-site, revisit the cookie and CSRF
  contract rather than weakening it implicitly.
- **Dependencies and implementation impact:** Requires the frontend/backend
  origin and deployment topology, CORS credentials policy, and domain
  decisions. Cross-site deployments may require `SameSite=None; Secure` and
  stronger origin/CSRF controls; do not assume that configuration without
  approving the architecture. Never place the session secret in browser
  storage or logs.

## 7. CSRF token delivery, validation, and rotation

- **Decision required:** For cookie-backed sessions, define how the browser
  obtains the CSRF token, which requests require it, how the server validates
  it, and when it rotates.
- **PRD explicitly confirms:** CSRF protection applies where cookie sessions
  are chosen. The PRD does not specify token transport, header name, origin
  policy, or rotation schedule.
- **Selected engineering default (implemented):** Use a session-bound
  synchronizer token and persist only its hash. Deliver the raw CSRF value in a
  readable `__Host-ricoz_csrf` cookie; require the frontend to copy it to
  `X-CSRF-Token` on unsafe cookie-authenticated requests. It is not returned
  by `/me`. Validate against the stored session hash in constant time and
  check the exact configured frontend `Origin` on state-changing auth routes.
  The token rotates with session replacement. Never log the token or hash.
- **Trade-off:** The readable CSRF cookie is not an authentication
  credential; the header requirement and server-side session-bound hash
  prevent ambient cookies alone from authorizing unsafe requests. Frontend
  integration for the current auth flow is implemented. Live active-session
  verification and middleware coverage on every future unsafe
  cookie-authenticated route remain required.
- **Dependencies and implementation impact:** The backend has
  `csrfTokenHash` in the session schema, a CSRF generation/hash/constant-time
  verification utility, and service-level session creation and CSRF
  verification. The login route hands raw session and CSRF values to cookies
  only. Unsafe authentication requests use CSRF middleware, and Origin is
  checked for authentication state changes. Frontend integration for current
  login/session/logout flows is implemented. Middleware wiring on future
  unsafe routes and live active-session verification remain required.

## 8. Password-reset and verification-token expiry

- **Decision required:** Set lifetimes for password-reset and email-verification
  tokens, plus resend, invalidation, and concurrent-consumption behavior.
- **PRD explicitly confirms:** Reset tokens must expire and be single-use;
  unverified accounts cannot access protected data. The PRD does not set
  token lifetimes or explicitly specify email-verification-token expiry.
- **Recommended secure technical default (unapproved):** Start with a
  30-minute password-reset lifetime and a 24-hour email-verification
  lifetime, both configurable and single-use. Store only high-entropy token
  hashes, check purpose and expiry at use, and consume atomically with a
  conditional update so concurrent requests cannot both succeed. Invalidate
  prior tokens when issuing a replacement for the same user and purpose.
  Invalidate relevant outstanding reset tokens after a password change.
- **Lead/product-owner approval required:** **Yes** for expiry, resend, and
  recovery behavior; **technical/security lead approval** for atomic
  consumption and invalidation semantics.
- **Dependencies and implementation impact:** The current `AuthToken` model
  supports `email_verification` and `password_reset`, requires an explicit
  immutable `expiresAt`, hides its hash, and has `consumedAt`; the state
  utility checks expiry and consumption. The existing email-verification and
  password-reset services issue hashed tokens and require caller-supplied
  expiry; the password-reset service consumes its token, updates the password,
  and revokes sessions in a transaction. These services do not send email,
  and real transaction behavior has not been verified. No token lifetime,
  resend, or delivery policy is approved. TTL indexes are cleanup aids and
  cannot replace explicit expiry checks. Invitation expiry is a separate
  onboarding decision.

## 9. Generic authentication and recovery responses

- **Decision required:** Approve public response wording/status behavior for
  login, registration, invitation acceptance, verification resend, and
  password recovery, including whether account existence may ever be
  disclosed.
- **PRD explicitly confirms:** Safe account-existence responses are
  required. API errors must use stable codes and safe messages; internal
  errors must not be exposed. The PRD requires failed-attempt rate limiting.
- **Selected engineering default (implemented where routes exist):** Use a
  generic login failure for unknown users, wrong passwords, and ineligible
  accounts. Keep internal audit outcomes distinct but redacted; do not log
  credentials or recovery tokens. The password-reset service returns a
  generic result for known and unknown user IDs, but there is no
  forgot-password request route yet.
- **Still open:** Registration, verification resend, and forgot-password
  response contracts cannot be finalized until those workflows and delivery
  are implemented. The authentication service performs dummy password
  hashing for unknown accounts and malformed stored hashes; this is a timing
  mitigation, not a guarantee of timing-equivalent responses.
- **Dependencies and implementation impact:** Align response behavior across
  frontend/API contracts, rate limiting, email delivery, and the standard
  API error envelope. Avoid making unknown-account, disabled-account, and
  incorrect-password responses distinguishable through response bodies or
  materially different synchronous work.

## 10. Login method

- **Decision required:** Choose the credential identifier and supported
  sign-in methods for the MVP.
- **PRD explicitly confirms:** Authentication is an MVP capability. It does
  not select email/password, OTP, social sign-in, or an identity provider;
  these choices are open (§§10, 37).
- **Selected engineering default (implemented):** Use normalized email plus
  password as the sole initial sign-in method. Do not add OTP/SMS or social
  login to the first release. Require email verification and an eligible
  account before issuing a session. Return the existing generic
  `AUTHENTICATION_FAILED` response for unknown, incorrect, unverified, or
  ineligible accounts.
- **Trade-off:** Password-only sign-in has greater credential-stuffing
  exposure; shared rate limiting and privileged-user MFA remain necessary
  follow-up controls.
- **Dependencies and implementation impact:** The current service normalizes
  email, verifies passwords, and fails closed for accounts not active and
  verified. Login requires the active-and-verified eligibility check and
  creates a server-managed session. OTP/social sign-in and broader lifecycle
  states are not implemented.

## 11. MFA for privileged users

- **Decision required:** Define which permissions are privileged enough to
  require MFA and choose enrollment, recovery, and reset procedures.
- **PRD explicitly confirms:** MFA enforcement and authentication methods
  remain open; the PRD does not require MFA for a particular role (§10).
- **Selected engineering direction:** Keep the auth/session architecture
  suitable for a later MFA challenge, but do not claim MFA enforcement. A
  **future proposal, not implemented or approved**, is authenticator-app TOTP
  for platform administrators and brokerage owners/admins, optional MFA for
  ordinary agents, hashed one-time recovery codes, and a verified recovery
  procedure. SMS is not selected as the default second factor.
- **Trade-off:** TOTP raises the bar for takeover of high-impact accounts
  without an SMS provider, but enrollment, lost-device recovery, support, and
  role changes add operational work. Requiring it for ordinary agents can
  create additional onboarding friction.
- **Still open:** The role matrix, mandatory scope, enrollment deadline,
  recovery-code handling, and account-recovery safeguards need definition
  before privileged-account access policy is complete.
- **Dependencies and implementation impact:** The backend now contains a
  provisional engineering-default role/permission map, documented below; it is
  not lead-approved. No MFA schema or service exists. MFA reset should revoke
  sessions after the concurrency behavior is resolved.

## 12. Logout and session revocation behavior

- **Decision required:** Define logout response behavior, administrative
  revocation authority, revocation triggers, and behavior for in-flight
  authentication/session creation.
- **PRD explicitly confirms:** Login/logout and expired-session handling are
  required; platform administration includes suspension/session-revocation
  capabilities, and suspension must block access without deleting records
  (§§10, 25–27, 40).
- **Selected engineering default (implemented):** `POST /api/v1/auth/logout`
  revokes only the caller's current session, clears the session cookie even
  when the server-side session is absent or already revoked, and returns a
  generic idempotent success. Require CSRF for cookie-authenticated logout.
  Password reset revokes active sessions. **Proposed future policy, not yet
  implemented:** revoke all active sessions on account suspension and MFA
  factor reset. Require an authorized, audited administrative action to
  revoke another user's sessions; resolve identity and scope from trusted
  server-side authorization, never from a client-supplied user ID.
- **Trade-off:** Current-session logout avoids unexpectedly signing out a
  user's other devices, while security events invalidate all sessions.
  Repeated all-session revocation is safe, but `updateMany` is not a
  multi-document transaction and is not serialized with session creation.
- **Still open:** Administrative revocation authority/audit, role-change
  behavior, and guaranteed serialization between user-wide revocation and
  concurrent session creation.
- **Security blocker:** A login that verified old credentials may create a
  session after password-reset revocation completes. The current service does
  not coordinate issuance with user-wide revocation. If the required contract
  is “no session from stale authentication survives a credential change,”
  approve and implement a synchronization/versioning design before treating
  reset or suspension revocation as a strict boundary. Mock tests do not
  establish MongoDB race behavior; see the integration-test plan in the
  [backend README](../backend/README.md).

## 13. Workspace roles and authorization foundation

- **PRD explicitly confirms:** Workspace membership and RBAC are MVP
  capabilities; Platform Administrator is separate from workspace roles.
  Suggested role names exist, but the PRD leaves the exact role matrix and
  record scopes open.
- **Selected engineering default (implemented, not approved):** Workspace
  membership uses six stable role codes: Brokerage Owner, Brokerage Admin,
  Team Manager, Agent, Finance/Operations, and Read-only Reviewer. The
  creator of a workspace is an active Brokerage Owner. A centralized
  permission map grants owner/admin workspace controls, narrower operational
  permissions to Team Manager and Agent, financial permissions to
  Finance/Operations, and view-only permissions to Read-only Reviewer.
  Platform Administrator is a separate namespace and is not accepted as a
  workspace membership role.
- **Model assumptions:** Workspace and membership state is `active` or
  `suspended`; invitation-pending membership is omitted until invitations
  exist. Workspace type is omitted because brokerage versus solo-agent launch
  is unresolved. A workspace must be active and the authenticated user must
  be active and email-verified for membership validation to succeed.
- **Tenant enforcement:** Routes should select a workspace via
  `:workspaceId`, run session authentication, then
  `createRequireWorkspaceMembership`, then `requirePermission`. The
  membership service verifies the authenticated user, active membership, and
  active workspace before attaching an immutable server-side tenant context.
  Body-supplied workspace IDs are not used by that middleware. Every future
  workspace-owned data query must also include the validated workspace ID.
- **Completed narrow mutation mitigation (2026-12-02):** Deal update and
  status-change service lookups and atomic writes now exclude deals assigned
  to another member when the actor is an Agent. Agents cannot create or change
  an assignment to another member; they also cannot clear an existing
  assignment through the update endpoint. Unassigned deals retain prior Agent
  mutation behavior. This is a targeted mitigation only; it is not an approved
  role-to-record-scope policy.
- **Security finding — read/list scope pending approval (PRD §12):** The
  workspace deal list endpoint
  `GET /api/v1/workspaces/:workspaceId/deals` (`listDeals`) and detail
  endpoint `GET /api/v1/workspaces/:workspaceId/deals/:dealId` (`getDeal`)
  filter by workspace but do not restrict records by assigned Agent or team.
  Agents with `deals.view` can therefore read deals assigned to other
  workspace members. The PRD requires record-level scope but does not map
  roles to own, team, or workspace-wide access. Do not implement a read/list
  policy until the product owner approves that mapping, treatment of
  unassigned deals, and any team relationships. The same approval must make
  financial-data visibility explicit before applying role-specific access to
  commission records.
- **Still open:** Project-lead approval of the role/permission matrix,
  workspace types/onboarding, owner transfer and role-change authority,
  invitation lifecycle, the own/team/workspace record-scope matrix,
  privileged-role MFA, and separate platform-administrator policy. The
  current middleware provides workspace-level permission checks; the deal
  mutation service has the narrow Agent mitigation above, but deal list/detail
  reads and general team-level scope are not implemented. The workspace HTTP
  API currently exposes create, list, and member-validated details routes;
  invitations and membership changes remain unimplemented.
- **Transaction limitation:** Workspace creation, initial owner membership,
  and their audit records are submitted in one MongoDB transaction. Unit tests
  mock transaction execution; deployment needs replica-set or sharded-cluster
  transaction support, and real rollback behavior remains unverified.

## Lead confirmation checklist

Login, logout, and `/me` now use the engineering defaults described above.
The following product, deployment, and security decisions remain open; the
defaults selected for this implementation are engineering choices, not
project-lead approvals:

1. Solo-agent self-registration versus brokerage invitation onboarding,
   workspace creation, invitation expiry, and invitation authority.
2. Account lifecycle states beyond the existing active-and-verified
   eligibility predicate; email provider and delivery.
3. User-facing password minimum policy and hash cost/load review.
4. Rate-limit threshold tuning, retention/privacy, and future forgot-password
   request throttling.
5. Same-site production deployment, trusted-proxy CIDRs, and shared
   `AUTH_RATE_LIMIT_HMAC_KEY` provisioning.
6. Privileged roles requiring MFA, enrollment/recovery, and MFA-reset
   revocation.
7. Administrative revocation authority/audit, role-change behavior, and the
   concurrent session-creation race.
8. Password-reset and verification-token expiry, resend, and delivery
   behavior.
9. Registration, invitation, verification-resend, and forgot-password
   response/flow contracts.
10. The implemented workspace role/permission defaults and the record/team
    scope model before exposing protected business-resource routes. For deals,
    specifically approve role access to own, team, unassigned, and
    workspace-wide records, and define team relationships and financial-data
    visibility before changing read/list behavior.

These are decision items, not implementation instructions or approvals.
