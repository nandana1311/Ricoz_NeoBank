import assert from "node:assert/strict";
import test from "node:test";
import {
  ApiClientError,
  createApiClient,
} from "../lib/api-client.mjs";
import {
  createAuthApi,
  SessionConfirmationError,
} from "../lib/auth-api.mjs";

const csrfToken = "C".repeat(43);
const user = { id: "agent-1", email: "agent@example.in" };

function successResponse(data) {
  return new Response(
    JSON.stringify({
      data,
      meta: { requestId: "request-auth" },
      error: null,
    }),
    {
      headers: { "Content-Type": "application/json" },
      status: 200,
    },
  );
}

test("login creates a cookie session then fetches the authenticated user", async () => {
  const calls = [];
  const authApi = createAuthApi({
    post: async (path, body) => {
      calls.push(["post", path, body]);
      return { user };
    },
    request: async (path) => {
      calls.push(["request", path]);
      return { user: { ...user, sessionSecret: "must-not-escape" } };
    },
  });

  const authenticatedUser = await authApi.login({
    email: user.email,
    password: "user-entered-password",
  });

  assert.deepEqual(calls, [
    ["post", "/auth/login", {
      email: user.email,
      password: "user-entered-password",
    }],
    ["request", "/auth/me"],
  ]);
  assert.deepEqual(authenticatedUser, user);
});

test("login failure does not attempt to restore a session", async () => {
  let currentUserRequests = 0;
  const authApi = createAuthApi({
    post: async () => {
      throw new ApiClientError("AUTHENTICATION_FAILED", "Authentication failed.", {
        status: 401,
      });
    },
    request: async () => {
      currentUserRequests += 1;
      return { user };
    },
  });

  await assert.rejects(
    authApi.login({ email: user.email, password: "wrong-password" }),
    { code: "AUTHENTICATION_FAILED", status: 401 },
  );
  assert.equal(currentUserRequests, 0);
});

test("login reports a distinct error if /me cannot confirm the new session", async () => {
  const authApi = createAuthApi({
    post: async () => ({ user }),
    request: async () => {
      throw new ApiClientError(
        "AUTHENTICATION_REQUIRED",
        "Authentication is required.",
        { status: 401 },
      );
    },
  });

  await assert.rejects(
    authApi.login({ email: user.email, password: "user-entered-password" }),
    SessionConfirmationError,
  );
});

test("session restoration fetches /me and exposes only the safe user fields", async () => {
  const requests = [];
  const authApi = createAuthApi({
    post: async () => undefined,
    request: async (path, options) => {
      requests.push({ path, options });
      return {
        user: {
          ...user,
          passwordHash: "must-not-escape",
          sessionSecret: "must-not-escape",
        },
      };
    },
  });

  assert.deepEqual(await authApi.getCurrentUser(), user);
  assert.deepEqual(requests, [
    { path: "/auth/me", options: { cache: "no-store" } },
  ]);
});

test("logout posts to the existing endpoint and sends the CSRF cookie value", async () => {
  const requests = [];
  let unsafeRequestCount = 0;
  const client = createApiClient({
    baseUrl: "http://localhost:5000",
    csrfTokenReader: () => {
      unsafeRequestCount += 1;
      return csrfToken;
    },
    fetchImpl: async (url, options) => {
      requests.push({ url: url.href, options });
      return successResponse({ loggedOut: true });
    },
  });
  const authApi = createAuthApi(client);

  await authApi.logout();

  assert.equal(requests.length, 1);
  assert.equal(
    requests[0].url,
    "http://localhost:5000/api/v1/auth/logout",
  );
  assert.equal(requests[0].options.method, "POST");
  assert.equal(requests[0].options.credentials, "include");
  assert.equal(
    requests[0].options.headers.get("X-CSRF-Token"),
    csrfToken,
  );
  assert.equal(unsafeRequestCount, 1);
});

test("login, session lookup and logout keep the cookie session in the browser", async () => {
  const requests = [];
  let csrfReadCount = 0;
  const client = createApiClient({
    baseUrl: "http://localhost:5000",
    csrfTokenReader: () => {
      csrfReadCount += 1;
      return csrfReadCount === 1 ? null : csrfToken;
    },
    fetchImpl: async (url, options) => {
      requests.push({ path: new URL(url).pathname, options });
      if (new URL(url).pathname.endsWith("/login")) {
        return successResponse({ user });
      }
      if (new URL(url).pathname.endsWith("/me")) {
        return successResponse({ user });
      }
      return successResponse({ loggedOut: true });
    },
  });
  const authApi = createAuthApi(client);

  assert.deepEqual(
    await authApi.login({ email: user.email, password: "user-entered-password" }),
    user,
  );
  await authApi.logout();

  assert.deepEqual(
    requests.map(({ path }) => path),
    [
      "/api/v1/auth/login",
      "/api/v1/auth/me",
      "/api/v1/auth/logout",
    ],
  );
  assert.equal(requests[0].options.credentials, "include");
  assert.equal(requests[0].options.headers.has("X-CSRF-Token"), false);
  assert.equal(requests[1].options.credentials, "include");
  assert.equal(
    requests[2].options.headers.get("X-CSRF-Token"),
    csrfToken,
  );
});


test("public demo session uses the dedicated demo endpoint without credentials", async () => {
  const calls = [];
  const authApi = createAuthApi({
    post: async (path, body) => {
      calls.push({ path, body });
      return { user };
    },
    request: async () => ({ user }),
  });

  await authApi.startDemoSession();
  assert.deepEqual(calls, [{ path: "/auth/demo", body: {} }]);
});

test("public demo session propagates 503 DEMO_NOT_CONFIGURED for unavailable state handling", async () => {
  const client = createApiClient({
    baseUrl: "http://localhost:5000",
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          data: null,
          meta: { requestId: "request-demo-503" },
          error: {
            code: "DEMO_NOT_CONFIGURED",
            message: "The demo is not configured.",
          },
        }),
        {
          headers: { "Content-Type": "application/json" },
          status: 503,
        },
      ),
  });
  const authApi = createAuthApi(client);

  await assert.rejects(authApi.startDemoSession(), (error) => {
    assert.ok(error instanceof ApiClientError);
    assert.equal(error.status, 503);
    assert.equal(error.code, "DEMO_NOT_CONFIGURED");
    return true;
  });
});
