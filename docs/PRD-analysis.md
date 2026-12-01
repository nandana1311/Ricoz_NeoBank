# Ricoz PRD v2.0 — MVP Analysis and Implementation Roadmap

## Source and status

- **Source:** Ricoz India Real Estate Financial Operating System PRD, version 2.0, dated 22 November 2026.
- **Coverage:** Complete 60-page PRD supplied with the project request and reviewed.
- **Status:** The PRD is a comprehensive working specification. It explicitly contains product-owner and engineering decisions that remain open.
- **Traceability:** The PRD suggests requirement ID families in §58 but does not assign individual IDs to every requirement. This analysis cites PRD sections and does not invent requirement IDs.

Use the PRD as the source of truth. This document distinguishes confirmed scope from decisions that still require confirmation. It is not legal, tax, lending, or regulatory advice.

## 1. Confirmed product scope

Ricoz is an India-first, responsive web product for organizing the financial workflow around real-estate deals. The MVP records deals, commission expectations and splits, payment events, expenses, supporting documents, tax-related records, and business visibility. It does not move money or determine legal entitlement, tax liability, property ownership, or transaction completion.

### Explicit MVP capabilities — PRD §8

1. Account registration/invitation
2. Authentication
3. Organization workspace setup
4. Role-based access control
5. Agent management
6. Deal records
7. Commission terms
8. Commission split records
9. Payment events
10. Expense records
11. Receipt uploads
12. Dashboards
13. Filters
14. CSV exports
15. Audit events
16. Separate platform-admin area

Tax-record organization and export are also described as MVP product capabilities in §§6, 21, and 28. Whether particular GST/TDS fields are included in MVP remains open (§55). Tax reserve planning is optional and may be disabled by workspace (§22).

### Confirmed constraints and non-goals

- Initial market: India; INR is the default currency. Store timestamps in UTC and display in the user's selected Indian time zone by default (§7).
- Multi-tenancy is required. Each brokerage is an organization boundary; cross-organization access is prohibited unless a sharing workflow is approved (§4).
- MVP must work without external integrations (§§8, 31).
- No direct lending, credit underwriting, wallet, payment custody, payment initiation, automated tax filing, statutory tax calculation, property listing publication, or assumed national MLS (§§6, 32).
- Do not hard-code universal commission rates, tax rates, credit rules, or legal determinations (§§5–7, 17, 21, 47).
- Do not store bank passwords, UPI PINs, card CVVs, plaintext passwords, access tokens, or unnecessary sensitive data (§§36, 44).
- Technology stack: Next.js, Node.js, Express.js, MongoDB; the current backend uses Mongoose (§§2, 42).

## 2. Personas, roles, and permissions

### Personas — PRD §6

- Independent Agent
- Brokerage Owner
- Team Manager
- Finance/Operations User
- Platform Administrator
- Read-only Reviewer

Personas describe user needs; they are not by themselves a permission matrix.

### Suggested workspace roles — PRD §12

- Brokerage Owner
- Brokerage Admin
- Team Manager
- Agent
- Finance/Operations
- Read-only Reviewer
- Platform Administrator is a **separate platform role**, not a workspace role.

The role names are suggested in the PRD; exact default roles and their permission matrix remain open.

### Required permission behavior

- Action permissions include view, create, update, archive, approve, export, invite, manage roles, and administer workspace settings.
- Record scope may be own records, assigned team records, or all workspace records.
- Effective access is the intersection of role permission, workspace membership, record scope, and explicit restrictions.
- Default deny. A user cannot grant permissions beyond their authority.
- Workspace membership and platform administration are separate authorization domains.
- Frontend navigation hiding is not authorization: every protected API must enforce permission.
- Platform support access to sensitive content must be minimized, permissioned, and time-bound or explicitly approved. Platform Admin and Brokerage Admin must not be conflated.

## 3. Requirement-to-implementation mapping

The table maps PRD sections to responsibilities and prerequisites. Optional or unresolved behavior is labeled rather than assumed.

| Requirement area | Frontend responsibilities | Backend responsibilities | Database requirements | Dependencies and acceptance evidence |
|---|---|---|---|---|
| Auth and account lifecycle (§10) | Registration/invitation acceptance where enabled; verification, login/logout, reset, expired-session and error states; protected-route UX | Verify credentials and authorization; password hashing; rate-limit and log auth security events; safe account-existence responses | User account status, normalized email, verification and auth-provider references; single-use expiring reset-token records or equivalent | Confirm auth methods, provider, MFA and session lifetime. Unverified users cannot access protected data; reset tokens expire and are single-use; repeated failures are rate-limited. |
| Workspace onboarding and membership (§11) | Workspace setup, active workspace indicator/switching, invitations and member management | Create only permitted workspace types; derive identity from session; validate membership; issue/revoke/accept invitations | Workspace, Membership, Invitation; hashed invite-token storage; workspace-scoped unique indexes | Confirm solo-agent vs brokerage launch and self-registration. Workspaces are isolated; expired/revoked invites fail; ownership transfer requires confirmation and audit. |
| RBAC and agent management (§§6, 12) | Show only permitted actions/navigation; workspace/team views | Enforce action and record scope on every route; prevent privilege escalation; test denied access | Membership role/scope and any chosen role/permission representation; team references require design clarification | Approve exact role matrix. Default deny; cross-user and cross-workspace negative tests pass; platform role remains separate. |
| Deals and lifecycle (§§13–15) | Deal list/detail/create/edit; search/filter; stage and archive flows; validation and history display | Validate required fields, workspace references, transitions, archive/delete rules and concurrency | Deal with `workspaceId`, assigned agent, optional team/contact references, stage/date fields and actor/timestamps; stage history preserved | Confirm client-name requirement. Authorized users can create/edit/search/filter/archive; stage changes record old/new stage, actor/time; lost records remain historical and leave active totals; linked financial history is not destroyed. |
| Commission arrangements and splits (§§16–17) | Terms, explicit percentage base, split editor, provisional/confirmed states, mismatch and amendment UX | Deterministic decimal-safe calculations; validate base, beneficiaries and total; preserve versions and reasons | CommissionArrangement, CommissionSplit and related document references; version and source references | Confirm deduction categories and rounding policy. Percentage base is visible; mismatches block confirmation until resolved; amendments do not overwrite history. |
| Payment events (§18, §39) | Record partial receipt, status, correction/reversal and outstanding amount | Derive status/totals from valid events; enforce idempotency, correction links and permissions; do not initiate/verify transfers | PaymentEvent references arrangement and optional document; correction references original event; tenant scope | Confirm deal-level receipt vs downstream payout scope. Amount/date required; partial receipts update outstanding; corrections preserve original and reason; duplicate retry does not duplicate payment. |
| Expenses and review (§19, §39) | Create/filter expense with or without receipt; show review state only if enabled | Validate payer, amount and optional deal; enforce any approved review/self-approval rules; audit transitions | Expense, category/configuration reference, optional Deal/Document, reviewer and timestamps | Confirm approval, reimbursement and self-approval policy. Expense saves with/without receipt; deal link is optional; filters include date/category/status/payer. |
| Documents and receipts (§20) | Upload progress/errors, metadata, versions, authorized downloads | Validate extension/content; reject unsupported files; authorize against parent record; scan via approved service before production | Document metadata and private storage key; workspace/parent references, checksum, version and uploader | Confirm size/type limits, retention/deletion and provider. No public/guessable file URLs; every download is authorized; upload/replace/delete are audited. |
| Tax-record organization and reserve (§§21–22) | User-entered record fields, period labels, exports and required disclaimers; reserve UI only if enabled | Preserve user-entered values/references; no statutory computation or filing; calculate reserve only from user-selected base/percentage if approved | Tax-record data and document references; reserve settings/history only if enabled | Confirm GST/TDS MVP fields and reserve scope; professional review required before automated tax rules. Exports state they are user-entered summaries; no universal rates; reserve never changes commission outstanding. |
| Dashboards (§§23–24) | Agent and brokerage views, period/filter controls, click-through and empty states | Compute permission-scoped, reproducible metrics and drill-down source sets | Tenant-scoped indexes over source records and dates/statuses | Confirm metric definitions and thresholds. Amount meaning/period is explicit; values reconcile to sources; brokerage views never cross workspace boundaries. |
| Search, filters and pagination (§29) | Compose/clear filters, URL state where practical, distinct loading/empty/error states | Enforce query scopes, maximum page sizes and stable sorting; avoid unbounded scans | Tenant-first compound indexes for common filters/sorts | Search results never reveal another workspace's records; pagination is stable; filters can be combined and cleared. |
| Reports and CSV exports (§28) | Report filters, generation states, safe download and tax disclaimer | Apply the same permissions as source UI; paginate or generate large exports asynchronously; private expiring download | Report/export metadata if required by chosen delivery; audit export actions | CSV is minimum; rows/totals match filters and permissions; timestamp, filters, currency and labels included; failures are visible/recoverable. |
| Platform admin and audit (§§25–27, 48) | Separate platform-admin interface; confirmations, reason capture, search and status feedback | Enforce platform-only permissions; minimize sensitive support access; audit admin and audit-data access | AuditEvent append-only from app operations; actor, workspace, target, request ID, reason and safe before/after summary | Confirm support policy and retention/export rights. Actions include actor/target/reason/time; suspension blocks access but does not delete records; sensitive fields are redacted. |
| Notifications (§30) | In-app indicators/preferences only if approved; safe notification content | Permission-check targets, make delivery idempotent and prevent failures blocking workflows | Notification and delivery status only if included | Open MVP decision: notifications vs status indicators; channels not assumed. No message reveals a record to an unauthorized user. |
| API standards (§§36–40) | Typed client, field-level error display, retries and session handling per approved auth | Versioned REST `/api/v1`; consistent `{ data, meta, error }`; validation, authorization, correlation IDs, idempotency and concurrency controls | Tenant-scoped repositories/data access; indexes and validation | OpenAPI request/response/error contracts kept in sync. Never trust client `workspaceId`; no stack traces/database errors returned. |
| Cross-cutting security and operations (§§42–54) | Responsive/accessibility states; no privileged secrets in browser; secure session UX | Security headers, CSRF where cookie sessions are chosen, rate limiting, structured redacted logs, graceful failure and auditable production access | Schema validation, tenant indexes, backups/restore, transaction or compensating flows | Threat-model auth, tenancy, uploads and admin access; test security, backup/restore and release gates before pilot/production. Provider and SLO choices remain open. |

## 4. Data model and relationships

### PRD entity inventory — §33

`User`, `Workspace`, `Membership`, `Invitation`, `Deal`, `ContactReference`, `CommissionArrangement`, `CommissionSplit`, `PaymentEvent`, `Expense`, `Document`, `Notification`, `AuditEvent`, and `WorkspaceSetting`.

### Relationships and important fields — §§34–37

- **User ↔ Workspace:** many-to-many through Membership; membership carries workspace, user, role, status, optional team, inviter and joined time.
- **Workspace:** tenant boundary for workspace-owned records and settings.
- **Deal:** workspace, deal code/title, property reference/address, transaction type, stage, assigned agent, optional team/contact references, expected/actual dates, source, notes and archive/actor timestamps.
- **CommissionArrangement:** workspace and Deal references, payer, gross expected amount, currency, calculation basis, expected payment date, status, version and terms document.
- **CommissionSplit:** arrangement reference, beneficiary type/ID or external label, method, value, calculation base, calculated amount and confirmation status.
- **PaymentEvent:** workspace and arrangement references, amount/currency/date, payer/reference, optional document, event type and optional correction-of payment reference.
- **Expense:** workspace, category, amount/currency/date, payer, optional vendor/deal/receipt, review status and reviewer data.
- **Document:** workspace and polymorphic parent reference, type/category, original filename, storage provider/key, MIME type, size, checksum, uploader, version and status.
- **AuditEvent:** separate append-only record with actor, workspace where relevant, action, entity, timestamp, request/correlation ID, reason and safe before/after summary.
- **Notification:** user/workspace-linked only if notifications are approved for MVP.
- **WorkspaceSetting:** configurable workspace preferences; must not encode universal statutory tax rules.

Tenant-owned records include `workspaceId`; user-owned records should include `createdBy`/`updatedBy`. Financial records carry currency, status, timestamps and source references. Validate that all referenced records belong to the same workspace. Use soft archive for business records and preserve financial/audit history.

The PRD requires consistent identifiers, tenant-first compound indexes, unique normalized user email, workspace-scoped deal code and hashed invitation token. It forbids binary floating-point money. The choice between Decimal128 and integer minor units, serialization/rounding, and required index/migration mechanics is an engineering decision to document.

## 5. API requirements

The PRD requires versioned REST APIs under `/api/v1`, consistent JSON envelopes, standard status codes, authenticated/authorized/validated requests, correlation IDs, server-side pagination and workspace scoping, and OpenAPI documentation.

Representative endpoint groups:

- **Auth/workspace (§37):** `/api/v1/auth/{register,login,logout,forgot-password,reset-password}`, `/api/v1/me`, `/api/v1/workspaces`, workspace detail/update, workspace invitations, invitation acceptance.
- **Deals/commissions (§38):** `/api/v1/deals`, deal detail/update/stage transitions, deal commissions, `/api/v1/commissions`, splits and confirmation.
- **Payments/expenses (§39):** commission payment events and corrections; expense create/list/detail/update/submit/review where review is enabled.
- **Documents/reports/admin (§40):** upload intents, upload completion, authorized download, commission/expense/tax reports, platform organization/user search, suspension and session revocation.

Critical financial creates need idempotency or duplicate protection. Commission updates return versions and detect stale writes. Payment corrections are linked, not destructive. API errors use stable codes and safe messages; internal stack traces/database details are not returned.

## 6. Frontend requirements

### Navigation and pages — §§9, 41

- Main authenticated navigation: Overview, Deals, Commissions, Expenses, Documents, Reports, Settings.
- Brokerage administrators additionally see Team, Brokerage Settings, and review queues only where enabled.
- Platform Admin uses a separate interface/route.
- Feature pages include auth/onboarding, workspace/member management, deal list/detail/forms, commission/splits, payment events, expenses/review, documents, tax records, dashboards, reports, and platform administration.
- The active workspace must always be visible; switching workspaces is explicit.

### Shared components and behavior

Navigation, workspace switcher, data table, filter bar, amount display, status badge, form controls, confirmation dialog, file uploader, empty state, and error boundary. Major lists support search, filters, sorting, stable pagination, and separate loading/empty/error states. Detail pages show identity, status, key amounts, related records, history and permitted actions.

Use a typed API client. Never put long-lived sensitive tokens in localStorage. Sensitive workspace data must not be embedded in publicly cacheable pages. Support responsive desktop/tablet/mobile web, keyboard navigation, semantic labels, accessible contrast, and status communication that does not rely on color alone. Native mobile apps are out of MVP scope.

## 7. Major acceptance criteria

- **Auth:** unverified accounts cannot access protected data; reset tokens are expiring and single-use; repeated failed attempts are rate-limited and logged; password storage is adaptive-hash only.
- **Workspace/invitations:** tenant isolation is enforced; expired/revoked invitations fail; workspace owner transfer requires confirmation and audit.
- **RBAC:** default deny; backend authorization on every route; negative tests cover horizontal and cross-workspace attempts; users cannot elevate permissions.
- **Deals:** authorized create/edit/search/filter/archive; stage transition history includes prior/new stage, actor and time; Lost remains historical but is excluded from active pipeline; Closed never implies fully collected.
- **Commission:** fixed and percentage methods use explicit bases; split mismatch is surfaced before confirmation; calculations are decimal-safe; amendment preserves prior terms/version and reason.
- **Payments:** partial payment updates outstanding amount; payment date/amount required; correction/reversal links to original and preserves reason; retries do not duplicate events.
- **Expenses:** save with or without receipt; deal link optional; filter by date/category/status/payer; review transitions are server-validated if enabled.
- **Documents:** file content is private; downloads check parent-record permission; unsupported files rejected; upload/replace/delete are audited; failed upload cannot create a complete visible document.
- **Tax:** user-entered values are not represented as verified tax calculations; no universal GST/TDS rates or filing; tax exports include a disclaimer; reserve estimate is explicitly informational and does not change outstanding commission.
- **Dashboards:** metrics define period and amount meaning, reconcile to records, obey scope, and drill down to exactly the source records; brokerage admin sees only its workspace.
- **Search/reports:** server-side permission scoping; bounded pagination; export rows/totals match filters; exports are private/expiring and include timestamp, filters, currency and labels.
- **Admin/audit:** platform and brokerage administration are distinct; high-impact actions capture reason; suspension blocks access without deleting records; audit is append-only, redacted and searchable by authorized users; audit access is itself logged.
- **Reliability/QA:** handle duplicate submits, stale edits, invalid amounts, partial uploads, expired sessions and failed exports; automated tests cover calculations, tenant scoping, permissions, audit and end-to-end flows using synthetic data.
- **Pilot/production:** no unresolved critical security, cross-tenant, financial-calculation or destructive-data-loss defect; CI/CD, rollback, backup and restore checks and QA evidence are required before release.

## 8. Roadmap and dependency sequence

### Phase 0 — Product confirmation

Validate personas, workspace model, roles, commission workflow, payment tracking and MVP priorities with real Indian agents and brokerage operators. Resolve open decisions before implementing affected modules. Do not mark this phase complete merely because the PRD was read.

### Phase 1 — Foundation

Project setup, authentication, workspace onboarding, membership, role permissions, audit foundation, design system and development/staging/production environments. Tenant isolation and server-side authorization precede all protected data features. Auth and workspace choices precede final permission implementation; audit foundation is needed before financial mutations.

### Phase 2 — Core workflow

Deals → commission arrangements and splits → payment events/reconciliation. Add expense records and secure document handling with the approved storage/retention policy. Tax-record organization is specified in the PRD but is not assigned to a specific roadmap phase; place it only after product confirmation of field scope.

### Phase 3 — Visibility

Build dashboards after source data and metric definitions are stable. Add filters/search/pagination, reports/CSV exports, platform admin and audit search after corresponding permissions/audit data exist. Notifications are not scheduled unless the product owner confirms MVP inclusion.

### Phase 4 — Pilot readiness

Security review, QA, synthetic test data, onboarding guide, support process, backup/restore test and pilot feedback. Feedback becomes approved change requests rather than undocumented scope.

**Cross-phase gates:** provider selection for hosting, database, file storage, email and monitoring; legal/privacy review; data integrity; permission tests; financial calculation tests. Commission advance and third-party integrations are not MVP dependencies.

## 9. Explicit open product-owner decisions

All decisions below remain **OPEN**. Suggested roles, examples, and conditional PRD language are not approvals.

| Open decision | Affected modules | Why implementation must wait |
|---|---|---|
| Brokerage-only vs solo-agent launch; whether independent workspaces launch together | Workspace, onboarding, membership, RBAC | Affects workspace creation and enrollment while tenant isolation must support approved scope. |
| Whether open self-registration is enabled | Auth, workspace onboarding | Determines account/workspace entry flows and abuse controls. |
| Supported login methods, email provider, OTP/SMS, MFA enforcement and session lifetime | Auth, frontend session, security/operations | Required to implement the correct secure session and recovery behavior. |
| Exact default roles and permission matrix | Membership, RBAC, every protected API/UI | Role names are suggested, but the effective matrix and scope are not fully specified. |
| Whether client name is mandatory and required/optional deal fields | Deals, forms, validation, search | Changes schema and validation; early-stage deals must not be blocked by assumptions. |
| Referral fees, brokerage retention, taxes withheld and other deductions in MVP; rounding/tolerance policy | Commissions, splits, payment reconciliation, reports | Changes distributable amounts and confirmation behavior. |
| Deal-level receipts only or downstream payouts as well | Payments, commission model, dashboards/reports | A receipt is not a split payout; the data model must not conflate them. |
| Expense approval workflow and solo-workspace self-approval; reimbursement workflow | Expenses, permissions, review UI | Approval is conditional; reimbursement is not required unless confirmed. |
| GST/TDS fields in MVP | Tax records, expenses, reports | Tax details must be user-entered and may not imply statutory determinations. |
| Whether tax-reserve planning is enabled | Tax records, dashboard/settings | It is optional and must remain a user-defined planning estimate. |
| File size/type limits, retention/deletion, and storage/malware-scanning providers | Documents, security, operations/legal | Secure upload and retention rules depend on approved policy and services. |
| Whether notifications are required in MVP; channels and provider | Notifications, settings, operations | PRD allows in-app notifications but explicitly leaves MVP inclusion open; SMS/WhatsApp/push are not assumed. |
| Dashboard metric definitions and exception thresholds | Dashboards, reports, analytics | Totals and drill-downs must reconcile to a confirmed definition. |
| Whether billing/subscription management is in scope | Platform admin, organization management | PRD explicitly says it is not assumed. |
| Platform support access rules and audit retention/export rights | Platform admin, audit, privacy/legal | Sensitive content access and audit lifecycle require explicit policy. |
| CSV import priority and additional languages | Import, frontend/localization | CSV import is separately prioritized; additional languages require prioritization. |
| Target pilot segment and initial product/operational metric targets | Pilot, analytics | Targets follow user validation and pilot baseline; they must not be fabricated. |

### Other open implementation and production decisions

These are not treated as product-owner decisions unless the owner must approve
the resulting policy:

- Availability/SLO, RTO, RPO and expected user/workspace volumes require
  engineering proposals (§§49–50).
- Hosting, MongoDB hosting, object storage, email, monitoring,
  domain/deployment provider, and money representation/serialization require
  documented engineering choices; the PRD does not select vendors or a money
  representation.
- Applicable privacy, tax, document-retention and legal requirements need
  qualified review before production. This analysis is not legal advice.

## 10. Existing implementation against the PRD

The latest audited project state has separate `frontend/` and `backend/` packages. The backend has Express, dotenv, CORS, JSON parsing, Mongoose configuration, a MongoDB Atlas connection and `GET /api/health`. The frontend is the default Next.js starter. The health endpoint returned 200 and local CORS returned the configured frontend origin during the prior audit.

**No PRD business capability is implemented end-to-end:** no auth, workspace/membership, RBAC, agent management, deals, commissions, splits, payments, expenses, document workflow, tax records, dashboards, reports, audit events or platform-admin UI/API. No Mongoose business models exist. The current health route is not the PRD's versioned `/api/v1` business API.

The Git repository was initialized but had no commits/tracked files in the prior audit. That is a repository baseline issue, not MVP feature completion. The local `.env` must remain ignored and must never be committed.

### Progress calculation

The PRD does not define delivery weights. Therefore:

1. **Capability coverage:** 0 of the 16 capabilities explicitly enumerated in §8 are complete end-to-end: **0/16 = 0%**. The project scaffold and health endpoint do not count as those product capabilities.
2. **Planning milestone estimate:** the 20 equal-weight work packages below are a transparent planning proxy. One package is complete: project scaffolding and local stack. **1/20 = 5%**. This is not a PRD-specified KPI and does not represent 5% of estimated effort.

## 11. Twenty-milestone tracker and 45% target

Each milestone is worth 5% in this planning proxy. Count it complete only when the listed decision/deliverable has evidence; do not award partial credit.

| # | Milestone | Phase | Status |
|---:|---|---|---|
| 1 | Validate personas, workflows and MVP priorities with target users | 0 | ☐ Open |
| 2 | Confirm workspace launch and onboarding decisions | 0 | ☐ Open |
| 3 | Confirm roles, permissions and authentication decisions | 0 | ☐ Open |
| 4 | Confirm financial workflows and optional MVP scope | 0 | ☐ Open |
| 5 | Project scaffolding and local stack | 1 | ☑ Complete for this proxy only |
| 6 | Authentication and secure session flows | 1 | ☐ Not implemented |
| 7 | Workspace onboarding, membership and RBAC | 1 | ☐ Not implemented |
| 8 | Audit foundation | 1 | ☐ Not implemented |
| 9 | Design system and deployment environments | 1 | ☐ Not implemented |
| 10 | Deal management | 2 | ☐ Not implemented |
| 11 | Commission arrangements and splits | 2 | ☐ Not implemented |
| 12 | Payment events and reconciliation | 2 | ☐ Not implemented |
| 13 | Expense records and approved review workflow | 2 | ☐ Not implemented |
| 14 | Secure documents and user-entered tax records | 2* | ☐ Not implemented |
| 15 | Agent and brokerage dashboards | 3 | ☐ Not implemented |
| 16 | Search, filters, sorting and pagination | 3 | ☐ Not implemented |
| 17 | Reports, CSV exports and tax-record exports | 3 | ☐ Not implemented |
| 18 | Platform admin and audit search | 3 | ☐ Not implemented |
| 19 | Security review, QA and test-data readiness | 4 | ☐ Not implemented |
| 20 | Pilot guide, support, backup/restore and feedback process | 4 | ☐ Not implemented |

`*` The PRD specifies tax-record organization, but does not explicitly assign it to Phase 2.

### Checklist to reach at least 45%

Complete 9 of 20 milestones. #5 is already complete for this proxy; the following eight remain:

- [ ] **#1:** Record validation of personas, workflows and MVP priorities with target users.
- [ ] **#2:** Record the approved workspace launch model and onboarding rules.
- [ ] **#3:** Record approved auth/session choices and the role/permission matrix.
- [ ] **#4:** Resolve or formally defer the financial workflow and optional-scope decisions that block implementation.
- [ ] **#6:** Implement and test authentication, verification, reset, expiry and rate limiting according to approved decisions.
- [ ] **#7:** Implement workspace onboarding/membership and server-side authorization; pass cross-user/cross-workspace denial tests.
- [ ] **#8:** Generate server-side audit events for critical actions with actor/reason/history and sensitive-data redaction.
- [ ] **#9:** Establish the documented design system and development/staging/production environments without committing secrets.

With #5, this yields **9/20 = 45%**. It does not include Phase 2 core workflows and must not be described as a usable MVP.

## 12. Work that can safely start without further business decisions

- Keep the PRD as the source of truth; maintain traceability by section until requirement IDs are assigned.
- Validate the current foundation and establish test/build evidence for existing behavior.
- Prepare an owner/date/rationale/impacted-requirements decision log.
- Begin technical design for tenant isolation, server-side authorization, audit redaction, decimal-safe money, and versioned API contracts, while leaving unresolved policy values configurable or explicitly blocked.
- Complete Phase 0 stakeholder validation and decisions.

Do not implement tenant policy details, role matrices, authentication choices, financial deductions/payouts, approval rules, tax fields/reserves, retention, notifications, or launch metric values without the recorded decisions. Do not add lending, money movement, or unapproved integrations.

## Source index

Sections cited in this analysis: product/scope §§1–10; navigation/auth/workspaces/RBAC §§9–12; deals/commissions/payments/expenses/documents/tax §§13–22; dashboards/admin/reports/search/notifications/integrations §§23–33; data/API/frontend/backend/MongoDB/security/operations/UX §§33–54; roadmap/open decisions/glossary/handoff §§53–58.
