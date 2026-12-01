export const initialWorkspaceState = Object.freeze({
  status: "idle",
  workspaces: [],
  selectedWorkspaceId: null,
  selectedWorkspace: null,
  pendingWorkspaceId: null,
  isCreating: false,
  error: null,
  selectionError: null,
});

export function workspaceReducer(state, action) {
  switch (action.type) {
    case "reset":
      return initialWorkspaceState;
    case "load-start":
      return {
        ...state,
        status: "loading",
        error: null,
        selectionError: null,
      };
    case "load-success":
      return {
        ...state,
        status: "ready",
        workspaces: action.workspaces,
        selectedWorkspaceId: action.selectedWorkspaceId,
        selectedWorkspace: action.selectedWorkspace,
        pendingWorkspaceId: null,
        error: null,
        selectionError: null,
      };
    case "load-error":
      return {
        ...state,
        status: "error",
        error: action.message,
        pendingWorkspaceId: null,
      };
    case "create-start":
      return {
        ...state,
        isCreating: true,
        error: null,
      };
    case "create-success":
      return {
        ...state,
        status: "ready",
        workspaces: [
          ...state.workspaces.filter(
            (entry) => entry.workspace.id !== action.entry.workspace.id,
          ),
          action.entry,
        ],
        selectedWorkspaceId: action.entry.workspace.id,
        selectedWorkspace: action.entry.workspace,
        isCreating: false,
        error: null,
        selectionError: null,
      };
    case "create-error":
      return {
        ...state,
        isCreating: false,
        error: action.message,
      };
    case "select-start":
      return {
        ...state,
        pendingWorkspaceId: action.workspaceId,
        selectionError: null,
      };
    case "select-success":
      return {
        ...state,
        selectedWorkspaceId: action.workspace.id,
        selectedWorkspace: action.workspace,
        pendingWorkspaceId: null,
        selectionError: null,
      };
    case "select-error":
      return {
        ...state,
        pendingWorkspaceId: null,
        selectionError: action.message,
      };
    default:
      return state;
  }
}
