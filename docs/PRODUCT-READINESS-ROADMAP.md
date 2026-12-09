# Ricoz Product Readiness Review and Delivery Roadmap

**Review date:** 9 December 2026  
**Repository reviewed:** `nandana1311/Ricoz_NeoBank`  
**Product source:** Ricoz PRD v2.0 (22 November 2026), `docs/PRD-analysis.md`, `docs/phase-0-product-confirmation.md`, `docs/authentication-decisions.md`, current OpenAPI contract, and current frontend/backend source.  
**Status:** Engineering review snapshot. This is not a certification, production security audit, or claim that the product is launch-ready.

## 1. Product assessment

Ricoz is an India-first financial workflow workspace for real-estate agents and brokerages. It should be treated as a multi-tenant business product, not a portfolio landing page. The product must help users maintain trustworthy operational records across deals, commission terms/splits, payment events, expenses, receipts/documents, tax-related records, and reporting—without moving money, lending, or filing taxes.

The current repository contains a meaningful technical foundation and an initial deals workflow. It is not yet a complete MVP and should not be presented as production-ready.

### Evidence-backed current state

| Area | Current evidence | Readiness |
|---|---|---|
| Frontend/backend foundation | Next.js 16 / React 19 frontend; Express 5 / Mongoose backend; API envelope, request IDs and health endpoint | Foundation present |
| Authentication | Login/logout/current-user, server-managed sessions, CSRF/origin checks, rate limiting; token-consumption endpoints for verification/reset | Partial; no complete account lifecycle |
| Registration/onboarding | Landing page explicitly says registration unavailable; no registration endpoint; workspace setup exists after authentication | Blocked |
| Workspaces | Workspace create/list/details and active membership/tenant resolution | Partial; no invitation/member lifecycle |
| Authorization | Central role permission defaults; narrow Agent deal mutation guard | Incomplete; role/scope decisions remain open and deal read scope is not settled |
| Deals | Workspace-scoped create/list/detail/edit/status UI and API | Initial workflow present; requires broader acceptance/security testing |
| Commissions | Versioned arrangements, validated splits and audit foundation; backend routes and API contract exist | Backend foundation; no complete commission workflow UI |
| Payment events | Backend model/service/routes support recording and listing receipts against confirmed commissions, workspace scoping, idempotency and transaction-wrapped writes; OpenAPI contract has now been added on this feature branch; no payment UI | Backend-only partial workflow; frontend remains missing |
| Expenses/receipts | No complete expense workflow or secure receipt/document lifecycle verified | Not implemented |
| Documents | Secure upload/access lifecycle not implemented | Not implemented |
| Tax records | PRD scope exists; no complete workflow | Not implemented |
| Dashboards/reports/CSV | No complete business reporting workflow | Not implemented |
| Platform administration | Separate admin area/API not implemented | Not implemented |
| Operations/release | Provider choices, backups/restore, monitoring, support process, production verification remain open | Not ready |

### Payment-event clarification

The payment capability is further along than the earlier progress snapshot suggests. The current branch contains:
- `PaymentEvent` model with immutable records, INR Decimal128 amounts, workspace/commission references, and a unique idempotency index;
- a service that records receipts only against confirmed commission arrangements, checks outstanding amounts, supports idempotency and writes audit events inside a transaction;
- workspace-scoped POST and GET payment routes with session, CSRF on mutation, membership/tenant context, and payment permissions.

This is recordkeeping, not payment initiation, money custody, or payout processing. The route currently exposes payment recording and listing; the service's outstanding calculation is not exposed by the route. The OpenAPI contract has now been updated on this feature branch to describe the mounted payment routes, including request/response shapes and permission requirements. The frontend has no payment workflow. Correction-event handling and a complete reconciliation UI are not established by this review.

## 2. Non-negotiable product quality requirements

1. **Tenant isolation:** Every workspace-owned read and write must derive tenant membership from the authenticated server-side session. Never trust a client-supplied workspace ID or user ID without membership validation. Add negative cross-tenant tests for every resource family.
2. **Authorization:** Enforce action permission and record scope in backend services/routes. Hiding a button is not authorization. Platform administration must remain separate from workspace roles. Use default-deny behavior.
3. **Financial integrity:** Use exact decimal/paise-safe representations and explicit calculation bases. Preserve immutable/auditable financial events and amendments. Do not invent commission rates, tax rules, deduction policy, or payout behavior.
4. **Lifecycle correctness:** Define allowed state transitions, idempotency, concurrency behavior, and audit events for deals, commissions, payment events, expenses, invitations, and documents.
5. **Privacy/security:** Never expose password hashes, session/token secrets, or sensitive financial records to unauthorized members. Use private object storage and authorization-checked download paths for documents. Redact secrets from logs.
6. **Usable workflows:** Every core workflow needs loading, empty, validation, success, failure, retry, permission-denied, and mobile-responsive states. Forms need accessible labels, keyboard support, clear validation, and safe confirmation for destructive/irreversible actions.
7. **Operational readiness:** Production configuration must be explicit; secrets must be server-side; health/readiness checks, structured logs, monitoring, backups, restore drills, retention rules, and incident/support ownership must be defined.

## 3. Delivery order

### P0 — Resolve decisions and close security blockers

- Confirm launch audience: independent agents, brokerages, or both.
- Confirm self-registration vs invite-only, and workspace creation rules.
- Confirm invitation authority, expiry, revocation, acceptance and email-verification behavior.
- Approve exact role/permission matrix and record visibility scope (own/team/workspace), including unassigned deals and financial records.
- Confirm account lifecycle states, email delivery provider, password recovery and verification delivery.
- Verify MongoDB transaction/index requirements against the actual production database topology.
- Review cookie/CORS/CSRF configuration for the actual production frontend/backend domains.
- Do not grant access to unverified or suspended accounts.

### P1 — Complete identity and organization onboarding

- Implement registration only after the launch model is approved.
- Implement email verification issuance and delivery; never silently mark accounts verified.
- Implement invitation creation, secure hashed single-use tokens, expiry/revocation and acceptance.
- Implement membership management with server-side role/authority checks and audit events.
- Add onboarding, recovery, expired-link, duplicate-email, invalid-invite and session-expiry UX.
- Update OpenAPI and add integration/security tests for the full lifecycle.

### P2 — Complete core financial workflows

- Agent/member management and approved record scope.
- Deal lifecycle and history, with accepted field requirements and permissions.
- Commission terms/splits and amendment history, with approved rounding/deduction rules and usable frontend workflows.
- Add and verify the payment-event API contract (documented on this branch); add outstanding-balance access only with tests; build payment history/recording UI as recordkeeping only.
- Expense records, receipts and any approved review/reimbursement workflow.
- Tax-related record organization without statutory calculation or filing.

### P3 — Documents, visibility and administration

- Private document storage, file-type/size controls, authorization checks, audit and retention.
- Role-aware dashboards with documented metric definitions and drill-downs.
- Filters, exports and CSV validation/escaping.
- Separate platform-admin area with least-privilege, audited support access.
- Search, audit review and operational exception handling.

### P4 — Pilot and production readiness

- End-to-end browser tests for all critical roles and workflows.
- Cross-tenant and privilege-escalation negative tests.
- Real MongoDB integration tests for transactions, unique indexes, race conditions and revocation/acceptance.
- Accessibility and responsive checks on common mobile/desktop viewports.
- Production secret/configuration review, monitoring/alerts, backups and restore drill.
- Privacy/retention/legal review and a documented pilot support/rollback plan.
- Run a pilot with representative independent agents and brokerage teams; fix observed workflow friction before broad launch.

## 4. Decisions that engineering must not guess

The existing Phase 0 document records open product-owner decisions. In particular, do not assume:
- solo-agent and brokerage launch policy;
- public self-registration or public brokerage creation;
- role permissions or own/team/workspace record scope;
- commission deductions, calculation base, rounding/tolerance or payout semantics;
- expense approval/reimbursement and self-approval;
- GST/TDS scope or tax-reserve behavior;
- document limits, retention/deletion and support access;
- dashboard metrics, notifications, billing or pilot targets.

Use explicit configuration only after the product owner approves the policy. Until then, keep affected routes unavailable or safely restricted.

## 5. Release gates

Do not call the product pilot-ready until all of the following are evidenced:

- [ ] Approved product decisions and updated traceability.
- [ ] Complete account lifecycle and organization onboarding.
- [ ] Approved backend permission matrix and record-scope enforcement.
- [ ] Cross-tenant isolation tests pass for all resource types.
- [ ] Deals, commissions, payment events and expenses work end-to-end.
- [ ] Secure document upload/download and retention behavior verified.
- [ ] Dashboards/exports reconcile to source records.
- [ ] Backend/frontend unit, integration and end-to-end suites pass.
- [ ] Real database transaction/index/concurrency behavior verified.
- [ ] Production auth cookies, CORS, CSRF, secrets and HTTPS verified.
- [ ] Monitoring, backup/restore, support and rollback procedures tested.
- [ ] Pilot users complete key tasks without engineering intervention.

## 6. Verification limits of this review

This review inspected repository documentation, the OpenAPI contract, package manifests, the landing/workspace screen, login screen, user model, email-verification service, authentication router, tenant-context middleware, payment-event model/service/routes, and workspace route mounting. The payment API contract was updated in this branch to match the existing route/service implementation. The updated YAML was not validated by a parser and the code/test suites were not run in this environment. No browser session, MongoDB connection, production configuration inspection, or penetration test was performed. Existing test/build counts in `docs/PROJECT-PROGRESS.md` are historical repository-reported results, not rerun results from this review.

**No completion percentage is assigned.** A percentage would be misleading until PRD requirements are decomposed into current acceptance criteria and verified end-to-end.
