export function getWorkspaceErrorMessage(
  error: unknown,
  operation: "load" | "create" | "select",
): string;

export function isWorkspaceSessionExpired(error: unknown): boolean;
