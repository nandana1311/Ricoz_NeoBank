const assert = require('node:assert/strict');
const { once } = require('node:events');
const express = require('express');
const { test } = require('node:test');
const errorHandler = require('../src/middleware/error-handler');
const notFound = require('../src/middleware/not-found');
const requestId = require('../src/middleware/request-id');
const { WORKSPACE_ROLES } = require('../src/config/authorization');
const { createWorkspaceRouter } = require('../src/routes/v1/workspace.routes');

const USER_ID = '507f1f77bcf86cd799439011';
const WORKSPACE_ID = '507f191e810c19729de860ea';
const OTHER_WORKSPACE_ID = '507f191e810c19729de860eb';
const DEAL_ID = '507f1f77bcf86cd799439014';
const COMMISSION_ID = '507f1f77bcf86cd799439017';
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

function makeWorkspaceService({ role = WORKSPACE_ROLES.BROKERAGE_OWNER, active = true } = {}) {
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

function makeDealService() {
  return {
    async createDeal() {},
    async listDeals() {
      return { deals: [], pagination: {} };
    },
    async getDeal() {
      return {};
    },
    async updateDeal() {
      return {};
    },
    async changeDealStatus() {
      return {};
    },
  };
}

function makeCommissionService(calls = []) {
  return {
    async createCommission(tenant, dealId, input, requestId) {
      calls.push({ method: 'create', tenant, dealId, input, requestId });
      return { id: COMMISSION_ID, workspaceId: tenant.workspaceId };
    },
    async listCommissions(tenant, options) {
      calls.push({ method: 'list', tenant, options });
      return {
        commissions: [],
        pagination: {
          page: options.page,
          limit: options.limit,
          total: 0,
          totalPages: 0,
        },
      };
    },
    async getCommission(tenant, arrangementId) {
      calls.push({ method: 'get', tenant, arrangementId });
      return { id: arrangementId, workspaceId: tenant.workspaceId };
    },
    async listCommissionVersions(tenant, arrangementId, options) {
      calls.push({ method: 'versions', tenant, arrangementId, options });
      return { versions: [], pagination: { page: options.page, limit: options.limit } };
    },
    async amendCommission(tenant, arrangementId, input, requestId) {
      calls.push({ method: 'amend', tenant, arrangementId, input, requestId });
      return { id: arrangementId, workspaceId: tenant.workspaceId, version: 2 };
    },
    async confirmCommission(tenant, arrangementId, expectedVersion, requestId) {
      calls.push({ method: 'confirm', tenant, arrangementId, expectedVersion, requestId });
      return { id: arrangementId, workspaceId: tenant.workspaceId, status: 'confirmed' };
    },
  };
}

async function withServer(
  {
    workspaceService = makeWorkspaceService(),
    sessionService = makeSessionService(),
    commissionService = makeCommissionService(),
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
      dealService: makeDealService(),
      commissionService,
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

test('exposes create, list, detail, history, amendment and confirmation contracts', async () => {
  const calls = [];
  await withServer(
    { commissionService: makeCommissionService(calls) },
    async (baseUrl) => {
      const createResponse = await requestJson(
        baseUrl,
        `${WORKSPACE_ID}/deals/${DEAL_ID}/commissions`,
        {
          method: 'POST',
          body: {
            method: 'fixed',
            currency: 'INR',
            amount: '1250.00',
          },
        },
      );
      const created = await createResponse.json();
      assert.equal(createResponse.status, 201);
      assert.equal(created.error, null);
      assert.equal(created.data.commission.id, COMMISSION_ID);

      const listResponse = await requestJson(
        baseUrl,
        `${WORKSPACE_ID}/commissions?page=2&limit=5&status=provisional&method=percentage`,
      );
      const listed = await listResponse.json();
      assert.equal(listResponse.status, 200);
      assert.equal(listed.data.pagination.page, 2);
      assert.equal(calls.find((call) => call.method === 'list').options.method, 'percentage');

      assert.equal(
        (
          await requestJson(
            baseUrl,
            `${WORKSPACE_ID}/commissions/${COMMISSION_ID}`,
          )
        ).status,
        200,
      );
      assert.equal(
        (
          await requestJson(
            baseUrl,
            `${WORKSPACE_ID}/commissions/${COMMISSION_ID}/versions`,
          )
        ).status,
        200,
      );
      const invalidVersionFilter = await requestJson(
        baseUrl,
        `${WORKSPACE_ID}/commissions/${COMMISSION_ID}/versions?status=confirmed`,
      );
      assert.equal(invalidVersionFilter.status, 400);

      const amendResponse = await requestJson(
        baseUrl,
        `${WORKSPACE_ID}/commissions/${COMMISSION_ID}`,
        {
          method: 'PATCH',
          body: {
            method: 'fixed',
            currency: 'INR',
            amount: '1500.00',
            expectedVersion: 1,
            reason: 'Corrected terms',
          },
        },
      );
      assert.equal(amendResponse.status, 200);

      const confirmResponse = await requestJson(
        baseUrl,
        `${WORKSPACE_ID}/commissions/${COMMISSION_ID}/confirm`,
        { method: 'POST', body: { expectedVersion: 2 } },
      );
      assert.equal(confirmResponse.status, 200);
      assert.equal((await confirmResponse.json()).data.commission.status, 'confirmed');
      assert.ok(
        calls.every((call) => call.tenant.workspaceId === WORKSPACE_ID),
      );
      assert.equal(calls[0].input.workspaceId, undefined);
    },
  );
});

test('requires authentication, active membership, and commissions permissions', async () => {
  await withServer(
    {
      sessionService: makeSessionService({
        findValidSession: async () => null,
      }),
    },
    async (baseUrl) => {
      const response = await requestJson(
        baseUrl,
        `${WORKSPACE_ID}/commissions`,
      );
      assert.equal(response.status, 401);
    },
  );

  await withServer(
    { workspaceService: makeWorkspaceService({ active: false }) },
    async (baseUrl) => {
      const response = await requestJson(
        baseUrl,
        `${WORKSPACE_ID}/commissions`,
      );
      assert.equal(response.status, 403);
      assert.equal((await response.json()).error.code, 'WORKSPACE_ACCESS_DENIED');
    },
  );

  await withServer(
    { workspaceService: makeWorkspaceService({ role: WORKSPACE_ROLES.AGENT }) },
    async (baseUrl) => {
      const response = await requestJson(
        baseUrl,
        `${WORKSPACE_ID}/deals/${DEAL_ID}/commissions`,
        {
          method: 'POST',
          body: { method: 'fixed', currency: 'INR', amount: '100.00' },
        },
      );
      assert.equal(response.status, 403);
      assert.equal((await response.json()).error.code, 'FORBIDDEN');
    },
  );

  await withServer(
    {
      workspaceService: makeWorkspaceService({
        role: WORKSPACE_ROLES.FINANCE_OPERATIONS,
      }),
    },
    async (baseUrl) => {
      const response = await requestJson(
        baseUrl,
        `${WORKSPACE_ID}/commissions/${COMMISSION_ID}/confirm`,
        { method: 'POST', body: { expectedVersion: 1 } },
      );
      assert.equal(response.status, 403);
      assert.equal((await response.json()).error.code, 'FORBIDDEN');
    },
  );
});

test('requires CSRF for commission mutations and rejects invalid IDs and bodies', async () => {
  await withServer({}, async (baseUrl) => {
    const csrfFailure = await requestJson(
      baseUrl,
      `${WORKSPACE_ID}/deals/${DEAL_ID}/commissions`,
      {
        method: 'POST',
        headers: {
          Origin: FRONTEND_URL,
          Cookie: `ricoz_session_dev=${SESSION_SECRET}`,
        },
        body: { method: 'fixed', currency: 'INR', amount: '100.00' },
      },
    );
    assert.equal(csrfFailure.status, 403);
    assert.equal(
      (await csrfFailure.json()).error.code,
      'CSRF_VALIDATION_FAILED',
    );

    const invalidDeal = await requestJson(
      baseUrl,
      `${WORKSPACE_ID}/deals/not-an-id/commissions`,
      {
        method: 'POST',
        body: { method: 'fixed', currency: 'INR', amount: '100.00' },
      },
    );
    assert.equal(invalidDeal.status, 400);
    assert.equal((await invalidDeal.json()).error.code, 'INVALID_DEAL_ID');

    const unexpected = await requestJson(
      baseUrl,
      `${WORKSPACE_ID}/deals/${DEAL_ID}/commissions`,
      {
        method: 'POST',
        body: {
          method: 'fixed',
          currency: 'INR',
          amount: '100.00',
          workspaceId: OTHER_WORKSPACE_ID,
        },
      },
    );
    assert.equal(unexpected.status, 400);
    assert.equal(
      (await unexpected.json()).error.code,
      'INVALID_COMMISSION_REQUEST',
    );

    const badConfirm = await requestJson(
      baseUrl,
      `${WORKSPACE_ID}/commissions/${COMMISSION_ID}/confirm`,
      { method: 'POST', body: { expectedVersion: '1' } },
    );
    assert.equal(badConfirm.status, 400);
  });
});
