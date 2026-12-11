import { ApiClientError, apiClient } from "./api-client.mjs";

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readUser(data) {
  if (
    !isRecord(data) ||
    !isRecord(data.user) ||
    typeof data.user.id !== "string" ||
    typeof data.user.email !== "string"
  ) {
    throw new ApiClientError(
      "INVALID_AUTH_RESPONSE",
      "The server returned an invalid authentication response.",
    );
  }

  return {
    id: data.user.id,
    email: data.user.email,
  };
}

export class SessionConfirmationError extends Error {
  constructor() {
    super("The session could not be confirmed after sign-in.");
    this.name = "SessionConfirmationError";
  }
}

/**
 * @param {typeof apiClient} client
 */
export function createAuthApi(client = apiClient) {
  async function getCurrentUser() {
    const data = await client.request("/auth/me", { cache: "no-store" });
    return readUser(data);
  }

  return {
    async register(credentials) { return client.post('/auth/register', credentials); },
    async verifyEmail(token) { return client.post('/auth/verify-email', { token }); },
    async login(credentials) {
      await client.post("/auth/login", credentials);
      try {
        return await getCurrentUser();
      } catch {
        throw new SessionConfirmationError();
      }
    },
    getCurrentUser,
    async startDemoSession() {
      await client.post("/auth/demo", {});
    },
    async logout() {
      await client.post("/auth/logout", {});
    },
  };
}

export const authApi = createAuthApi();
