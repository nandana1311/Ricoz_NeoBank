export const PERMISSIONS: Readonly<{
  WORKSPACE_VIEW: "workspace.view";
  WORKSPACE_MANAGE_SETTINGS: "workspace.manage_settings";
  WORKSPACE_TRANSFER_OWNERSHIP: "workspace.transfer_ownership";
  MEMBERS_VIEW: "members.view";
  MEMBERS_MANAGE: "members.manage";
  MEMBERS_MANAGE_ROLES: "members.manage_roles";
  AGENTS_VIEW: "agents.view";
  AGENTS_MANAGE: "agents.manage";
  DEALS_VIEW: "deals.view";
  DEALS_CREATE: "deals.create";
  DEALS_UPDATE: "deals.update";
  DEALS_ARCHIVE: "deals.archive";
  COMMISSIONS_VIEW: "commissions.view";
  COMMISSIONS_MANAGE: "commissions.manage";
  COMMISSIONS_APPROVE: "commissions.approve";
  PAYMENTS_VIEW: "payments.view";
  PAYMENTS_MANAGE: "payments.manage";
  PAYMENTS_CORRECT: "payments.correct";
  EXPENSES_VIEW: "expenses.view";
  EXPENSES_CREATE: "expenses.create";
  EXPENSES_MANAGE: "expenses.manage";
  EXPENSES_APPROVE: "expenses.approve";
  DOCUMENTS_VIEW: "documents.view";
  DOCUMENTS_UPLOAD: "documents.upload";
  DOCUMENTS_MANAGE: "documents.manage";
  REPORTS_VIEW: "reports.view";
  REPORTS_EXPORT: "reports.export";
}>;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export type WorkspaceRole =
  | "brokerage_owner"
  | "brokerage_admin"
  | "team_manager"
  | "agent"
  | "finance_operations"
  | "read_only_reviewer";

export const ROLE_PERMISSIONS: Readonly<
  Record<WorkspaceRole, readonly Permission[]>
>;
export const ROLE_LABELS: Readonly<Record<WorkspaceRole, string>>;

export function hasPermission(
  role: string | null | undefined,
  permission: Permission,
): boolean;
export function getRolePermissions(
  role: string | null | undefined,
): readonly Permission[];
export function getRoleLabel(role: string | null | undefined): string;
