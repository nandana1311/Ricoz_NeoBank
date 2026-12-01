import assert from "node:assert/strict";
import test from "node:test";
import { ApiClientError, createApiClient } from "../lib/api-client.mjs";
import { createWorkspaceApi } from "../lib/workspace-api.mjs";
import {
  getWorkspaceErrorMessage,
  isWorkspaceSessionExpired,
} from "../lib/workspace-errors.mjs";
import {
  initialWorkspaceState,
  workspaceReducer,
} from "../lib/workspace-state.mjs";

const csrfToken = "C".repeat(43);
const firstEntry = {
  workspace: {
    id: "507f1f77bcf86cd799439011",
    name: "North Realty",
    status: "active",
  },
  membership: {
    id: "507f1f77bcf86cd799439012",
    role: "brokerage_owner",
    status: "active",
  },
};
const secondEntry = {
  workspace: {
    id: "507f1f77bcf86cd799439013",
    name: "South Realty",
    status: "active",
  },
  membership: {
    id: "507f1f77bcf86cd799439014",
    role: "agent",
    status: "active",
  },
};

function successResponse(data, status = 200) {
  return new Response(
    JSON.stringify({
      data,
      meta: { requestId: "request-workspace" },
      error: null,
    }),
    {
      headers: { "Content-Type": "application/json" },
      status,
    },
  );
}

function workspaceApiFor(respond, requests) {
  const client = createApiClient({
    baseUrl: "http://localhost:5000",
    csrfTokenReader: () => csrfToken,
    fetchImpl: async (url, options) => {
      requests.push({ url: url.href, options });
      return respond(url, options);
    },
  });
  return createWorkspaceApi(client);
}

test("loads active workspaces using the existing no-store API contract", async () => {
  const requests = [];
  const api = workspaceApiFor(
    async () => successResponse({ workspaces: [firstEntry, secondEntry] }),
    requests,
  );

  assert.deepEqual(await api.listWorkspaces(), [firstEntry, secondEntry]);
  assert.equal(
    requests[0].url,
    "http://localhost:5000/api/v1/workspaces",
  );
  assert.equal(requests[0].options.method, "GET");
  assert.equal(requests[0].options.cache, "no-store");
  assert.equal(requests[0].options.credentials, "include");
});

test("creates a workspace through POST with the existing CSRF client behavior", async () => {
  const requests = [];
  const api = workspaceApiFor(
    async (_url, options) =>
      successResponse(firstEntry, options.method === "POST" ? 201 : 200),
    requests,
  );

  assert.deepEqual(await api.createWorkspace("North Realty"), firstEntry);
  assert.equal(
    requests[0].url,
    "http://localhost:5000/api/v1/workspaces",
  );
  assert.equal(requests[0].options.method, "POST");
  assert.equal(requests[0].options.credentials, "include");
  assert.equal(
    requests[0].options.headers.get("X-CSRF-Token"),
    csrfToken,
  );
  assert.deepEqual(JSON.parse(requests[0].options.body), {
    name: "North Realty",
  });
});

test("fetches workspace details by encoded ID and rejects invalid response shapes", async () => {
  const requests = [];
  const api = workspaceApiFor(
    async () => successResponse({ workspace: firstEntry.workspace }),
    requests,
  );

  assert.deepEqual(
    await api.getWorkspace("507f1f77bcf86cd799439011"),
    firstEntry.workspace,
  );
  assert.equal(
    requests[0].url,
    "http://localhost:5000/api/v1/workspaces/507f1f77bcf86cd799439011",
  );

  const invalidApi = workspaceApiFor(
    async () => successResponse({ workspaces: [{ workspace: {} }] }),
    [],
  );
  await assert.rejects(invalidApi.listWorkspaces(), {
    code: "INVALID_WORKSPACE_RESPONSE",
  });
  await assert.rejects(api.getWorkspace(""), TypeError);
});

test("workspace switching requests server-validated details for each selected ID", async () => {
  const requests = [];
  const api = workspaceApiFor(
    async (url) => {
      const workspaceId = url.pathname.split("/").pop();
      const entry = [firstEntry, secondEntry].find(
        (candidate) => candidate.workspace.id === workspaceId,
      );
      return successResponse({ workspace: entry.workspace });
    },
    requests,
  );

  assert.deepEqual(
    await api.getWorkspace(firstEntry.workspace.id),
    firstEntry.workspace,
  );
  assert.deepEqual(
    await api.getWorkspace(secondEntry.workspace.id),
    secondEntry.workspace,
  );
  assert.deepEqual(
    requests.map(({ url }) => url),
    [
      `http://localhost:5000/api/v1/workspaces/${firstEntry.workspace.id}`,
      `http://localhost:5000/api/v1/workspaces/${secondEntry.workspace.id}`,
    ],
  );
});

test("preserves safe API error codes for workspace error handling", async () => {
  const api = workspaceApiFor(
    async () =>
      new Response(
        JSON.stringify({
          data: null,
          meta: { requestId: "request-workspace" },
          error: {
            code: "INVALID_WORKSPACE_NAME",
            message: "A valid workspace name is required.",
          },
        }),
        {
          headers: { "Content-Type": "application/json" },
          status: 400,
        },
      ),
    [],
  );

  await assert.rejects(api.createWorkspace(" "), (error) => {
    assert.ok(error instanceof ApiClientError);
    assert.equal(error.status, 400);
    assert.equal(error.code, "INVALID_WORKSPACE_NAME");
    return true;
  });
});

test("workspace error handling distinguishes session expiry, validation, and generic failures", () => {
  const expiredError = new ApiClientError(
    "AUTHENTICATION_REQUIRED",
    "Authentication is required.",
    { status: 401 },
  );
  assert.equal(isWorkspaceSessionExpired(expiredError), true);
  assert.equal(
    getWorkspaceErrorMessage(expiredError, "load"),
    "Your session has expired. Sign in again to continue.",
  );
  assert.equal(
    getWorkspaceErrorMessage(
      new ApiClientError(
        "INVALID_WORKSPACE_NAME",
        "A valid workspace name is required.",
        { status: 400 },
      ),
      "create",
    ),
    "Enter a workspace name between 1 and 120 characters.",
  );
  assert.equal(isWorkspaceSessionExpired(new Error("network error")), false);
  assert.equal(
    getWorkspaceErrorMessage(new Error("network error"), "load"),
    "We could not load your workspaces. Check your connection and retry.",
  );
});

test("workspace state handles loading, empty lists, default selection, and retry errors", () => {
  let state = workspaceReducer(initialWorkspaceState, {
    type: "load-start",
  });
  assert.equal(state.status, "loading");

  state = workspaceReducer(state, {
    type: "load-success",
    workspaces: [],
    selectedWorkspaceId: null,
    selectedWorkspace: null,
  });
  assert.equal(state.status, "ready");
  assert.equal(state.workspaces.length, 0);

  state = workspaceReducer(state, {
    type: "load-success",
    workspaces: [firstEntry, secondEntry],
    selectedWorkspaceId: firstEntry.workspace.id,
    selectedWorkspace: firstEntry.workspace,
  });
  assert.equal(state.selectedWorkspaceId, firstEntry.workspace.id);

  state = workspaceReducer(state, {
    type: "load-error",
    message: "Workspace list unavailable.",
  });
  assert.equal(state.status, "error");
  assert.equal(state.error, "Workspace list unavailable.");
});

test("workspace state records creation, selection, switching, and selection errors", () => {
  let state = workspaceReducer(initialWorkspaceState, {
    type: "load-success",
    workspaces: [firstEntry],
    selectedWorkspaceId: firstEntry.workspace.id,
    selectedWorkspace: firstEntry.workspace,
  });

  state = workspaceReducer(state, { type: "create-start" });
  assert.equal(state.isCreating, true);

  state = workspaceReducer(state, {
    type: "create-success",
    entry: secondEntry,
  });
  assert.equal(state.isCreating, false);
  assert.equal(state.selectedWorkspaceId, secondEntry.workspace.id);
  assert.equal(state.workspaces.length, 2);

  state = workspaceReducer(state, {
    type: "select-start",
    workspaceId: firstEntry.workspace.id,
  });
  assert.equal(state.pendingWorkspaceId, firstEntry.workspace.id);

  state = workspaceReducer(state, {
    type: "select-success",
    workspace: firstEntry.workspace,
  });
  assert.equal(state.selectedWorkspaceId, firstEntry.workspace.id);
  assert.equal(state.selectedWorkspace.name, "North Realty");
  assert.equal(state.pendingWorkspaceId, null);

  state = workspaceReducer(state, {
    type: "select-error",
    message: "Access was denied.",
  });
  assert.equal(state.selectionError, "Access was denied.");
});

test("workspace state retains creation errors without discarding existing workspaces", () => {
  let state = workspaceReducer(initialWorkspaceState, {
    type: "load-success",
    workspaces: [firstEntry],
    selectedWorkspaceId: firstEntry.workspace.id,
    selectedWorkspace: firstEntry.workspace,
  });

  state = workspaceReducer(state, { type: "create-start" });
  state = workspaceReducer(state, {
    type: "create-error",
    message: "The workspace could not be created.",
  });

  assert.equal(state.isCreating, false);
  assert.equal(state.error, "The workspace could not be created.");
  assert.deepEqual(state.workspaces, [firstEntry]);
});

test("workspace state clears selected workspace data when authentication changes", () => {
  const populatedState = workspaceReducer(initialWorkspaceState, {
    type: "load-success",
    workspaces: [firstEntry, secondEntry],
    selectedWorkspaceId: secondEntry.workspace.id,
    selectedWorkspace: secondEntry.workspace,
  });

  assert.deepEqual(
    workspaceReducer(populatedState, { type: "reset" }),
    initialWorkspaceState,
  );
});
