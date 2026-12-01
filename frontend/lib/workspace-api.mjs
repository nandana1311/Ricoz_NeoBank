import { ApiClientError, apiClient } from "./api-client.mjs";

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readWorkspace(value) {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    value.id.length === 0 ||
    typeof value.name !== "string" ||
    value.status !== "active"
  ) {
    throw new ApiClientError(
      "INVALID_WORKSPACE_RESPONSE",
      "The server returned an invalid workspace response.",
    );
  }

  return {
    id: value.id,
    name: value.name,
    status: value.status,
  };
}

function readMembership(value) {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.role !== "string" ||
    value.status !== "active"
  ) {
    throw new ApiClientError(
      "INVALID_WORKSPACE_RESPONSE",
      "The server returned an invalid membership response.",
    );
  }

  return {
    id: value.id,
    role: value.role,
    status: value.status,
  };
}

function readWorkspaceEntry(value) {
  if (!isRecord(value)) {
    throw new ApiClientError(
      "INVALID_WORKSPACE_RESPONSE",
      "The server returned an invalid workspace response.",
    );
  }

  return {
    workspace: readWorkspace(value.workspace),
    membership: readMembership(value.membership),
  };
}

/**
 * @param {typeof apiClient} client
 */
export function createWorkspaceApi(client = apiClient) {
  return {
    async listWorkspaces() {
      const data = await client.request("/workspaces", {
        cache: "no-store",
      });
      if (!isRecord(data) || !Array.isArray(data.workspaces)) {
        throw new ApiClientError(
          "INVALID_WORKSPACE_RESPONSE",
          "The server returned an invalid workspace response.",
        );
      }

      return data.workspaces.map(readWorkspaceEntry);
    },

    async createWorkspace(name) {
      const data = await client.post("/workspaces", { name });
      return readWorkspaceEntry(data);
    },

    async getWorkspace(workspaceId) {
      if (typeof workspaceId !== "string" || workspaceId.length === 0) {
        throw new TypeError("A workspace ID is required.");
      }

      const data = await client.request(
        `/workspaces/${encodeURIComponent(workspaceId)}`,
        { cache: "no-store" },
      );
      if (!isRecord(data)) {
        throw new ApiClientError(
          "INVALID_WORKSPACE_RESPONSE",
          "The server returned an invalid workspace response.",
        );
      }

      return readWorkspace(data.workspace);
    },
  };
}

export const workspaceApi = createWorkspaceApi();
