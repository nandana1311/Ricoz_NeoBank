import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import test from "node:test";
import { createApiClient, readCsrfToken } from "../lib/api-client.mjs";
import { createAuthApi } from "../lib/auth-api.mjs";
import {
  buildUpstreamUrl,
  proxyApiRequest,
  resolveProxyTarget,
  sanitizeSetCookieForSameOrigin,
} from "../lib/api-proxy.mjs";

const SESSION_TOKEN = "S".repeat(43);
const CSRF_TOKEN = "C".repeat(43);
const FRONTEND_ORIGIN = "https://ricoz-neobank.vercel.app";

async function withUpstreamServer(handler, run) {
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) {
      chunks.push(chunk);
    }
    const rawBody = Buffer.concat(chunks).toString("utf8");
    await handler(req, res, rawBody);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
    await once(server, "close");
  }
}

test("apiClient defaults to same-origin window.location.origin in browser mode", async () => {
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  const requests = [];

  globalThis.window = { location: { origin: FRONTEND_ORIGIN } };
  globalThis.document = {
    cookie: `__Host-ricoz_csrf=${CSRF_TOKEN}`,
  };

  try {
    const client = createApiClient({
      fetchImpl: async (url, options) => {
        requests.push({ url: url.href, options });
        return new Response(
          JSON.stringify({
            data: { ok: true },
            meta: { requestId: "req-same-origin" },
            error: null,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },
    });

    await client.request("/auth/me");
    await client.post("/workspaces", { name: "Demo Workspace" });

    assert.equal(requests[0].url, `${FRONTEND_ORIGIN}/api/v1/auth/me`);
    assert.equal(requests[0].options.credentials, "include");
    assert.equal(requests[0].options.headers.has("X-CSRF-Token"), false);

    assert.equal(requests[1].url, `${FRONTEND_ORIGIN}/api/v1/workspaces`);
    assert.equal(requests[1].options.credentials, "include");
    assert.equal(requests[1].options.headers.get("X-CSRF-Token"), CSRF_TOKEN);
  } finally {
    globalThis.window = previousWindow;
    globalThis.document = previousDocument;
  }
});

test("proxy target resolution prefers explicit proxy target and rejects invalid URLs", () => {
  assert.equal(
    resolveProxyTarget({
      API_PROXY_TARGET: "https://ricoz-neobank.onrender.com/",
      NEXT_PUBLIC_API_BASE_URL: "https://other.example",
    }),
    "https://ricoz-neobank.onrender.com",
  );
  assert.equal(
    resolveProxyTarget({
      NEXT_PUBLIC_API_BASE_URL: "https://ricoz-neobank.onrender.com",
    }),
    "https://ricoz-neobank.onrender.com",
  );
  assert.throws(
    () => resolveProxyTarget({ API_PROXY_TARGET: "https://bad.example?x=1" }),
    TypeError,
  );
});

test("proxy rejects path traversal and infinite origin loops", () => {
  assert.throws(
    () =>
      buildUpstreamUrl(
        `${FRONTEND_ORIGIN}/api/v1/workspaces/%2e%2e/admin`,
        "https://ricoz-neobank.onrender.com",
      ),
    TypeError,
  );
  assert.throws(
    () =>
      buildUpstreamUrl(
        `${FRONTEND_ORIGIN}/api/v1/auth/me`,
        FRONTEND_ORIGIN,
      ),
    RangeError,
  );
});

test("sanitizeSetCookieForSameOrigin keeps secure attributes and strips Domain", () => {
  const normalized = sanitizeSetCookieForSameOrigin(
    `__Host-ricoz_session=${SESSION_TOKEN}; Domain=ricoz-neobank.onrender.com; Path=/; SameSite=None; HttpOnly; Secure; Max-Age=43200`,
  );
  assert.equal(
    normalized,
    `__Host-ricoz_session=${SESSION_TOKEN}; Path=/; SameSite=None; HttpOnly; Secure; Max-Age=43200`,
  );
  assert.doesNotMatch(normalized, /Domain=/i);
});

test("proxy preserves methods, query strings, bodies, headers, status, multi-Set-Cookie, demo, login, and CSRF", async () => {
  const seenRequests = [];

  await withUpstreamServer(
    async (req, res, rawBody) => {
      seenRequests.push({
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: rawBody,
      });

      const origin = req.headers.origin;
      const cookie = req.headers.cookie || "";
      const csrfHeader = req.headers["x-csrf-token"];

      if (req.url === "/api/v1/auth/me" && req.method === "GET") {
        if (!cookie.includes(`__Host-ricoz_session=${SESSION_TOKEN}`)) {
          res.writeHead(401, {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
            "X-Request-Id": "req-me-401",
          });
          res.end(
            JSON.stringify({
              data: null,
              meta: { requestId: "req-me-401" },
              error: {
                code: "AUTHENTICATION_REQUIRED",
                message: "Authentication is required.",
              },
            }),
          );
          return;
        }
        res.writeHead(200, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        });
        res.end(
          JSON.stringify({
            data: { user: { id: "u-demo", email: "demo@ricoz.com" } },
            meta: { requestId: "req-me-200" },
            error: null,
          }),
        );
        return;
      }

      if (
        (req.url === "/api/v1/auth/demo" || req.url === "/api/v1/auth/login") &&
        req.method === "POST"
      ) {
        if (origin !== FRONTEND_ORIGIN) {
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              data: null,
              meta: { requestId: "req-origin-403" },
              error: {
                code: "ORIGIN_NOT_ALLOWED",
                message: "Request origin is not allowed.",
              },
            }),
          );
          return;
        }

        res.writeHead(200, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "Set-Cookie": [
            `__Host-ricoz_session=${SESSION_TOKEN}; Path=/; SameSite=None; HttpOnly; Secure; Max-Age=43200`,
            `__Host-ricoz_csrf=${CSRF_TOKEN}; Path=/; SameSite=None; Secure; Max-Age=43200`,
          ],
        });
        res.end(
          JSON.stringify({
            data: { user: { id: "u-demo", email: "demo@ricoz.com" } },
            meta: { requestId: "req-auth-200" },
            error: null,
          }),
        );
        return;
      }

      if (req.url.startsWith("/api/v1/workspaces") && req.method === "POST") {
        if (
          origin !== FRONTEND_ORIGIN ||
          !cookie.includes(`__Host-ricoz_session=${SESSION_TOKEN}`) ||
          !cookie.includes(`__Host-ricoz_csrf=${CSRF_TOKEN}`) ||
          csrfHeader !== CSRF_TOKEN
        ) {
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              data: null,
              meta: { requestId: "req-csrf-403" },
              error: {
                code: "CSRF_VALIDATION_FAILED",
                message: "Request could not be validated.",
              },
            }),
          );
          return;
        }
        res.writeHead(201, {
          "Content-Type": "application/json",
          "X-Request-Id": "req-ws-201",
        });
        res.end(
          JSON.stringify({
            data: {
              workspace: { id: "ws-1", name: "Ricoz NeoBank", status: "active" },
              membership: { id: "m-1", role: "brokerage_admin", status: "active" },
            },
            meta: { requestId: "req-ws-201" },
            error: null,
          }),
        );
        return;
      }

      if (req.url === "/api/v1/auth/logout" && req.method === "POST") {
        res.writeHead(200, {
          "Content-Type": "application/json",
          "Set-Cookie": [
            "__Host-ricoz_session=; Path=/; SameSite=None; HttpOnly; Secure; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT",
            "__Host-ricoz_csrf=; Path=/; SameSite=None; Secure; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT",
          ],
        });
        res.end(
          JSON.stringify({
            data: { loggedOut: true },
            meta: { requestId: "req-logout-200" },
            error: null,
          }),
        );
        return;
      }

      if (req.url === "/api/v1/workspaces/ws-1/deals?page=2&status=qualified") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            data: { query: req.url, method: req.method, body: rawBody },
            meta: { requestId: "req-query-200" },
            error: null,
          }),
        );
        return;
      }

      res.writeHead(204);
      res.end();
    },
    async (targetBaseUrl) => {
      let cookieJar = [];

      const proxyFetch = async (url, init = {}) => {
        const headers = new Headers(init.headers);
        headers.set("Origin", FRONTEND_ORIGIN);
        if (cookieJar.length > 0) {
          headers.set(
            "Cookie",
            cookieJar.map((c) => c.split(";")[0]).join("; "),
          );
        }

        const req = new Request(url.toString(), {
          method: init.method || "GET",
          headers,
          body: init.body,
        });
        const res = await proxyApiRequest(req, { targetBaseUrl });
        const setCookies = res.headers.getSetCookie();
        if (setCookies.length > 0) {
          cookieJar = setCookies;
        }
        return res;
      };

      const client = createApiClient({
        baseUrl: FRONTEND_ORIGIN,
        fetchImpl: proxyFetch,
        csrfTokenReader: () => {
          const readable = cookieJar
            .filter((c) => !/;\s*HttpOnly\b/i.test(c))
            .map((c) => c.split(";")[0])
            .join("; ");
          return readCsrfToken(readable);
        },
      });
      const authApi = createAuthApi(client);

      // 1. Initial unauthenticated /auth/me -> 401
      await assert.rejects(authApi.getCurrentUser(), {
        status: 401,
        code: "AUTHENTICATION_REQUIRED",
      });

      // 2. Demo session via same-origin proxy sets both cookies safely
      await authApi.startDemoSession();
      assert.equal(cookieJar.length, 2);
      assert.match(
        cookieJar[0],
        /^__Host-ricoz_session=.*; Path=\/; SameSite=None; HttpOnly; Secure; Max-Age=43200$/,
      );
      assert.match(
        cookieJar[1],
        /^__Host-ricoz_csrf=.*; Path=\/; SameSite=None; Secure; Max-Age=43200$/,
      );
      assert.doesNotMatch(cookieJar[0], /Domain=/i);

      // 3. Follow-up /auth/me succeeds with forwarded session cookie
      const demoUser = await authApi.getCurrentUser();
      assert.deepEqual(demoUser, { id: "u-demo", email: "demo@ricoz.com" });

      // 4. Unsafe POST /workspaces attaches readable CSRF token and passes backend validation
      const created = await client.post("/workspaces?source=demo", {
        name: "Ricoz NeoBank",
      });
      assert.equal(created.workspace.name, "Ricoz NeoBank");

      // 5. Query parameters and PATCH/OPTIONS methods are preserved
      const queried = await client.request(
        "/workspaces/ws-1/deals?page=2&status=qualified",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: "Updated" }),
        },
      );
      assert.equal(queried.method, "PATCH");
      assert.equal(
        queried.query,
        "/api/v1/workspaces/ws-1/deals?page=2&status=qualified",
      );
      assert.equal(JSON.parse(queried.body).title, "Updated");

      // 6. Logout forwards both cookie-clearing Set-Cookie headers intact (including Expires with comma)
      await authApi.logout();
      assert.equal(cookieJar.length, 2);
      assert.match(cookieJar[0], /^__Host-ricoz_session=;.*Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT$/);
      assert.match(cookieJar[1], /^__Host-ricoz_csrf=;.*Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT$/);

      // 7. Normal login flow continues working through the proxy
      const loggedIn = await authApi.login({
        email: "demo@ricoz.com",
        password: "demo-password",
      });
      assert.deepEqual(loggedIn, { id: "u-demo", email: "demo@ricoz.com" });

      // 8. Disallowed Origin is NOT rewritten by proxy and is rejected by backend
      const evilRes = await proxyApiRequest(
        new Request(`${FRONTEND_ORIGIN}/api/v1/auth/demo`, {
          method: "POST",
          headers: {
            Origin: "https://evil.example",
            "Content-Type": "application/json",
          },
          body: "{}",
        }),
        { targetBaseUrl },
      );
      assert.equal(evilRes.status, 403);
      assert.equal((await evilRes.json()).error.code, "ORIGIN_NOT_ALLOWED");

      // 9. Upstream Host header was not pinned to frontend host
      assert.ok(seenRequests.every((r) => r.headers.host !== "ricoz-neobank.vercel.app"));
    },
  );
});
