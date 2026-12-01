import { ApiClientError } from "./api-client.mjs";

/**
 * @param {unknown} error
 * @param {"load" | "create" | "select"} operation
 */
export function getWorkspaceErrorMessage(error, operation) {
  if (error instanceof ApiClientError) {
    if (error.status === 401 || error.code === "AUTHENTICATION_REQUIRED") {
      return "Your session has expired. Sign in again to continue.";
    }

    if (error.code === "INVALID_WORKSPACE_NAME") {
      return "Enter a workspace name between 1 and 120 characters.";
    }

    if (error.status === 403 || error.code === "WORKSPACE_ACCESS_DENIED") {
      return "You no longer have access to that workspace. Refresh your workspace list.";
    }
  }

  if (operation === "create") {
    return "We could not create the workspace. Check the name and try again.";
  }
  if (operation === "select") {
    return "We could not open that workspace. Refresh the list and try again.";
  }
  return "We could not load your workspaces. Check your connection and retry.";
}

/**
 * @param {unknown} error
 */
export function isWorkspaceSessionExpired(error) {
  return (
    error instanceof ApiClientError &&
    (error.status === 401 || error.code === "AUTHENTICATION_REQUIRED")
  );
}
