const assert = require('node:assert/strict');
const { once } = require('node:events');
const express = require('express');
const { test } = require('node:test');
const errorHandler = require('../src/middleware/error-handler');
const notFound = require('../src/middleware/not-found');
const requestId = require('../src/middleware/request-id');
const ApiError = require('../src/utils/api-error');
const { createAuthRouter } = require('../src/routes/v1/auth.routes');

const RAW_TOKEN = 'raw-email-verification-token';
const RESET_TOKEN = 'raw-password-reset-token';
const PASSWORD = 'new-user-password';
const SESSION_SECRET = 'S'.repeat(43);
const CSRF_TOKEN = 'C'.repeat(43);
const FRONTEND_URL = 'http://localhost:3000';
const PRODUCTION_FRONTEND_URL = 'https://frontend.example';

function makeServices({
  verifyEmailToken = async () => ({
    user: {
      id: 'user-123',
      emailVerifiedAt: new Date('2026-12-01T10:00:00.000Z'),
    },
  }),
  resetPassword = async () => ({ reset: true }),
  authenticateCredentials = async () => ({
    user: {
      id: 'user-123',
      emailNormalized: 'agent@example.com',
    },
  }),
  createSession = async () => ({
    sessionSecret: SESSION_SECRET,
    csrfToken: CSRF_TOKEN,
    session: {
      id: 'session-123',
      expiresAt: new Date(Date.now() + 12 * 60 * 60 * 1000),
    },
  }),
  findValidSession = async () => null,
  revokeSession = async () => false,
  verifySessionCsrf = async () => false,
  consumeRateLimit = async () => ({
    allowed: true,
    retryAfterSeconds: 30,
  }),
  recordAuditEvent = async () => undefined,
} = {}) {
  return {
    emailVerificationService: { verifyEmailToken },
    passwordResetService: { resetPassword },
    authenticationService: { authenticateCredentials },
    sessionService: {
      createSession,
      findValidSession,
      revokeSession,
      verifySessionCsrf,
    },
    rateLimitService: { consume: consumeRateLimit },
    auditService: { recordAuditEvent },
    frontendUrl: FRONTEND_URL,
    nodeEnv: 'development',
  };
}

async function withServer(services, run) {
  const app = express();
  app.use(requestId);
  app.use(express.json());
  app.use('/api/v1/auth', createAuthRouter(services));
  app.use(notFound);
  app.use(errorHandler);

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();

  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
    await once(server, 'close');
  }
}

async function postJson(baseUrl, path, body, origin = FRONTEND_URL) {
  return fetch(`${baseUrl}/api/v1/auth${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: origin,
    },
    body: JSON.stringify(body),
  });
}

function csrfHeaders() {
  return {
    Origin: FRONTEND_URL,
    Cookie: `ricoz_session_dev=${SESSION_SECRET}; ricoz_csrf_dev=${CSRF_TOKEN}`,
    'X-CSRF-Token': CSRF_TOKEN,
  };
}

test('verifies email through the existing service and returns the standard safe envelope', async () => {
  const calls = [];
  const services = makeServices({
    verifyEmailToken: async (token) => {
      calls.push(token);
      return {
        user: {
          id: 'user-123',
          emailVerifiedAt: new Date('2026-12-01T10:00:00.000Z'),
        },
      };
    },
  });

  await withServer(services, async (baseUrl) => {
    const response = await postJson(baseUrl, '/verify-email', {
      token: RAW_TOKEN,
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(calls, [RAW_TOKEN]);
    assert.deepEqual(body.data, {
      user: {
        id: 'user-123',
        emailVerifiedAt: '2026-12-01T10:00:00.000Z',
      },
    });
    assert.equal(body.error, null);
    assert.equal(body.meta.requestId, response.headers.get('x-request-id'));
    assert.doesNotMatch(JSON.stringify(body), /raw-email-verification-token|tokenHash/);
  });
});

test('resets password through the existing service without returning secrets', async () => {
  const calls = [];
  const services = makeServices({
    resetPassword: async (token, password) => {
      calls.push([token, password]);
      return { reset: true };
    },
  });

  await withServer(services, async (baseUrl) => {
    const response = await postJson(baseUrl, '/reset-password', {
      token: RESET_TOKEN,
      newPassword: PASSWORD,
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(calls, [[RESET_TOKEN, PASSWORD]]);
    assert.deepEqual(body.data, { reset: true });
    assert.equal(body.error, null);
    assert.equal(body.meta.requestId, response.headers.get('x-request-id'));
    assert.doesNotMatch(
      JSON.stringify(body),
      /raw-password-reset-token|new-user-password|tokenHash|passwordHash/,
    );
  });
});

test('rejects malformed or unexpected request bodies without calling services', async () => {
  let serviceCalls = 0;
  const services = makeServices({
    verifyEmailToken: async () => {
      serviceCalls += 1;
      return { user: { id: 'user-123' } };
    },
    resetPassword: async () => {
      serviceCalls += 1;
      return { reset: true };
    },
  });
  const invalidRequests = [
    ['/verify-email', []],
    ['/verify-email', {}],
    ['/verify-email', { token: 42 }],
    ['/verify-email', { token: RAW_TOKEN, extra: 'unexpected' }],
    ['/reset-password', { token: RESET_TOKEN }],
    ['/reset-password', { token: RESET_TOKEN, newPassword: 42 }],
    ['/reset-password', { token: RESET_TOKEN, newPassword: PASSWORD, extra: true }],
  ];

  await withServer(services, async (baseUrl) => {
    for (const [path, body] of invalidRequests) {
      const response = await postJson(baseUrl, path, body);
      const result = await response.json();

      assert.equal(response.status, 400);
      assert.deepEqual(result.data, null);
      assert.deepEqual(result.error, {
        code: 'INVALID_REQUEST',
        message: 'Request body is invalid.',
      });
      assert.equal(result.meta.requestId, response.headers.get('x-request-id'));
      assert.doesNotMatch(JSON.stringify(result), /raw-email-verification-token|raw-password-reset-token|new-user-password/);
    }

    const nullBodyResponse = await postJson(baseUrl, '/verify-email', null);
    const nullBodyResult = await nullBodyResponse.json();
    assert.equal(nullBodyResponse.status, 400);
    assert.deepEqual(nullBodyResult.error, {
      code: 'INVALID_JSON',
      message: 'Request body contains invalid JSON.',
    });
  });

  assert.equal(serviceCalls, 0);
});

test('returns generic service failures in the standard envelope', async () => {
  const services = makeServices({
    verifyEmailToken: async () => {
      throw new ApiError(
        400,
        'EMAIL_VERIFICATION_FAILED',
        'Email verification could not be completed.',
      );
    },
    resetPassword: async () => {
      throw new ApiError(
        400,
        'PASSWORD_RESET_FAILED',
        'Password reset could not be completed.',
      );
    },
  });

  await withServer(services, async (baseUrl) => {
    for (const [path, input, code, message] of [
      ['/verify-email', { token: RAW_TOKEN }, 'EMAIL_VERIFICATION_FAILED', 'Email verification could not be completed.'],
      ['/reset-password', { token: RESET_TOKEN, newPassword: PASSWORD }, 'PASSWORD_RESET_FAILED', 'Password reset could not be completed.'],
    ]) {
      const response = await postJson(baseUrl, path, input);
      const body = await response.json();

      assert.equal(response.status, 400);
      assert.equal(body.data, null);
      assert.deepEqual(body.error, { code, message });
      assert.equal(body.meta.requestId, response.headers.get('x-request-id'));
      assert.doesNotMatch(
        JSON.stringify(body),
        /raw-email-verification-token|raw-password-reset-token|new-user-password/,
      );
    }
  });
});

test('sanitizes unexpected service errors in API responses and logs', async () => {
  const sensitiveError = new Error(
    `Unexpected failure: ${RAW_TOKEN} ${PASSWORD}`,
  );
  const services = makeServices({
    verifyEmailToken: async () => {
      throw sensitiveError;
    },
  });
  const originalConsoleError = console.error;
  const loggedValues = [];

  console.error = (...values) => {
    loggedValues.push(values.map(String).join(' '));
  };

  try {
    await withServer(services, async (baseUrl) => {
      const response = await postJson(baseUrl, '/verify-email', {
        token: RAW_TOKEN,
      });
      const body = await response.json();

      assert.equal(response.status, 500);
      assert.deepEqual(body.data, null);
      assert.deepEqual(body.error, {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error.',
      });
      assert.doesNotMatch(
        JSON.stringify(body),
        /raw-email-verification-token|new-user-password|Unexpected failure/,
      );
    });
  } finally {
    console.error = originalConsoleError;
  }

  assert.doesNotMatch(
    loggedValues.join('\n'),
    /raw-email-verification-token|new-user-password|Unexpected failure/,
  );
});

test('keeps unsupported registration and password-request endpoints unavailable', async () => {
  await withServer(makeServices(), async (baseUrl) => {
    for (const path of ['/register', '/forgot-password']) {
      const response = await fetch(`${baseUrl}/api/v1/auth${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: FRONTEND_URL },
        body: '{}',
      });
      const body = await response.json();

      assert.equal(response.status, 404);
      assert.deepEqual(body.data, null);
      assert.equal(body.error.code, 'NOT_FOUND');
      assert.equal(body.meta.requestId, response.headers.get('x-request-id'));
    }

    const meResponse = await fetch(`${baseUrl}/api/v1/auth/me`);
    const meBody = await meResponse.json();
    assert.equal(meResponse.status, 401);
    assert.equal(meBody.error.code, 'AUTHENTICATION_REQUIRED');
  });
});

test('logs in through existing credential and session services without exposing secrets', async () => {
  const calls = {
    audit: [],
    credentials: [],
    createSession: [],
    limits: [],
  };
  const services = makeServices({
    authenticateCredentials: async (credentials) => {
      calls.credentials.push(credentials);
      return {
        user: { id: 'user-123', emailNormalized: 'agent@example.com' },
      };
    },
    createSession: async (userId, expiresAt) => {
      calls.createSession.push({ userId, expiresAt });
      return {
        sessionSecret: SESSION_SECRET,
        csrfToken: CSRF_TOKEN,
        session: { id: 'session-123', expiresAt },
      };
    },
    consumeRateLimit: async (...args) => {
      calls.limits.push(args);
      return { allowed: true, retryAfterSeconds: 30 };
    },
    recordAuditEvent: async (event) => {
      calls.audit.push(event);
    },
  });

  await withServer(services, async (baseUrl) => {
    const response = await postJson(baseUrl, '/login', {
      email: 'Agent@Example.com',
      password: PASSWORD,
    });
    const body = await response.json();
    const cookies = response.headers.getSetCookie();

    assert.equal(response.status, 200);
    assert.deepEqual(body.data, {
      user: { id: 'user-123', email: 'agent@example.com' },
    });
    assert.equal(body.error, null);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(calls.credentials, [
      { email: 'Agent@Example.com', password: PASSWORD },
    ]);
    assert.equal(calls.createSession[0].userId, 'user-123');
    assert.ok(
      calls.createSession[0].expiresAt.getTime() >=
        Date.now() + 12 * 60 * 60 * 1000 - 1000,
    );
    assert.ok(calls.limits.some(([scope]) => scope === 'login-ip'));
    assert.ok(calls.limits.some(([scope]) => scope === 'login-account'));
    assert.ok(
      calls.audit.some(
        (event) => event.action === 'auth.login_credentials_verified',
      ),
    );
    assert.doesNotMatch(
      JSON.stringify(calls.audit),
      /agent@example.com|new-user-password|S{10}|C{10}|tokenHash|passwordHash/,
    );
    assert.match(cookies[0], /^ricoz_session_dev=/);
    assert.match(cookies[0], /HttpOnly/);
    assert.match(cookies[0], /SameSite=Lax/);
    assert.match(cookies[0], /Path=\//);
    assert.doesNotMatch(cookies[0], /Secure|Domain=/);
    assert.match(cookies[1], /^ricoz_csrf_dev=/);
    assert.doesNotMatch(
      JSON.stringify(body),
      /S{10}|C{10}|tokenHash|csrfTokenHash|passwordHash|new-user-password/,
    );
  });
});

test('requires a trusted origin and valid body before login processing', async () => {
  let credentialCalls = 0;
  const services = makeServices({
    authenticateCredentials: async () => {
      credentialCalls += 1;
      return {
        user: { id: 'user-123', emailNormalized: 'agent@example.com' },
      };
    },
  });

  await withServer(services, async (baseUrl) => {
    const invalidOrigin = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ email: 'agent@example.com', password: PASSWORD }),
    });
    assert.equal(invalidOrigin.status, 403);
    assert.equal((await invalidOrigin.json()).error.code, 'ORIGIN_NOT_ALLOWED');

    const invalidBody = await postJson(baseUrl, '/login', {
      email: 'agent@example.com',
      password: 42,
    });
    assert.equal(invalidBody.status, 400);
    assert.equal((await invalidBody.json()).error.code, 'INVALID_REQUEST');
  });

  assert.equal(credentialCalls, 0);
});

test('returns the same generic login failure for unknown and incorrect credentials', async () => {
  const failures = [
    new ApiError(401, 'AUTHENTICATION_FAILED', 'Authentication failed.'),
    new ApiError(401, 'AUTHENTICATION_FAILED', 'Authentication failed.'),
  ];

  await withServer(
    makeServices({
      authenticateCredentials: async () => {
        throw failures.shift();
      },
    }),
    async (baseUrl) => {
      const responses = [];
      for (const email of ['missing@example.com', 'agent@example.com']) {
        const response = await postJson(baseUrl, '/login', {
          email,
          password: PASSWORD,
        });
        responses.push({
          status: response.status,
          body: await response.json(),
        });
      }

      assert.equal(responses[0].status, responses[1].status);
      assert.deepEqual(responses[0].body.data, responses[1].body.data);
      assert.deepEqual(responses[0].body.error, responses[1].body.error);
      assert.equal(responses[0].status, 401);
      assert.deepEqual(responses[0].body.error, {
        code: 'AUTHENTICATION_FAILED',
        message: 'Authentication failed.',
      });
    },
  );
});

test('fails closed with a generic retry response when rate limits are exceeded or unavailable', async () => {
  await withServer(
    makeServices({
      consumeRateLimit: async () => ({
        allowed: false,
        retryAfterSeconds: 42,
      }),
    }),
    async (baseUrl) => {
      const response = await postJson(baseUrl, '/login', {
        email: 'agent@example.com',
        password: PASSWORD,
      });
      const body = await response.json();

      assert.equal(response.status, 429);
      assert.equal(response.headers.get('retry-after'), '42');
      assert.deepEqual(body.error, {
        code: 'AUTH_RATE_LIMITED',
        message: 'Too many authentication attempts. Try again later.',
      });
    },
  );

  await withServer(
    makeServices({
      consumeRateLimit: async () => {
        throw new ApiError(
          503,
          'AUTH_RATE_LIMIT_UNAVAILABLE',
          'Authentication is temporarily unavailable.',
        );
      },
    }),
    async (baseUrl) => {
      const response = await postJson(baseUrl, '/login', {
        email: 'agent@example.com',
        password: PASSWORD,
      });
      assert.equal(response.status, 503);
      assert.equal(
        (await response.json()).error.code,
        'AUTH_RATE_LIMIT_UNAVAILABLE',
      );
    },
  );
});

test('rate limits password-reset attempts before invoking the reset service', async () => {
  const calls = { limits: [], resets: 0 };
  await withServer(
    makeServices({
      resetPassword: async () => {
        calls.resets += 1;
        return { reset: true };
      },
      consumeRateLimit: async (...args) => {
        calls.limits.push(args);
        return {
          allowed: calls.limits.at(-1)[0] !== 'password-reset-ip',
          retryAfterSeconds: 60,
        };
      },
    }),
    async (baseUrl) => {
      const response = await postJson(baseUrl, '/reset-password', {
        token: RESET_TOKEN,
        newPassword: PASSWORD,
      });

      assert.equal(response.status, 429);
      assert.equal((await response.json()).error.code, 'AUTH_RATE_LIMITED');
      assert.equal(response.headers.get('retry-after'), '60');
    },
  );
  assert.equal(calls.resets, 0);
  assert.deepEqual(
    calls.limits.map(([scope]) => scope),
    ['password-reset-ip'],
  );
});

test('returns only allowlisted current-user data and enforces server session validity', async () => {
  const sessionCalls = [];
  const services = makeServices({
    findValidSession: async (secret, options) => {
      sessionCalls.push({ secret, options });
      return {
        _id: 'session-id',
        tokenHash: 'secret-hash',
        csrfTokenHash: 'csrf-hash',
        expiresAt: new Date('2026-12-01T22:00:00.000Z'),
        user: {
          id: 'user-123',
          emailNormalized: 'agent@example.com',
          status: 'active',
          passwordHash: 'password-hash',
        },
      };
    },
  });

  await withServer(services, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Cookie: `ricoz_session_dev=${SESSION_SECRET}` },
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(body.data, {
      user: { id: 'user-123', email: 'agent@example.com' },
    });
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(sessionCalls[0].secret, SESSION_SECRET);
    assert.equal(sessionCalls[0].options.touch, true);
    assert.doesNotMatch(
      JSON.stringify(body),
      /session-id|secret-hash|csrf-hash|password-hash|status/,
    );
  });

  await withServer(
    makeServices({ findValidSession: async () => null }),
    async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/v1/auth/me`, {
        headers: { Cookie: `ricoz_session_dev=${SESSION_SECRET}` },
      });
      assert.equal(response.status, 401);
      assert.equal(
        (await response.json()).error.code,
        'AUTHENTICATION_REQUIRED',
      );
    },
  );
});

test('requires session-bound CSRF validation for logout and clears cookies idempotently', async () => {
  const calls = [];
  const services = makeServices({
    findValidSession: async () => ({ user: { id: 'user-123' } }),
    verifySessionCsrf: async (secret, token) => {
      calls.push(['csrf', secret, token]);
      return token === CSRF_TOKEN;
    },
    revokeSession: async (secret) => {
      calls.push(['revoke', secret]);
      return true;
    },
  });

  await withServer(services, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/auth/logout`, {
      method: 'POST',
      headers: csrfHeaders(),
    });
    const body = await response.json();
    const cookies = response.headers.getSetCookie();

    assert.equal(response.status, 200);
    assert.deepEqual(body.data, { loggedOut: true });
    assert.deepEqual(calls, [
      ['csrf', SESSION_SECRET, CSRF_TOKEN],
      ['revoke', SESSION_SECRET],
    ]);
    assert.match(cookies[0], /^ricoz_session_dev=;/);
    assert.match(cookies[0], /Max-Age=0/);
    assert.match(cookies[0], /HttpOnly/);
    assert.match(cookies[1], /^ricoz_csrf_dev=;/);
    assert.match(cookies[1], /Max-Age=0/);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  });
});

test('does not revoke on a CSRF failure and clears cookies when no valid session remains', async () => {
  let revoked = false;
  const activeServices = makeServices({
    findValidSession: async () => ({ user: { id: 'user-123' } }),
    verifySessionCsrf: async () => false,
    revokeSession: async () => {
      revoked = true;
      return true;
    },
  });

  await withServer(activeServices, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/auth/logout`, {
      method: 'POST',
      headers: csrfHeaders(),
    });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, 'CSRF_VALIDATION_FAILED');
  });
  assert.equal(revoked, false);

  await withServer(
    makeServices({ findValidSession: async () => null }),
    async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/v1/auth/logout`, {
        method: 'POST',
        headers: {
          Origin: FRONTEND_URL,
          Cookie: `ricoz_session_dev=${SESSION_SECRET}`,
        },
      });
      const cookies = response.headers.getSetCookie();
      assert.equal(response.status, 200);
      assert.match(cookies[0], /Max-Age=0/);
      assert.match(cookies[1], /Max-Age=0/);
    },
  );
});

test('rejects missing and mismatched CSRF cookies before session revocation', async () => {
  let csrfChecks = 0;
  let revocations = 0;
  const services = makeServices({
    findValidSession: async () => ({ user: { id: 'user-123' } }),
    verifySessionCsrf: async () => {
      csrfChecks += 1;
      return true;
    },
    revokeSession: async () => {
      revocations += 1;
      return true;
    },
  });

  await withServer(services, async (baseUrl) => {
    const invalidHeaders = [
      {
        Origin: FRONTEND_URL,
        Cookie: `ricoz_session_dev=${SESSION_SECRET}; ricoz_csrf_dev=${CSRF_TOKEN}`,
      },
      {
        ...csrfHeaders(),
        Cookie: `ricoz_session_dev=${SESSION_SECRET}; ricoz_csrf_dev=${'D'.repeat(43)}`,
      },
    ];

    for (const headers of invalidHeaders) {
      const response = await fetch(`${baseUrl}/api/v1/auth/logout`, {
        method: 'POST',
        headers,
      });
      assert.equal(response.status, 403);
      assert.equal(
        (await response.json()).error.code,
        'CSRF_VALIDATION_FAILED',
      );
    }
  });

  assert.equal(csrfChecks, 0);
  assert.equal(revocations, 0);
});

test('does not weaken secure cookies for a public HTTPS origin in development mode', async () => {
  const services = {
    ...makeServices(),
    nodeEnv: 'development',
    frontendUrl: PRODUCTION_FRONTEND_URL,
  };

  await withServer(services, async (baseUrl) => {
    const login = await postJson(
      baseUrl,
      '/login',
      { email: 'agent@example.com', password: PASSWORD },
      PRODUCTION_FRONTEND_URL,
    );
    const cookies = login.headers.getSetCookie();
    assert.match(cookies[0], /^__Host-ricoz_session=/);
    assert.match(cookies[0], /HttpOnly/);
    assert.match(cookies[0], /Secure/);
    assert.match(cookies[0], /SameSite=None/);
    assert.match(cookies[0], /Path=\//);
    assert.doesNotMatch(cookies[0], /Domain=/);
    assert.match(cookies[1], /^__Host-ricoz_csrf=/);
    assert.match(cookies[1], /Secure/);

    const logout = await fetch(`${baseUrl}/api/v1/auth/logout`, {
      method: 'POST',
    });
    assert.equal(logout.status, 403);
    assert.equal((await logout.json()).error.code, 'ORIGIN_NOT_ALLOWED');
  });
});

test('clears production cookies using the same secure host-only attributes', async () => {
  await withServer(
    {
      ...makeServices(),
      nodeEnv: 'production',
      frontendUrl: PRODUCTION_FRONTEND_URL,
    },
    async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/v1/auth/logout`, {
        method: 'POST',
        headers: {
          Origin: PRODUCTION_FRONTEND_URL,
          Cookie: '__Host-ricoz_session=malformed',
        },
      });
      const cookies = response.headers.getSetCookie();

      assert.equal(response.status, 200);
      assert.match(cookies[0], /^__Host-ricoz_session=;/);
      assert.match(cookies[0], /HttpOnly/);
      assert.match(cookies[0], /Secure/);
      assert.match(cookies[0], /SameSite=None/);
      assert.match(cookies[0], /Path=\//);
      assert.match(cookies[0], /Max-Age=0/);
      assert.doesNotMatch(cookies[0], /Domain=/);
      assert.match(cookies[1], /^__Host-ricoz_csrf=;/);
      assert.match(cookies[1], /Secure/);
      assert.match(cookies[1], /Max-Age=0/);
    },
  );
});


test("public demo endpoint issues a session only for a verified admin demo account", async () => {
  const demoUser = {
    _id: "demo-user-123",
    emailNormalized: "demo@example.com",
    status: "active",
    emailVerifiedAt: new Date("2026-12-01T10:00:00.000Z"),
  };
  const services = {
    ...makeServices(),
    frontendUrl: PRODUCTION_FRONTEND_URL,
    nodeEnv: "production",
    demoModeEnabled: true,
    demoUserEmail: "demo@example.com",
    userModel: {
      findOne: () => ({
        select: async () => demoUser,
      }),
    },
    membershipModel: {
      findOne: (filter) => ({
        select: async () =>
          filter.role === "brokerage_admin"
            ? { _id: "membership-123" }
            : null,
      }),
      countDocuments: async () => 1,
    },
  };

  await withServer(services, async (baseUrl) => {
    const response = await postJson(baseUrl, "/demo", {}, PRODUCTION_FRONTEND_URL);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.deepEqual(body.data, {
      user: { id: "demo-user-123", email: "demo@example.com" },
    });
    assert.match(response.headers.get("set-cookie") || "", /ricoz_session/);
  });
});

test("public demo endpoint is unavailable unless explicitly enabled in production", async () => {
  const services = {
    ...makeServices(),
    frontendUrl: PRODUCTION_FRONTEND_URL,
    nodeEnv: "production",
    demoModeEnabled: false,
    demoUserEmail: "demo@example.com",
    userModel: { findOne: () => ({ select: async () => null }) },
    membershipModel: { findOne: () => ({ select: async () => null }) },
  };

  await withServer(services, async (baseUrl) => {
    const response = await postJson(baseUrl, "/demo", {});
    assert.equal(response.status, 404);
  });
});

test("public demo endpoint rejects brokerage_owner and multi-membership demo accounts without issuing a session", async () => {
  const demoUser = {
    _id: "demo-user-123",
    emailNormalized: "demo@example.com",
    status: "active",
    emailVerifiedAt: new Date("2026-12-01T10:00:00.000Z"),
  };
  let sessionsCreated = 0;

  const ownerServices = {
    ...makeServices({
      createSession: async () => {
        sessionsCreated += 1;
        return { sessionSecret: SESSION_SECRET, csrfToken: CSRF_TOKEN };
      },
    }),
    frontendUrl: PRODUCTION_FRONTEND_URL,
    nodeEnv: "production",
    demoModeEnabled: true,
    demoUserEmail: "demo@example.com",
    userModel: {
      findOne: () => ({
        select: async () => demoUser,
      }),
    },
    membershipModel: {
      findOne: (filter) => ({
        select: async () =>
          filter.role === "brokerage_admin"
            ? null
            : { _id: "owner-membership-123" },
      }),
      countDocuments: async () => 1,
    },
  };

  await withServer(ownerServices, async (baseUrl) => {
    const response = await postJson(baseUrl, "/demo", {}, PRODUCTION_FRONTEND_URL);
    const body = await response.json();
    assert.equal(response.status, 503);
    assert.equal(body.error.code, "DEMO_NOT_CONFIGURED");
    assert.equal(response.headers.getSetCookie().length, 0);
  });

  const multiMembershipServices = {
    ...ownerServices,
    membershipModel: {
      findOne: (filter) => ({
        select: async () =>
          filter.role === "brokerage_admin"
            ? { _id: "admin-membership-123" }
            : null,
      }),
      countDocuments: async () => 2,
    },
  };

  await withServer(multiMembershipServices, async (baseUrl) => {
    const response = await postJson(baseUrl, "/demo", {}, PRODUCTION_FRONTEND_URL);
    const body = await response.json();
    assert.equal(response.status, 503);
    assert.equal(body.error.code, "DEMO_NOT_CONFIGURED");
    assert.equal(response.headers.getSetCookie().length, 0);
  });

  assert.equal(sessionsCreated, 0);
});
