// Mirrors backend/src/config/authorization.js for UX gating only.
// The backend remains the authority; keep both maps in sync.

export const PERMISSIONS = Object.freeze({
  WORKSPACE_VIEW: "workspace.view",
  WORKSPACE_MANAGE_SETTINGS: "workspace.manage_settings",
  WORKSPACE_TRANSFER_OWNERSHIP: "workspace.transfer_ownership",
  MEMBERS_VIEW: "members.view",
  MEMBERS_MANAGE: "members.manage",
  MEMBERS_MANAGE_ROLES: "members.manage_roles",
  AGENTS_VIEW: "agents.view",
  AGENTS_MANAGE: "agents.manage",
  DEALS_VIEW: "deals.view",
  DEALS_CREATE: "deals.create",
  DEALS_UPDATE: "deals.update",
  DEALS_ARCHIVE: "deals.archive",
  COMMISSIONS_VIEW: "commissions.view",
  COMMISSIONS_MANAGE: "commissions.manage",
  COMMISSIONS_APPROVE: "commissions.approve",
  PAYMENTS_VIEW: "payments.view",
  PAYMENTS_MANAGE: "payments.manage",
  PAYMENTS_CORRECT: "payments.correct",
  EXPENSES_VIEW: "expenses.view",
  EXPENSES_CREATE: "expenses.create",
  EXPENSES_MANAGE: "expenses.manage",
  EXPENSES_APPROVE: "expenses.approve",
  DOCUMENTS_VIEW: "documents.view",
  DOCUMENTS_UPLOAD: "documents.upload",
  DOCUMENTS_MANAGE: "documents.manage",
  REPORTS_VIEW: "reports.view",
  REPORTS_EXPORT: "reports.export",
});

const P = PERMISSIONS;
const ALL = Object.freeze(Object.values(P));
const READ_ONLY = Object.freeze([
  P.WORKSPACE_VIEW,
  P.MEMBERS_VIEW,
  P.AGENTS_VIEW,
  P.DEALS_VIEW,
  P.COMMISSIONS_VIEW,
  P.PAYMENTS_VIEW,
  P.EXPENSES_VIEW,
  P.DOCUMENTS_VIEW,
  P.REPORTS_VIEW,
]);

export const ROLE_PERMISSIONS = Object.freeze({
  brokerage_owner: ALL,
  brokerage_admin: Object.freeze(
    ALL.filter((permission) => permission !== P.WORKSPACE_TRANSFER_OWNERSHIP),
  ),
  team_manager: Object.freeze([
    P.WORKSPACE_VIEW,
    P.MEMBERS_VIEW,
    P.AGENTS_VIEW,
    P.AGENTS_MANAGE,
    P.DEALS_VIEW,
    P.DEALS_CREATE,
    P.DEALS_UPDATE,
    P.COMMISSIONS_VIEW,
    P.PAYMENTS_VIEW,
    P.EXPENSES_VIEW,
    P.DOCUMENTS_VIEW,
    P.REPORTS_VIEW,
  ]),
  agent: Object.freeze([
    P.WORKSPACE_VIEW,
    P.DEALS_VIEW,
    P.DEALS_CREATE,
    P.DEALS_UPDATE,
    P.COMMISSIONS_VIEW,
    P.PAYMENTS_VIEW,
    P.EXPENSES_VIEW,
    P.EXPENSES_CREATE,
    P.DOCUMENTS_VIEW,
    P.DOCUMENTS_UPLOAD,
    P.REPORTS_VIEW,
  ]),
  finance_operations: Object.freeze([
    P.WORKSPACE_VIEW,
    P.MEMBERS_VIEW,
    P.DEALS_VIEW,
    P.COMMISSIONS_VIEW,
    P.COMMISSIONS_MANAGE,
    P.PAYMENTS_VIEW,
    P.PAYMENTS_MANAGE,
    P.PAYMENTS_CORRECT,
    P.EXPENSES_VIEW,
    P.EXPENSES_CREATE,
    P.EXPENSES_MANAGE,
    P.EXPENSES_APPROVE,
    P.DOCUMENTS_VIEW,
    P.DOCUMENTS_UPLOAD,
    P.DOCUMENTS_MANAGE,
    P.REPORTS_VIEW,
    P.REPORTS_EXPORT,
  ]),
  read_only_reviewer: READ_ONLY,
});

export const ROLE_LABELS = Object.freeze({
  brokerage_owner: "Brokerage owner",
  brokerage_admin: "Brokerage admin",
  team_manager: "Team manager",
  agent: "Agent",
  finance_operations: "Finance operations",
  read_only_reviewer: "Read-only reviewer",
});

function isKnownRole(role) {
  return (
    typeof role === "string" &&
    Object.prototype.hasOwnProperty.call(ROLE_PERMISSIONS, role)
  );
}

export function hasPermission(role, permission) {
  return isKnownRole(role) && ROLE_PERMISSIONS[role].includes(permission);
}

export function getRolePermissions(role) {
  return isKnownRole(role) ? ROLE_PERMISSIONS[role] : [];
}

export function getRoleLabel(role) {
  if (isKnownRole(role)) {
    return ROLE_LABELS[role];
  }
  return typeof role === "string" && role ? role : "Unknown role";
}
