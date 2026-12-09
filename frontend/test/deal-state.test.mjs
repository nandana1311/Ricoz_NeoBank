import assert from "node:assert/strict";
import test from "node:test";
import { getAvailableDealStatuses } from "../lib/deal-lifecycle.mjs";
import {
  dealListReducer,
  initialDealListState,
} from "../lib/deal-state.mjs";

const workspaceA = "507f1f77bcf86cd799439011";
const workspaceB = "507f1f77bcf86cd799439012";
const deal = {
  id: "507f1f77bcf86cd799439021",
  workspaceId: workspaceA,
  dealCode: "RZ-100",
  title: "Apartment sale",
  status: "prospecting",
};
const result = {
  deals: [deal],
  pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
};

test("tracks loading, populated, empty, and retryable error states", () => {
  let state = dealListReducer(initialDealListState, {
    type: "load-start",
    workspaceId: workspaceA,
    requestId: 1,
  });
  assert.equal(state.status, "loading");

  state = dealListReducer(state, {
    type: "load-success",
    workspaceId: workspaceA,
    requestId: 1,
    result,
  });
  assert.equal(state.status, "ready");
  assert.deepEqual(state.deals, [deal]);

  state = dealListReducer(state, {
    type: "load-start",
    workspaceId: workspaceA,
    requestId: 2,
  });
  state = dealListReducer(state, {
    type: "load-success",
    workspaceId: workspaceA,
    requestId: 2,
    result: {
      deals: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
    },
  });
  assert.equal(state.status, "ready");
  assert.deepEqual(state.deals, []);
  assert.equal(state.pagination.totalPages, 0);

  state = dealListReducer(state, {
    type: "load-start",
    workspaceId: workspaceA,
    requestId: 3,
  });
  state = dealListReducer(state, {
    type: "load-error",
    workspaceId: workspaceA,
    requestId: 3,
    message: "Deals are temporarily unavailable.",
  });
  assert.equal(state.status, "error");
  assert.equal(state.error, "Deals are temporarily unavailable.");
});

test("clears deals on workspace changes and ignores stale workspace or request results", () => {
  let state = dealListReducer(initialDealListState, {
    type: "load-start",
    workspaceId: workspaceA,
    requestId: 1,
  });
  state = dealListReducer(state, {
    type: "load-success",
    workspaceId: workspaceA,
    requestId: 1,
    result,
  });
  state = dealListReducer(state, {
    type: "load-start",
    workspaceId: workspaceB,
    requestId: 2,
  });

  assert.equal(state.workspaceId, workspaceB);
  assert.deepEqual(state.deals, []);
  assert.equal(state.pagination, null);
  assert.equal(state.status, "loading");

  const currentState = state;
  state = dealListReducer(state, {
    type: "load-success",
    workspaceId: workspaceA,
    requestId: 1,
    result,
  });
  assert.equal(state, currentState);

  state = dealListReducer(state, {
    type: "load-success",
    workspaceId: workspaceB,
    requestId: 2,
    result: {
      deals: [{ ...deal, workspaceId: workspaceB }],
      pagination: result.pagination,
    },
  });
  state = dealListReducer(state, {
    type: "load-start",
    workspaceId: workspaceB,
    requestId: 3,
  });
  const latestState = state;
  state = dealListReducer(state, {
    type: "load-success",
    workspaceId: workspaceB,
    requestId: 2,
    result,
  });
  assert.equal(state, latestState);
});

test("offers only backend transitions and hides archive when role lacks archive permission", () => {
  assert.deepEqual(
    getAvailableDealStatuses("prospecting", true),
    ["qualified", "lost", "archived"],
  );
  assert.deepEqual(
    getAvailableDealStatuses("prospecting", false),
    ["qualified", "lost"],
  );
  assert.deepEqual(
    getAvailableDealStatuses("closed", false),
    [],
  );
  assert.deepEqual(
    getAvailableDealStatuses("archived", true),
    [],
  );
});
