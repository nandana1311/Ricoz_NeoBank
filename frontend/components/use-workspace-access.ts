"use client";

import { useCallback, useMemo } from "react";
import { useWorkspace } from "@/components/workspace-provider";
import { hasPermission, type Permission } from "@/lib/permissions.mjs";

export function useWorkspaceAccess() {
  const { workspaces, selectedWorkspaceId } = useWorkspace();

  const role = useMemo(
    () =>
      workspaces.find((entry) => entry.workspace.id === selectedWorkspaceId)
        ?.membership.role ?? null,
    [workspaces, selectedWorkspaceId],
  );

  const can = useCallback(
    (permission: Permission) => hasPermission(role, permission),
    [role],
  );

  return { role, can };
}
