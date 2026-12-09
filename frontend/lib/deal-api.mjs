import { ApiClientError, apiClient } from "./api-client.mjs";
import { DEAL_STATUSES } from "./deal-lifecycle.mjs";

const DEAL_STATUS_SET = new Set(DEAL_STATUSES);
const MAX_LIMIT = 100;
const MAX_OFFSET = 10000;
const MAX_SEARCH_LENGTH = 100;
const MAX_STATUS_REASON_LENGTH = 1000;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNullableString(value) {
  return value === null || typeof value === "string";
}

function isNullableDate(value) {
  return (
    value === null ||
    (typeof value === "string" && !Number.isNaN(Date.parse(value)))
  );
}

function invalidResponse() {
  return new ApiClientError(
    "INVALID_DEAL_RESPONSE",
    "The server returned an invalid deal response.",
  );
}

function readStatusHistory(value) {
  if (!Array.isArray(value)) {
    throw invalidResponse();
  }

  return value.map((entry) => {
    if (
      !isRecord(entry) ||
      !(entry.fromStatus === null || DEAL_STATUS_SET.has(entry.fromStatus)) ||
      !DEAL_STATUS_SET.has(entry.toStatus) ||
      !isNullableString(entry.changedBy) ||
      !isNullableDate(entry.changedAt) ||
      !(entry.reason === undefined || isNullableString(entry.reason))
    ) {
      throw invalidResponse();
    }

    return {
      fromStatus: entry.fromStatus,
      toStatus: entry.toStatus,
      changedBy: entry.changedBy,
      changedAt: entry.changedAt,
      reason: entry.reason ?? null,
    };
  });
}

function readDeal(value) {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    value.id.length === 0 ||
    typeof value.workspaceId !== "string" ||
    value.workspaceId.length === 0 ||
    typeof value.dealCode !== "string" ||
    typeof value.title !== "string" ||
    !DEAL_STATUS_SET.has(value.status) ||
    !isNullableString(value.propertyReference) ||
    !isNullableString(value.propertyAddress) ||
    !isNullableString(value.transactionType) ||
    !isNullableString(value.clientName) ||
    !isNullableString(value.assignedAgentId) ||
    !isNullableDate(value.expectedCloseDate) ||
    !isNullableDate(value.closedAt) ||
    !isNullableDate(value.archivedAt) ||
    !isNullableString(value.archivedBy) ||
    !isNullableString(value.source) ||
    !isNullableString(value.notes) ||
    !isNullableString(value.createdBy) ||
    !isNullableString(value.updatedBy) ||
    !isNullableDate(value.createdAt) ||
    !isNullableDate(value.updatedAt)
  ) {
    throw invalidResponse();
  }

  return {
    id: value.id,
    workspaceId: value.workspaceId,
    dealCode: value.dealCode,
    title: value.title,
    propertyReference: value.propertyReference,
    propertyAddress: value.propertyAddress,
    transactionType: value.transactionType,
    clientName: value.clientName,
    assignedAgentId: value.assignedAgentId,
    expectedCloseDate: value.expectedCloseDate,
    closedAt: value.closedAt,
    status: value.status,
    statusHistory: readStatusHistory(value.statusHistory),
    archivedAt: value.archivedAt,
    archivedBy: value.archivedBy,
    source: value.source,
    notes: value.notes,
    createdBy: value.createdBy,
    updatedBy: value.updatedBy,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
}

function readPagination(value) {
  if (
    !isRecord(value) ||
    !Number.isInteger(value.page) ||
    value.page < 1 ||
    !Number.isInteger(value.limit) ||
    value.limit < 1 ||
    value.limit > MAX_LIMIT ||
    !Number.isInteger(value.total) ||
    value.total < 0 ||
    !Number.isInteger(value.totalPages) ||
    value.totalPages < 0
  ) {
    throw invalidResponse();
  }

  return {
    page: value.page,
    limit: value.limit,
    total: value.total,
    totalPages: value.totalPages,
  };
}

function requireIdentifier(value, name) {
  if (typeof value !== "string" || value.length === 0) {
    throw new TypeError(`A ${name} is required.`);
  }
  return encodeURIComponent(value);
}

function readListOptions(options = {}) {
  if (!isRecord(options)) {
    throw new TypeError("Deal list options must be an object.");
  }
  const { page = 1, limit = 20, status, q, assignedAgentId } = options;
  if (
    Object.keys(options).some(
      (key) => !["page", "limit", "status", "q", "assignedAgentId"].includes(key),
    ) ||
    !Number.isInteger(page) ||
    page < 1 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > MAX_LIMIT ||
    (page - 1) * limit > MAX_OFFSET ||
    (status !== undefined && !DEAL_STATUS_SET.has(status)) ||
    (q !== undefined &&
      (typeof q !== "string" ||
        q.trim().length === 0 ||
        q.trim().length > MAX_SEARCH_LENGTH)) ||
    (assignedAgentId !== undefined &&
      (typeof assignedAgentId !== "string" ||
        assignedAgentId.trim().length === 0))
  ) {
    throw new TypeError("Deal list options are invalid.");
  }

  const query = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (status !== undefined) {
    query.set("status", status);
  }
  if (q !== undefined) {
    query.set("q", q.trim());
  }
  if (assignedAgentId !== undefined) {
    query.set("assignedAgentId", assignedAgentId);
  }
  return query.toString();
}

function readDealEnvelope(data) {
  if (!isRecord(data) || !Object.hasOwn(data, "deal")) {
    throw invalidResponse();
  }
  return readDeal(data.deal);
}

function readWorkspaceDeal(value, workspaceId) {
  const deal = readDeal(value);
  if (deal.workspaceId !== workspaceId) {
    throw invalidResponse();
  }
  return deal;
}

/**
 * @param {typeof apiClient} client
 */
export function createDealApi(client = apiClient) {
  return {
    async listDeals(workspaceId, options = {}) {
      const workspace = requireIdentifier(workspaceId, "workspace ID");
      const query = readListOptions(options);
      const data = await client.request(
        `/workspaces/${workspace}/deals?${query}`,
        { cache: "no-store" },
      );
      if (!isRecord(data) || !Array.isArray(data.deals)) {
        throw invalidResponse();
      }

      return {
        deals: data.deals.map((deal) =>
          readWorkspaceDeal(deal, workspaceId),
        ),
        pagination: readPagination(data.pagination),
      };
    },

    async getDeal(workspaceId, dealId) {
      const workspace = requireIdentifier(workspaceId, "workspace ID");
      const deal = requireIdentifier(dealId, "deal ID");
      const data = await client.request(
        `/workspaces/${workspace}/deals/${deal}`,
        { cache: "no-store" },
      );
      return readWorkspaceDeal(readDealEnvelope(data), workspaceId);
    },

    async createDeal(workspaceId, input) {
      const workspace = requireIdentifier(workspaceId, "workspace ID");
      const data = await client.post(
        `/workspaces/${workspace}/deals`,
        input,
      );
      return readWorkspaceDeal(readDealEnvelope(data), workspaceId);
    },

    async updateDeal(workspaceId, dealId, input) {
      const workspace = requireIdentifier(workspaceId, "workspace ID");
      const deal = requireIdentifier(dealId, "deal ID");
      const data = await client.request(
        `/workspaces/${workspace}/deals/${deal}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        },
      );
      return readWorkspaceDeal(readDealEnvelope(data), workspaceId);
    },

    async changeDealStatus(workspaceId, dealId, status, reason) {
      const workspace = requireIdentifier(workspaceId, "workspace ID");
      const deal = requireIdentifier(dealId, "deal ID");
      if (!DEAL_STATUS_SET.has(status)) {
        throw new TypeError("A valid deal status is required.");
      }
      if (
        reason !== undefined &&
        (typeof reason !== "string" ||
          reason.trim().length === 0 ||
          reason.trim().length > MAX_STATUS_REASON_LENGTH)
      ) {
        throw new TypeError("A valid status reason is required.");
      }
      if (status === "lost" && reason === undefined) {
        throw new TypeError("A reason is required when marking a deal lost.");
      }
      const normalizedReason = reason === undefined ? undefined : reason.trim();
      const data = await client.request(
        `/workspaces/${workspace}/deals/${deal}/status`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status,
            ...(normalizedReason === undefined
              ? {}
              : { reason: normalizedReason }),
          }),
        },
      );
      return readWorkspaceDeal(readDealEnvelope(data), workspaceId);
    },
  };
}

export const dealApi = createDealApi();
