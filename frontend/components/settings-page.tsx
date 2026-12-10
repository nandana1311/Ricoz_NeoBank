"use client";

import { useAuth } from "@/components/auth-provider";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { WorkspaceGate } from "@/components/workspace-gate";
import { PERMISSIONS, getRoleLabel, hasPermission, type Permission } from "@/lib/permissions.mjs";

const ACCESS_GROUPS: ReadonlyArray<Readonly<{ label: string; permissions: Permission[] }>> = [
  { label: "Deals", permissions: [PERMISSIONS.DEALS_VIEW, PERMISSIONS.DEALS_CREATE, PERMISSIONS.DEALS_UPDATE, PERMISSIONS.DEALS_ARCHIVE] },
  {
    label: "Commissions",
    permissions: [PERMISSIONS.COMMISSIONS_VIEW, PERMISSIONS.COMMISSIONS_MANAGE, PERMISSIONS.COMMISSIONS_APPROVE],
  },
  { label: "Payments", permissions: [PERMISSIONS.PAYMENTS_VIEW, PERMISSIONS.PAYMENTS_MANAGE, PERMISSIONS.PAYMENTS_CORRECT] },
  {
    label: "Expenses",
    permissions: [PERMISSIONS.EXPENSES_VIEW, PERMISSIONS.EXPENSES_CREATE, PERMISSIONS.EXPENSES_MANAGE, PERMISSIONS.EXPENSES_APPROVE],
  },
  { label: "Documents", permissions: [PERMISSIONS.DOCUMENTS_VIEW, PERMISSIONS.DOCUMENTS_UPLOAD, PERMISSIONS.DOCUMENTS_MANAGE] },
  { label: "Reports", permissions: [PERMISSIONS.REPORTS_VIEW, PERMISSIONS.REPORTS_EXPORT] },
  {
    label: "Workspace",
    permissions: [PERMISSIONS.WORKSPACE_MANAGE_SETTINGS, PERMISSIONS.MEMBERS_VIEW, PERMISSIONS.MEMBERS_MANAGE],
  },
];

function actionLabel(permission: Permission): string {
  const action = permission.split(".")[1] ?? permission;
  const text = action.replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function SettingsPage() {
  const { user } = useAuth();

  return (
    <WorkspaceGate area="Settings" permission={PERMISSIONS.WORKSPACE_VIEW}>
      {({ workspace, role }) => (
        <section className="module-page">
          <PageHeader
            eyebrow={workspace.name}
            title="Settings"
            description="Your account and access in this workspace. Editing workspace details and members needs backend support that is not available yet."
          />

          <div className="settings-grid">
            <section className="surface-card" aria-labelledby="settings-workspace">
              <h2 id="settings-workspace">Workspace</h2>
              <dl className="detail-list">
                <div>
                  <dt>Name</dt>
                  <dd>{workspace.name}</dd>
                </div>
                <div>
                  <dt>Status</dt>
                  <dd>
                    <StatusBadge status={workspace.status} tone="positive" />
                  </dd>
                </div>
                <div>
                  <dt>Your role</dt>
                  <dd>{getRoleLabel(role)}</dd>
                </div>
              </dl>
            </section>

            <section className="surface-card" aria-labelledby="settings-account">
              <h2 id="settings-account">Account</h2>
              <dl className="detail-list">
                <div>
                  <dt>Email</dt>
                  <dd>{user?.email}</dd>
                </div>
              </dl>
            </section>
          </div>

          <section className="surface-card" aria-labelledby="settings-access">
            <h2 id="settings-access">What your role can do</h2>
            <ul className="access-list">
              {ACCESS_GROUPS.map((group) => (
                <li key={group.label}>
                  <span className="access-group">{group.label}</span>
                  <span className="access-actions">
                    {group.permissions.map((permission) => {
                      const allowed = hasPermission(role, permission);
                      return (
                        <StatusBadge
                          key={permission}
                          status={permission}
                          tone={allowed ? "positive" : "muted"}
                          label={`${actionLabel(permission)}${allowed ? "" : " (no)"}`}
                        />
                      );
                    })}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </section>
      )}
    </WorkspaceGate>
  );
}
