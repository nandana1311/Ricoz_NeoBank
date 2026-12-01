const assert = require('node:assert/strict');
const { once } = require('node:events');
const express = require('express');
const { test } = require('node:test');
const errorHandler = require('../src/middleware/error-handler');
const notFound = require('../src/middleware/not-found');
const requestId = require('../src/middleware/request-id');
const ApiError = require('../src/utils/api-error');
const { WORKSPACE_ROLES } = require('../src/config/authorization');
const { createWorkspaceRouter } = require('../src/routes/v1/workspace.routes');

const USER_ID = '507f1f77bcf86cd799439011';
const WORKSPACE_ID = '507f191e810c19729de860ea';
const MEMBERSHIP_ID = '507f1f77bcf86cd799439012';
const SESSION_SECRET = 'S'.repeat(43);
const CSRF_TOKEN = 'C'.repeat(43);
const FRONTEND_URL = 'http://localhost:3000';

function makeSessionService({
  findValidSession = async () => ({
    user: {
      id: USER_ID,
      emailNormalized: 'agent@example.com',
    },
  }),
  verifySessionCsrf = async () => true,
} = {}) {
  return { findValidSession, verifySessionCsrf };
}

function makeWorkspaceService(overrides = {}) {
  return {
    async createWorkspace() {
      return {
        workspace: {
          id: WORKSPACE_ID,
          name: 'North Realty',
          status: 'active',
        },
        membership: {
          id: MEMBERSHIP_ID,
          role: WORKSPACE_ROLES.BROKERAGE_OWNER,
          status: 'active',
        },
      };
    },
    async listUserWorkspaces() {
      return [];
    },
    async getWorkspaceDetails() {
      return {
        id: WORKSPACE_ID,
        name: 'North Realty',
        status: 'active',
      };
    },
    async validateWorkspaceMembership(userId, workspaceId) {
      return {
        id: MEMBERSHIP_ID,
        userId,
        workspaceId,
        role: WORKSPACE_ROLES.BROKERAGE_OWNER,
        status: 'active',
      };
    },
    ...overrides,
  };
}

async function withServer(
  {
    workspaceService = makeWorkspaceService(),
    sessionService = makeSessionService(),
  } = {},
  run,
) {
  const app = express();
  app.use(requestId);
  app.use(express.json());
  app.use(
    '/api/v1/workspaces',
    createWorkspaceRouter({
      workspaceService,
      sessionService,
      frontendUrl: FRONTEND_URL,
      nodeEnv: 'development',
    }),
  );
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

function authenticatedHeaders() {
  return {
    Origin: FRONTEND_URL,
    Cookie: `ricoz_session_dev=${SESSION_SECRET}; ricoz_csrf_dev=${CSRF_TOKEN}`,
    'X-CSRF-Token': CSRF_TOKEN,
  };
}

async function postJson(baseUrl, body, headers = authenticatedHeaders()) {
  return fetch(`${baseUrl}/api/v1/workspaces`, {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

test('creates a workspace from the authenticated user and returns the standard envelope', async () => {
  const calls = [];
  const workspaceService = makeWorkspaceService({
    async createWorkspace(input) {
      calls.push(input);
      return {
        workspace: { id: WORKSPACE_ID, name: input.name, status: 'active' },
        membership: {
          id: MEMBERSHIP_ID,
          role: WORKSPACE_ROLES.BROKERAGE_OWNER,
          status: 'active',
        },
      };
    },
  });

  await withServer({ workspaceService }, async (baseUrl) => {
    const response = await postJson(baseUrl, { name: 'North Realty' });
    const result = await response.json();

    assert.equal(response.status, 201);
    assert.equal(response.headers.get('x-request-id'), result.meta.requestId);
    assert.equal(result.error, null);
    assert.equal(result.data.workspace.name, 'North Realty');
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], {
      userId: USER_ID,
      name: 'North Realty',
      requestId: result.meta.requestId,
    });
  });
});

test('requires a valid session and CSRF proof to create a workspace', async () => {
  let createCalls = 0;
  const workspaceService = makeWorkspaceService({
    async createWorkspace() {
      createCalls += 1;
    },
  });

  await withServer(
    {
      workspaceService,
      sessionService: makeSessionService({
        findValidSession: async () => null,
      }),
    },
    async (baseUrl) => {
      const noSession = await postJson(baseUrl, { name: 'North Realty' });
      assert.equal(noSession.status, 401);
      assert.equal((await noSession.json()).error.code, 'AUTHENTICATION_REQUIRED');
    },
  );

  await withServer({ workspaceService }, async (baseUrl) => {
    const noCsrf = await postJson(baseUrl, { name: 'North Realty' }, {
      Origin: FRONTEND_URL,
      Cookie: `ricoz_session_dev=${SESSION_SECRET}`,
    });
    assert.equal(noCsrf.status, 403);
    assert.equal((await noCsrf.json()).error.code, 'CSRF_VALIDATION_FAILED');

    const wrongOrigin = await postJson(baseUrl, { name: 'North Realty' }, {
      Origin: 'https://attacker.example',
      Cookie: `ricoz_session_dev=${SESSION_SECRET}; ricoz_csrf_dev=${CSRF_TOKEN}`,
      'X-CSRF-Token': CSRF_TOKEN,
    });
    assert.equal(wrongOrigin.status, 403);
    assert.equal((await wrongOrigin.json()).error.code, 'ORIGIN_NOT_ALLOWED');
  });

  assert.equal(createCalls, 0);
});

test('rejects malformed or unexpected workspace request fields', async () => {
  let createCalls = 0;
  const workspaceService = makeWorkspaceService({
    async createWorkspace() {
      createCalls += 1;
    },
  });

  await withServer({ workspaceService }, async (baseUrl) => {
    for (const body of [
      {},
      { name: 7 },
      { name: 'North Realty', userId: USER_ID },
      { name: 'North Realty', workspaceId: WORKSPACE_ID },
    ]) {
      const response = await postJson(baseUrl, body);
      const result = await response.json();
      assert.equal(response.status, 400);
      assert.deepEqual(result.error, {
        code: 'INVALID_REQUEST',
        message: 'Request body is invalid.',
      });
    }
  });

  assert.equal(createCalls, 0);
});

test('lists workspaces only for the authenticated user', async () => {
  const calls = [];
  const workspaceService = makeWorkspaceService({
    async listUserWorkspaces(userId) {
      calls.push(userId);
      return [{ workspace: { id: WORKSPACE_ID, name: 'North Realty' } }];
    },
  });

  await withServer({ workspaceService }, async (baseUrl) => {
    const response = await fetch(
      `${baseUrl}/api/v1/workspaces?userId=${'f'.repeat(24)}`,
      {
        headers: {
          Cookie: `ricoz_session_dev=${SESSION_SECRET}`,
        },
      },
    );
    const result = await response.json();

    assert.equal(response.status, 200);
    assert.equal(result.error, null);
    assert.equal(result.data.workspaces[0].workspace.name, 'North Realty');
    assert.deepEqual(calls, [USER_ID]);
  });
});

test('returns workspace details only after active membership validation', async () => {
  const calls = [];
  const workspaceService = makeWorkspaceService({
    async validateWorkspaceMembership(userId, workspaceId) {
      calls.push({ userId, workspaceId });
      return {
        id: MEMBERSHIP_ID,
        userId,
        workspaceId,
        role: WORKSPACE_ROLES.BROKERAGE_OWNER,
        status: 'active',
      };
    },
    async getWorkspaceDetails(workspaceId) {
      calls.push({ detailsWorkspaceId: workspaceId });
      return { id: workspaceId, name: 'North Realty', status: 'active' };
    },
  });

  await withServer({ workspaceService }, async (baseUrl) => {
    const response = await fetch(
      `${baseUrl}/api/v1/workspaces/${WORKSPACE_ID}`,
      {
        headers: {
          Cookie: `ricoz_session_dev=${SESSION_SECRET}`,
        },
      },
    );
    const result = await response.json();

    assert.equal(response.status, 200);
    assert.equal(result.error, null);
    assert.deepEqual(result.data.workspace, {
      id: WORKSPACE_ID,
      name: 'North Realty',
      status: 'active',
    });
    assert.deepEqual(calls, [
      { userId: USER_ID, workspaceId: WORKSPACE_ID },
      { detailsWorkspaceId: WORKSPACE_ID },
    ]);
  });
});

test('denies cross-workspace access and rejects malformed workspace IDs', async () => {
  let detailsCalls = 0;
  const workspaceService = makeWorkspaceService({
    async validateWorkspaceMembership() {
      return null;
    },
    async getWorkspaceDetails() {
      detailsCalls += 1;
      return { id: WORKSPACE_ID };
    },
  });

  await withServer({ workspaceService }, async (baseUrl) => {
    const denied = await fetch(
      `${baseUrl}/api/v1/workspaces/${WORKSPACE_ID}`,
      {
        headers: {
          Cookie: `ricoz_session_dev=${SESSION_SECRET}`,
        },
      },
    );
    assert.equal(denied.status, 403);
    assert.equal((await denied.json()).error.code, 'WORKSPACE_ACCESS_DENIED');

    const invalid = await fetch(
      `${baseUrl}/api/v1/workspaces/not-an-id`,
      {
        headers: {
          Cookie: `ricoz_session_dev=${SESSION_SECRET}`,
        },
      },
    );
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).error.code, 'INVALID_WORKSPACE_ID');
  });

  assert.equal(detailsCalls, 0);
});

test('returns safe standard errors when workspace services reject the request', async () => {
  const workspaceService = makeWorkspaceService({
    async listUserWorkspaces() {
      throw new ApiError(
        503,
        'WORKSPACE_UNAVAILABLE',
        'Workspace service is unavailable.',
      );
    },
  });

  await withServer({ workspaceService }, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/workspaces`, {
      headers: {
        Cookie: `ricoz_session_dev=${SESSION_SECRET}`,
      },
    });
    const result = await response.json();

    assert.equal(response.status, 503);
    assert.deepEqual(result, {
      data: null,
      meta: { requestId: result.meta.requestId },
      error: {
        code: 'WORKSPACE_UNAVAILABLE',
        message: 'Workspace service is unavailable.',
      },
    });
  });
});
