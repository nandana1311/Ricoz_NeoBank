import assert from "node:assert/strict";
import test from "node:test";
import { createApiClient } from "../lib/api-client.mjs";
import { createDealApi } from "../lib/deal-api.mjs";

const WORKSPACE_ID = "507f1f77bcf86cd799439011";
const OTHER_WORKSPACE_ID = "507f1f77bcf86cd799439099";
const DEAL_ID = "507f1f77bcf86cd799439021";
const csrfToken = "C".repeat(43);

function makeDeal(overrides = {}) {
  return {
    id: DEAL_ID,
    workspaceId: WORKSPACE_ID,
    dealCode: "RZ-100",
    title: "Central apartment sale",
    propertyReference: "Plot 44, Sector 12",
    propertyAddress: "Pune, Maharashtra",
    transactionType: "Sale",
    clientName: "Example Client",
    assignedAgentId: null,
    expectedCloseDate: "2027-04-15T00:00:00.000Z",
    closedAt: null,
    status: "prospecting",
    statusHistory: [
      {
        fromStatus: null,
        toStatus: "prospecting",
        changedBy: "507f1f77bcf86cd799439031",
        changedAt: "2026-12-01T10:00:00.000Z",
        reason: null,
      },
    ],
    archivedAt: null,
    archivedBy: null,
    source: "Referral",
    notes: "Follow up next week",
    createdBy: "507f1f77bcf86cd799439031",
    updatedBy: "507f1f77bcf86cd799439031",
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  };
}

function successResponse(data, status = 200) {
  return new Response(
    JSON.stringify({
      data,
      meta: { requestId: "request-deals" },
      error: null,
    }),
    {
      headers: { "Content-Type": "application/json" },
      status,
    },
  );
}

function dealApiFor(respond) {
  const requests = [];
  const client = createApiClient({
    baseUrl: "http://localhost:5000",
    csrfTokenReader: () => csrfToken,
    fetchImpl: async (url, options) => {
      requests.push({ url: url.href, options });
      return respond(url, options);
    },
  });
  return { api: createDealApi(client), requests };
}

test("lists deals with the backend query contract and workspace-scoped response mapping", async () => {
  const { api, requests } = dealApiFor(async () =>
    successResponse({
      deals: [makeDeal()],
      pagination: { page: 2, limit: 10, total: 14, totalPages: 2 },
    }),
  );

  const result = await api.listDeals(WORKSPACE_ID, {
    page: 2,
    limit: 10,
    status: "qualified",
    q: "Q&A",
  });
  const url = new URL(requests[0].url);

  assert.equal(url.pathname, `/api/v1/workspaces/${WORKSPACE_ID}/deals`);
  assert.equal(url.searchParams.get("page"), "2");
  assert.equal(url.searchParams.get("limit"), "10");
  assert.equal(url.searchParams.get("status"), "qualified");
  assert.equal(url.searchParams.get("q"), "Q&A");
  assert.equal(requests[0].options.cache, "no-store");
  assert.equal(requests[0].options.credentials, "include");
  assert.deepEqual(result.deals[0], makeDeal());
  assert.deepEqual(result.pagination, {
    page: 2,
    limit: 10,
    total: 14,
    totalPages: 2,
  });
});

test("creates, edits, and changes status using the existing credentialed CSRF client", async () => {
  const replies = [
    { deal: makeDeal() },
    { deal: makeDeal({ title: "Updated apartment sale" }) },
    { deal: makeDeal({ status: "qualified" }) },
  ];
  const { api, requests } = dealApiFor(async (_url, options) =>
    successResponse(
      replies.shift(),
      options.method === "POST" ? 201 : 200,
    ),
  );

  const input = {
    dealCode: "RZ-100",
    title: "Central apartment sale",
    propertyReference: "Plot 44, Sector 12",
  };
  await api.createDeal(WORKSPACE_ID, input);
  await api.updateDeal(WORKSPACE_ID, DEAL_ID, {
    title: "Updated apartment sale",
    notes: null,
  });
  await api.changeDealStatus(WORKSPACE_ID, DEAL_ID, "qualified");

  assert.deepEqual(
    requests.map(({ options }) => options.method),
    ["POST", "PATCH", "PATCH"],
  );
  assert.deepEqual(
    requests.map(({ url }) => new URL(url).pathname),
    [
      `/api/v1/workspaces/${WORKSPACE_ID}/deals`,
      `/api/v1/workspaces/${WORKSPACE_ID}/deals/${DEAL_ID}`,
      `/api/v1/workspaces/${WORKSPACE_ID}/deals/${DEAL_ID}/status`,
    ],
  );
  assert.deepEqual(JSON.parse(requests[0].options.body), input);
  assert.deepEqual(JSON.parse(requests[1].options.body), {
    title: "Updated apartment sale",
    notes: null,
  });
  assert.deepEqual(JSON.parse(requests[2].options.body), {
    status: "qualified",
  });
  for (const { options } of requests) {
    assert.equal(options.credentials, "include");
    assert.equal(options.headers.get("X-CSRF-Token"), csrfToken);
  }
});

test("forwards a Lost reason and returns it in status history", async () => {
  const reason = "Client selected another property";
  const lostDeal = makeDeal({
    status: "lost",
    statusHistory: [
      {
        fromStatus: "prospecting",
        toStatus: "lost",
        changedBy: "507f1f77bcf86cd799439031",
        changedAt: "2026-12-01T10:00:00.000Z",
        reason,
      },
    ],
  });
  const { api, requests } = dealApiFor(async () =>
    successResponse({ deal: lostDeal }),
  );

  const result = await api.changeDealStatus(
    WORKSPACE_ID,
    DEAL_ID,
    "lost",
    ` ${reason} `,
  );

  assert.deepEqual(JSON.parse(requests[0].options.body), {
    status: "lost",
    reason,
  });
  assert.equal(result.statusHistory[0].reason, reason);
});

test("keeps legacy status history readable and validates Lost reasons before sending", async () => {
  const legacyDeal = makeDeal({
    statusHistory: [
      {
        fromStatus: null,
        toStatus: "prospecting",
        changedBy: "507f1f77bcf86cd799439031",
        changedAt: "2026-12-01T10:00:00.000Z",
      },
    ],
  });
  const { api, requests } = dealApiFor(async () =>
    successResponse({ deal: legacyDeal }),
  );

  const result = await api.getDeal(WORKSPACE_ID, DEAL_ID);
  assert.equal(result.statusHistory[0].reason, null);
  await assert.rejects(
    api.changeDealStatus(WORKSPACE_ID, DEAL_ID, "lost"),
    TypeError,
  );
  await assert.rejects(
    api.changeDealStatus(WORKSPACE_ID, DEAL_ID, "lost", "   "),
    TypeError,
  );
  await assert.rejects(
    api.changeDealStatus(WORKSPACE_ID, DEAL_ID, "lost", 42),
    TypeError,
  );
  assert.equal(requests.length, 1);
});

test("loads one deal by ID and rejects records returned for another workspace", async () => {
  const { api } = dealApiFor(async () =>
    successResponse({ deal: makeDeal() }),
  );
  assert.deepEqual(await api.getDeal(WORKSPACE_ID, DEAL_ID), makeDeal());

  const wrongWorkspaceApi = dealApiFor(async () =>
    successResponse({
      deals: [makeDeal({ workspaceId: OTHER_WORKSPACE_ID })],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    }),
  ).api;
  await assert.rejects(
    wrongWorkspaceApi.listDeals(WORKSPACE_ID),
    { code: "INVALID_DEAL_RESPONSE" },
  );
});

test("rejects malformed backend deal and pagination shapes", async () => {
  const invalidDealApi = dealApiFor(async () =>
    successResponse({
      deals: [{ ...makeDeal(), status: "unknown" }],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    }),
  ).api;
  await assert.rejects(invalidDealApi.listDeals(WORKSPACE_ID), {
    code: "INVALID_DEAL_RESPONSE",
  });

  const invalidPaginationApi = dealApiFor(async () =>
    successResponse({
      deals: [],
      pagination: { page: 1, limit: 1000, total: 0, totalPages: 0 },
    }),
  ).api;
  await assert.rejects(invalidPaginationApi.listDeals(WORKSPACE_ID), {
    code: "INVALID_DEAL_RESPONSE",
  });
});
