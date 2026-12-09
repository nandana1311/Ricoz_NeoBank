const assert = require('node:assert/strict');
const { once } = require('node:events');
const express = require('express');
const { test } = require('node:test');
const errorHandler = require('../src/middleware/error-handler');
const notFound = require('../src/middleware/not-found');
const requestId = require('../src/middleware/request-id');
const { DEAL_STATUSES } = require('../src/config/deal-lifecycle');
const { WORKSPACE_ROLES } = require('../src/config/authorization');
const { createWorkspaceRouter } = require('../src/routes/v1/workspace.routes');

const USER_ID = '507f1f77bcf86cd799439011';
const WORKSPACE_ID = '507f191e810c19729de860ea';
const OTHER_WORKSPACE_ID = '507f191e810c19729de860eb';
const MEMBERSHIP_ID = '507f1f77bcf86cd799439012';
const DEAL_ID = '507f1f77bcf86cd799439014';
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

function makeWorkspaceService({
  role = WORKSPACE_ROLES.BROKERAGE_OWNER,
  active = true,
} = {}) {
  return {
    async createWorkspace() {},
    async listUserWorkspaces() {
      return [];
    },
    async getWorkspaceDetails() {
      return {};
    },
    async validateWorkspaceMembership(userId, workspaceId) {
      if (!active || workspaceId === OTHER_WORKSPACE_ID) {
        return null;
      }
      return {
        id: MEMBERSHIP_ID,
        userId,
        workspaceId,
        role,
        status: 'active',
      };
    },
  };
}

function makeDealService(calls = []) {
  return {
    async createDeal(tenant, input, requestId) {
      calls.push({ method: 'create', tenant, input, requestId });
      return { id: DEAL_ID, workspaceId: tenant.workspaceId, ...input };
    },
    async listDeals(tenant, options) {
      calls.push({ method: 'list', tenant, options });
      return {
        deals: [],
        pagination: { page: options.page, limit: options.limit, total: 0, totalPages: 0 },
      };
    },
    async getDeal(tenant, dealId) {
      calls.push({ method: 'get', tenant, dealId });
      return { id: dealId, workspaceId: tenant.workspaceId };
    },
    async updateDeal(tenant, dealId, input, requestId) {
      calls.push({ method: 'update', tenant, dealId, input, requestId });
      return { id: dealId, workspaceId: tenant.workspaceId, ...input };
    },
    async changeDealStatus(tenant, dealId, status, requestId, reason) {
      calls.push({ method: 'status', tenant, dealId, status, requestId, reason });
      return { id: dealId, workspaceId: tenant.workspaceId, status };
    },
  };
}

async function withServer(
  {
    workspaceService = makeWorkspaceService(),
    sessionService = makeSessionService(),
    dealService = makeDealService(),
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
      dealService,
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

async function requestJson(baseUrl, path, {
  method = 'GET',
  body,
  headers = authenticatedHeaders(),
} = {}) {
  return fetch(`${baseUrl}/api/v1/workspaces/${path}`, {
    method,
    headers: {
      ...headers,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

test('creates, lists, reads, updates and changes status through scoped API routes', async () => {
  const calls = [];
  const dealService = makeDealService(calls);

  await withServer({ dealService }, async (baseUrl) => {
    const createdResponse = await requestJson(
      baseUrl,
      `${WORKSPACE_ID}/deals`,
      {
        method: 'POST',
        body: {
          dealCode: 'RZ-100',
          title: 'Central apartment sale',
          propertyReference: 'Plot 44, Sector 12',
        },
      },
    );
    const created = await createdResponse.json();
    assert.equal(createdResponse.status, 201);
    assert.equal(created.error, null);
    assert.equal(created.data.deal.title, 'Central apartment sale');

    const listResponse = await requestJson(
      baseUrl,
      `${WORKSPACE_ID}/deals?page=2&limit=5&status=qualified&q=office`,
    );
    const list = await listResponse.json();
    assert.equal(listResponse.status, 200);
    assert.equal(list.data.pagination.page, 2);
    assert.equal(calls.find((call) => call.method === 'list').options.status, 'qualified');

    const getResponse = await requestJson(
      baseUrl,
      `${WORKSPACE_ID}/deals/${DEAL_ID}`,
    );
    assert.equal(getResponse.status, 200);

    const updateResponse = await requestJson(
      baseUrl,
      `${WORKSPACE_ID}/deals/${DEAL_ID}`,
      {
        method: 'PATCH',
        body: { title: 'Updated sale title' },
      },
    );
    assert.equal(updateResponse.status, 200);

    const statusResponse = await requestJson(
      baseUrl,
      `${WORKSPACE_ID}/deals/${DEAL_ID}/status`,
      {
        method: 'PATCH',
        body: { status: DEAL_STATUSES.QUALIFIED },
      },
    );
    assert.equal(statusResponse.status, 200);
    assert.equal(calls.length, 5);
    assert.ok(
      calls.every((call) => call.tenant.workspaceId === WORKSPACE_ID),
    );
    assert.equal(calls[0].input.workspaceId, undefined);
  });
});

test('forwards a Lost-deal reason and rejects a non-string reason', async () => {
  const calls = [];
  const dealService = makeDealService(calls);

  await withServer({ dealService }, async (baseUrl) => {
    const reason = 'Client selected another property';
    const response = await requestJson(
      baseUrl,
      `${WORKSPACE_ID}/deals/${DEAL_ID}/status`,
      {
        method: 'PATCH',
        body: { status: DEAL_STATUSES.LOST, reason },
      },
    );
    assert.equal(response.status, 200);
    assert.equal(calls[0].status, DEAL_STATUSES.LOST);
    assert.equal(calls[0].reason, reason);

    const invalidResponse = await requestJson(
      baseUrl,
      `${WORKSPACE_ID}/deals/${DEAL_ID}/status`,
      {
        method: 'PATCH',
        body: { status: DEAL_STATUSES.LOST, reason: 42 },
      },
    );
    assert.equal(invalidResponse.status, 400);
    assert.equal(
      (await invalidResponse.json()).error.code,
      'INVALID_DEAL_REQUEST',
    );
  });
});

test('requires authentication, CSRF, active membership and deal permission', async () => {
  await withServer(
    {
      sessionService: makeSessionService({
        findValidSession: async () => null,
      }),
    },
    async (baseUrl) => {
      const response = await requestJson(
        baseUrl,
        `${WORKSPACE_ID}/deals`,
        { method: 'POST', body: { dealCode: 'RZ-100', title: 'Sale' } },
      );
      assert.equal(response.status, 401);
    },
  );

  await withServer(
    { workspaceService: makeWorkspaceService({ active: false }) },
    async (baseUrl) => {
      const response = await requestJson(
        baseUrl,
        `${WORKSPACE_ID}/deals`,
      );
      assert.equal(response.status, 403);
      assert.equal(
        (await response.json()).error.code,
        'WORKSPACE_ACCESS_DENIED',
      );
    },
  );

  await withServer(
    {
      workspaceService: makeWorkspaceService({
        role: WORKSPACE_ROLES.READ_ONLY_REVIEWER,
      }),
    },
    async (baseUrl) => {
      const response = await requestJson(
        baseUrl,
        `${WORKSPACE_ID}/deals`,
        { method: 'POST', body: { dealCode: 'RZ-100', title: 'Sale' } },
      );
      assert.equal(response.status, 403);
      assert.equal((await response.json()).error.code, 'FORBIDDEN');
    },
  );

  await withServer(
    {
      workspaceService: makeWorkspaceService({
        role: WORKSPACE_ROLES.AGENT,
      }),
    },
    async (baseUrl) => {
      const response = await requestJson(
        baseUrl,
        `${WORKSPACE_ID}/deals/${DEAL_ID}/status`,
        {
          method: 'PATCH',
          body: { status: DEAL_STATUSES.ARCHIVED },
        },
      );
      assert.equal(response.status, 403);
      assert.equal((await response.json()).error.code, 'FORBIDDEN');
    },
  );

  await withServer({}, async (baseUrl) => {
    const response = await requestJson(
      baseUrl,
      `${WORKSPACE_ID}/deals`,
      {
        method: 'POST',
        headers: { Origin: FRONTEND_URL, Cookie: `ricoz_session_dev=${SESSION_SECRET}` },
        body: { dealCode: 'RZ-100', title: 'Sale' },
      },
    );
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, 'CSRF_VALIDATION_FAILED');
  });
});

test('rejects invalid workspace IDs, bodies, deal IDs and list options', async () => {
  await withServer({}, async (baseUrl) => {
    const invalidWorkspace = await requestJson(baseUrl, 'invalid/deals');
    assert.equal(invalidWorkspace.status, 400);

    const invalidBody = await requestJson(
      baseUrl,
      `${WORKSPACE_ID}/deals`,
      {
        method: 'POST',
        body: {
          dealCode: 'RZ-100',
          title: 'Sale',
          workspaceId: OTHER_WORKSPACE_ID,
        },
      },
    );
    assert.equal(invalidBody.status, 400);

    const invalidId = await requestJson(
      baseUrl,
      `${WORKSPACE_ID}/deals/not-an-id`,
    );
    assert.equal(invalidId.status, 400);
    assert.equal(
      (await invalidId.json()).error.code,
      'INVALID_DEAL_ID',
    );

    const invalidListOptions = await requestJson(
      baseUrl,
      `${WORKSPACE_ID}/deals?page=0`,
    );
    assert.equal(invalidListOptions.status, 400);
    assert.equal(
      (await invalidListOptions.json()).error.code,
      'INVALID_PAGINATION',
    );
  });
});

test('forwards assignedAgentId filter and rejects invalid values', async () => {
  const calls = [];
  const dealService = makeDealService(calls);
  const agentId = '507f1f77bcf86cd799439013';

  await withServer({ dealService }, async (baseUrl) => {
    const response = await requestJson(
      baseUrl,
      `${WORKSPACE_ID}/deals?assignedAgentId=${agentId}`,
    );
    assert.equal(response.status, 200);
    const listCall = calls.find((call) => call.method === 'list');
    assert.equal(listCall.options.assignedAgentId, agentId);

    const invalidResponse = await requestJson(
      baseUrl,
      `${WORKSPACE_ID}/deals?assignedAgentId=not-an-id`,
    );
    assert.equal(invalidResponse.status, 400);
    assert.equal(
      (await invalidResponse.json()).error.code,
      'INVALID_PAGINATION',
    );
  });
});
