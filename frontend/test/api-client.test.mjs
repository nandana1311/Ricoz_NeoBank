import assert from "node:assert/strict";
import test from "node:test";
import {
  ApiClientError,
  createApiClient,
  readCsrfToken,
} from "../lib/api-client.mjs";

const csrfToken = "R".repeat(43);

function successResponse(data = { user: { id: "user-1" } }) {
  return new Response(
    JSON.stringify({
      data,
      meta: { requestId: "request-123" },
      error: null,
    }),
    {
      headers: { "Content-Type": "application/json" },
      status: 200,
    },
  );
}

test("reads only valid backend CSRF cookie names", () => {
  assert.equal(
    readCsrfToken(`theme=light; __Host-ricoz_csrf=${csrfToken}`),
    csrfToken,
  );
  assert.equal(readCsrfToken(`ricoz_csrf_dev=${csrfToken}`), csrfToken);
  assert.equal(readCsrfToken(`__Host-ricoz_csrf=short`), null);
  assert.equal(
    readCsrfToken(
      `__Host-ricoz_csrf=${csrfToken}; __Host-ricoz_csrf=${csrfToken}`,
    ),
    null,
  );
  assert.equal(readCsrfToken("other_cookie=value"), null);
});

test("sends login to the versioned API with cookies and JSON", async () => {
  let capturedUrl;
  let capturedOptions;
  const client = createApiClient({
    baseUrl: "http://localhost:5000/",
    csrfTokenReader: () => null,
    fetchImpl: async (url, options) => {
      capturedUrl = url;
      capturedOptions = options;
      return successResponse({ user: { id: "u-1", email: "agent@example.in" } });
    },
  });

  const result = await client.post("/auth/login", {
    email: "agent@example.in",
    password: "user-entered-password",
  });

  assert.equal(capturedUrl.href, "http://localhost:5000/api/v1/auth/login");
  assert.equal(capturedOptions.method, "POST");
  assert.equal(capturedOptions.credentials, "include");
  assert.equal(
    capturedOptions.headers.get("Content-Type"),
    "application/json",
  );
  assert.equal(capturedOptions.headers.has("X-CSRF-Token"), false);
  assert.deepEqual(JSON.parse(capturedOptions.body), {
    email: "agent@example.in",
    password: "user-entered-password",
  });
  assert.deepEqual(result, {
    user: { id: "u-1", email: "agent@example.in" },
  });
});

test("attaches the readable CSRF cookie to unsafe requests only", async () => {
  const requests = [];
  const client = createApiClient({
    baseUrl: "https://api.example.test",
    csrfTokenReader: () => csrfToken,
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      return successResponse();
    },
  });

  await client.request("/auth/me");
  await client.post("/auth/logout", {});

  assert.equal(requests[0].options.credentials, "include");
  assert.equal(requests[0].options.headers.has("X-CSRF-Token"), false);
  assert.equal(requests[1].options.headers.get("X-CSRF-Token"), csrfToken);
});

test("does not send a stale CSRF header when the CSRF cookie is absent", async () => {
  let capturedOptions;
  const client = createApiClient({
    csrfTokenReader: () => null,
    fetchImpl: async (_url, options) => {
      capturedOptions = options;
      return successResponse();
    },
  });

  await client.request("/auth/logout", {
    method: "POST",
    headers: { "X-CSRF-Token": csrfToken },
  });

  assert.equal(capturedOptions.headers.has("X-CSRF-Token"), false);
});

test("preserves safe API error codes and request IDs", async () => {
  const client = createApiClient({
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          data: null,
          meta: { requestId: "request-429" },
          error: {
            code: "AUTH_RATE_LIMITED",
            message: "Too many authentication attempts.",
          },
        }),
        { status: 429 },
      ),
  });

  await assert.rejects(
    client.post("/auth/login", { email: "x@example.in", password: "x" }),
    (error) => {
      assert.ok(error instanceof ApiClientError);
      assert.equal(error.code, "AUTH_RATE_LIMITED");
      assert.equal(error.status, 429);
      assert.equal(error.requestId, "request-429");
      return true;
    },
  );
});

test("rejects malformed backend response envelopes", async () => {
  const client = createApiClient({
    fetchImpl: async () =>
      new Response(JSON.stringify({ message: "not the API envelope" }), {
        status: 200,
      }),
  });

  await assert.rejects(client.request("/auth/me"), {
    name: "ApiClientError",
    code: "INVALID_API_RESPONSE",
    status: 200,
  });
});
