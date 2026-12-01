import type { Workspace, WorkspaceEntry } from "./workspace-api.mjs";

export type WorkspaceState = Readonly<{
  status: "idle" | "loading" | "ready" | "error";
  workspaces: WorkspaceEntry[];
  selectedWorkspaceId: string | null;
  selectedWorkspace: Workspace | null;
  pendingWorkspaceId: string | null;
  isCreating: boolean;
  error: string | null;
  selectionError: string | null;
}>;

export type WorkspaceAction =
  | { type: "reset" }
  | { type: "load-start" }
  | {
      type: "load-success";
      workspaces: WorkspaceEntry[];
      selectedWorkspaceId: string | null;
      selectedWorkspace: Workspace | null;
    }
  | { type: "load-error"; message: string }
  | { type: "create-start" }
  | { type: "create-success"; entry: WorkspaceEntry }
  | { type: "create-error"; message: string }
  | { type: "select-start"; workspaceId: string }
  | { type: "select-success"; workspace: Workspace }
  | { type: "select-error"; message: string };

export const initialWorkspaceState: WorkspaceState;

export function workspaceReducer(
  state: WorkspaceState,
  action: WorkspaceAction,
): WorkspaceState;
