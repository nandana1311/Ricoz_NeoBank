export type Workspace = Readonly<{
  id: string;
  name: string;
  status: "active";
}>;

export type WorkspaceMembership = Readonly<{
  id: string;
  role: string;
  status: "active";
}>;

export type WorkspaceEntry = Readonly<{
  workspace: Workspace;
  membership: WorkspaceMembership;
}>;

type ApiClient = Readonly<{
  request: (path: string, options?: RequestInit) => Promise<unknown>;
  post: (path: string, body: unknown) => Promise<unknown>;
}>;

export function createWorkspaceApi(client?: ApiClient): Readonly<{
  listWorkspaces: () => Promise<WorkspaceEntry[]>;
  createWorkspace: (name: string) => Promise<WorkspaceEntry>;
  getWorkspace: (workspaceId: string) => Promise<Workspace>;
}>;

export const workspaceApi: ReturnType<typeof createWorkspaceApi>;
