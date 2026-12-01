# Ricoz Phase 0: Product Confirmation

## Status: PRD available; product decisions remain open

The complete Ricoz Product Requirements Document, version 2.0 dated
22 November 2026, has been supplied and reviewed. It is the product source of
truth. The PRD is a comprehensive working specification and explicitly leaves
some decisions to the product owner; reading the PRD does not resolve them.

The detailed requirement mapping, modules, API/data/frontend requirements,
acceptance criteria, roadmap, baseline, and 45% tracker are in
[PRD-analysis.md](./PRD-analysis.md).

## Confirmed product direction

- India-first, responsive web app using Next.js, Node.js/Express.js, and MongoDB.
- Multi-tenant workspaces with cross-workspace access prohibited unless a
  sharing workflow is separately approved.
- MVP records deals, commissions/splits, payment events, expenses and
  supporting records, with dashboards, exports, auditability, and separate
  platform administration.
- No direct lending, money movement, statutory tax calculation, tax filing,
  property listings, or unapproved integrations in MVP.

These are PRD statements, not evidence that the features have been implemented.

## Roadmap mapping status

| Phase | PRD scope | Status |
|---|---|---|
| Phase 0: Product confirmation | Validate personas, workspace model, roles, commission/payment workflows and MVP priorities with target users; resolve affected open decisions. | **Open** — no stakeholder decisions are marked complete in this document. |
| Phase 1: Foundation | Project setup, authentication, workspace onboarding, membership, role permissions, audit foundation, design system, deployment environments. | Project setup exists; remaining deliverables are not implemented. |
| Phase 2: Core workflow | Deals, commission arrangements/splits, payment events, expenses, secure document uploads. | Not implemented. |
| Phase 3: Visibility | Agent/brokerage dashboards, filters, reports, CSV exports, platform admin, audit search. | Not implemented. |
| Phase 4: Pilot readiness | Security review, QA, test data, onboarding guide, support process, backup/restore, pilot feedback. | Not implemented. |

Tax-record organization is in the PRD, but the roadmap does not assign it to a
specific phase. Whether GST/TDS fields and tax-reserve planning are included
remains open.

## Product-owner decisions — all remain OPEN

| Decision to confirm | Affected modules and reason |
|---|---|
| Brokerage-only vs solo-agent launch; whether independent workspaces launch together | Workspace, onboarding, membership and tenant/data boundaries. |
| Whether self-registration is enabled | Auth and workspace creation/invitation flows. |
| Login methods, email provider, OTP/SMS, MFA enforcement and session lifetime | Authentication, session security and frontend access behavior. |
| Exact default roles and permission matrix | Membership, RBAC, every protected API and frontend action. |
| Whether client name is mandatory and other required/optional deal fields | Deal schema, forms, validation and search. |
| Commission deductions in MVP (referral fees, brokerage retention, taxes withheld, other deductions) and rounding/tolerance policy | Commission terms, splits, calculations and reconciliation. |
| Deal-level receipts only vs downstream payout tracking | Payment model, commission data, dashboards and reports. |
| Expense approval/reimbursement workflow and solo-workspace self-approval | Expense states, reviewer permissions and UI. |
| Whether GST/TDS fields are in MVP | Tax records and reports; no statutory rules may be inferred. |
| Whether tax-reserve planning is enabled | Tax settings and dashboard; it must remain a user-defined planning estimate. |
| File limits/types and retention/deletion policy | Secure documents, storage, legal review and upload validation. |
| Whether notifications are in MVP and which channels/providers to use | Notifications, preferences and delivery operations. |
| Dashboard metric definitions and exception thresholds | Dashboard totals, filters, drill-downs and reports. |
| Whether billing/subscription management is in scope | Platform admin and organization management. |
| Platform support-access rules and audit retention/export rights | Platform admin, audit access and privacy/legal controls. |
| CSV import priority and additional languages | Import and localization scope. |
| Target pilot segment and initial success/operational targets | Pilot plan, analytics and release criteria. |

Engineering/vendor decisions also remain to be documented: hosting, MongoDB
hosting, object storage, email, monitoring, domain/deployment provider, money
representation/serialization, and operational service targets. Legal/privacy,
tax and document-retention rules require qualified review before production.
See the full analysis for section references and implementation impact.

## Security-critical gates

- Tenant isolation and membership-derived server-side authorization.
- Authentication, secure sessions/password handling, rate limiting and
  account-recovery controls.
- Default-deny role and record-scope enforcement; negative cross-tenant tests.
- Append-only server-side audit events with sensitive fields redacted.
- Private document access checked against parent-record permissions.
- Decimal-safe calculations, immutable payment corrections and auditable
  financial changes.

The PRD confirms these security requirements, but the role matrix and some
implementation policies remain open. Do not treat frontend hiding as access
control.

## Progress measure

- Explicit PRD §8 capabilities implemented end-to-end: **0/16 (0%)**.
- Equal-weight 20-milestone planning proxy: **1/20 (5%)**; only project
scaffolding/local stack is counted complete.
- The **45% target** is 9/20 milestones. In addition to the existing project
  setup milestone, it requires four Phase 0 decision/validation milestones and
  the four remaining Phase 1 milestones listed in
  [PRD-analysis.md](./PRD-analysis.md).

The PRD does not define percentage weights; this is a planning proxy, not a
PRD-mandated KPI. Reaching it does not mean the core workflow or MVP is usable.
No stakeholder decision is marked complete without recorded evidence.

## Safe work before decisions

PRD traceability, decision logging, and validation of existing foundation
behavior can proceed without product assumptions. Business models, protected
feature APIs, role-specific behavior, financial rules, document retention, and
product UI must wait for the relevant confirmations.

The prior implementation-state note is replaced by the current PRD status; no
application code or configuration is changed by this planning document.
