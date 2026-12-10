"use client";

import { useId } from "react";
import { useWorkspace } from "@/components/workspace-provider";
import { useWorkspaceAccess } from "@/components/use-workspace-access";
import { getRoleLabel } from "@/lib/permissions.mjs";

export function WorkspaceSwitcher() {
  const selectId = useId();
  const {
    workspaces,
    selectedWorkspace,
    selectedWorkspaceId,
    pendingWorkspaceId,
    selectionError,
    selectWorkspace,
  } = useWorkspace();
  const { role } = useWorkspaceAccess();
  const isSwitching = pendingWorkspaceId !== null;

  return (
    <div className="workspace-switcher">
      <p className="switcher-label">Workspace</p>
      {workspaces.length > 1 ? (
        <>
          <label className="visually-hidden" htmlFor={selectId}>
            Active workspace
          </label>
          <select
            id={selectId}
            className="switcher-select"
            value={pendingWorkspaceId ?? selectedWorkspaceId ?? ""}
            disabled={isSwitching}
            onChange={(event) => void selectWorkspace(event.target.value)}
          >
            {workspaces.map((entry) => (
              <option key={entry.workspace.id} value={entry.workspace.id}>
                {entry.workspace.name}
              </option>
            ))}
          </select>
        </>
      ) : (
        <p className="switcher-name">{selectedWorkspace?.name}</p>
      )}
      <p className="switcher-role">
        {isSwitching ? "Switching…" : getRoleLabel(role)}
      </p>
      {selectionError && (
        <p className="switcher-error" role="alert">
          {selectionError}
        </p>
      )}
    </div>
  );
}
