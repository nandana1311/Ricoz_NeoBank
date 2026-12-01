"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  type ReactNode,
} from "react";
import { useAuth } from "@/components/auth-provider";
import type {
  Workspace,
  WorkspaceEntry,
} from "@/lib/workspace-api.mjs";
import { workspaceApi } from "@/lib/workspace-api.mjs";
import {
  getWorkspaceErrorMessage,
  isWorkspaceSessionExpired,
} from "@/lib/workspace-errors.mjs";
import {
  initialWorkspaceState,
  workspaceReducer,
} from "@/lib/workspace-state.mjs";

type WorkspaceState = Readonly<{
  status: "idle" | "loading" | "ready" | "error";
  workspaces: WorkspaceEntry[];
  selectedWorkspaceId: string | null;
  selectedWorkspace: Workspace | null;
  pendingWorkspaceId: string | null;
  isCreating: boolean;
  error: string | null;
  selectionError: string | null;
}>;

type WorkspaceContextValue = WorkspaceState &
  Readonly<{
    refreshWorkspaces: () => Promise<void>;
    createWorkspace: (name: string) => Promise<boolean>;
    selectWorkspace: (workspaceId: string) => Promise<void>;
  }>;

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({
  children,
}: Readonly<{ children: ReactNode }>) {
  const { status: authStatus, user, restoreSession } = useAuth();
  const [state, dispatch] = useReducer(workspaceReducer, initialWorkspaceState);
  const operationId = useRef(0);
  const selectedWorkspaceId = useRef<string | null>(null);

  useEffect(() => {
    selectedWorkspaceId.current = state.selectedWorkspaceId;
  }, [state.selectedWorkspaceId]);

  const restoreExpiredSession = useCallback(
    async (error: unknown) => {
      if (isWorkspaceSessionExpired(error)) {
        await restoreSession();
      }
    },
    [restoreSession],
  );

  const refreshWorkspaces = useCallback(async () => {
    const currentOperation = ++operationId.current;
    dispatch({ type: "load-start" });

    try {
      const workspaces = await workspaceApi.listWorkspaces();
      if (operationId.current !== currentOperation) {
        return;
      }

      const selectedEntry =
        workspaces.find(
          (entry) =>
            entry.workspace.id === selectedWorkspaceId.current,
        ) || workspaces[0];
      const selectedWorkspace = selectedEntry
        ? await workspaceApi.getWorkspace(selectedEntry.workspace.id)
        : null;

      if (operationId.current !== currentOperation) {
        return;
      }

      dispatch({
        type: "load-success",
        workspaces,
        selectedWorkspaceId: selectedEntry?.workspace.id || null,
        selectedWorkspace,
      });
    } catch (error) {
      if (operationId.current !== currentOperation) {
        return;
      }
      dispatch({
        type: "load-error",
        message: getWorkspaceErrorMessage(error, "load"),
      });
      await restoreExpiredSession(error);
    }
  }, [restoreExpiredSession]);

  useEffect(() => {
    if (authStatus === "authenticated") {
      void refreshWorkspaces();
      return;
    }

    operationId.current += 1;
    selectedWorkspaceId.current = null;
    dispatch({ type: "reset" });
  }, [authStatus, refreshWorkspaces, user?.id]);

  const createWorkspace = useCallback(
    async (name: string) => {
      const currentOperation = ++operationId.current;
      dispatch({ type: "create-start" });

      try {
        const entry = await workspaceApi.createWorkspace(name);
        if (operationId.current !== currentOperation) {
          return false;
        }

        selectedWorkspaceId.current = entry.workspace.id;
        dispatch({ type: "create-success", entry });

        try {
          const workspace = await workspaceApi.getWorkspace(entry.workspace.id);
          if (operationId.current === currentOperation) {
            dispatch({ type: "select-success", workspace });
          }
        } catch (error) {
          if (operationId.current === currentOperation) {
            dispatch({
              type: "select-error",
              message: getWorkspaceErrorMessage(error, "select"),
            });
          }
          await restoreExpiredSession(error);
        }
        return true;
      } catch (error) {
        if (operationId.current === currentOperation) {
          dispatch({
            type: "create-error",
            message: getWorkspaceErrorMessage(error, "create"),
          });
        }
        await restoreExpiredSession(error);
        return false;
      }
    },
    [restoreExpiredSession],
  );

  const selectWorkspace = useCallback(
    async (workspaceId: string) => {
      if (
        !state.workspaces.some(
          (entry) => entry.workspace.id === workspaceId,
        )
      ) {
        dispatch({
          type: "select-error",
          message: "Choose a workspace from your active workspace list.",
        });
        return;
      }

      const currentOperation = ++operationId.current;
      dispatch({ type: "select-start", workspaceId });
      try {
        const workspace = await workspaceApi.getWorkspace(workspaceId);
        if (operationId.current !== currentOperation) {
          return;
        }

        selectedWorkspaceId.current = workspace.id;
        dispatch({ type: "select-success", workspace });
      } catch (error) {
        if (operationId.current === currentOperation) {
          dispatch({
            type: "select-error",
            message: getWorkspaceErrorMessage(error, "select"),
          });
        }
        await restoreExpiredSession(error);
      }
    },
    [restoreExpiredSession, state.workspaces],
  );

  const value = useMemo(
    () => ({
      ...state,
      refreshWorkspaces,
      createWorkspace,
      selectWorkspace,
    }),
    [createWorkspace, refreshWorkspaces, selectWorkspace, state],
  );

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const context = useContext(WorkspaceContext);
  if (!context) {
    throw new Error("useWorkspace must be used within a WorkspaceProvider.");
  }

  return context;
}
