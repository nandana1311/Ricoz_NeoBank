const Deal = require('../models/deal.model');
const Membership = require('../models/membership.model');
const ApiError = require('../utils/api-error');
const { isValidatedTenantContext } = require('../middleware/tenant-context');
const { WORKSPACE_ROLES } = require('../config/authorization');
const {
  DEAL_STATUSES,
  DEAL_STATUS_VALUES,
  canTransitionDealStatus,
  isDealStatus,
} = require('../config/deal-lifecycle');
const { objectIdToString, toObjectId } = require('../utils/mongo-id');
const { recordAuditEvent } = require('./audit.service');

const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;
const MAX_OFFSET = 10000;
const MAX_SEARCH_LENGTH = 100;
const MAX_STATUS_REASON_LENGTH = 1000;
const MUTABLE_FIELDS = Object.freeze([
  'title',
  'propertyReference',
  'propertyAddress',
  'transactionType',
  'clientName',
  'assignedAgentId',
  'expectedCloseDate',
  'source',
  'notes',
]);
const TEXT_FIELD_LIMITS = Object.freeze({
  dealCode: 50,
  title: 160,
  propertyReference: 100,
  propertyAddress: 500,
  transactionType: 80,
  clientName: 160,
  source: 100,
  notes: 4000,
});
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
const DEAL_NOT_FOUND = Object.freeze({
  statusCode: 404,
  code: 'DEAL_NOT_FOUND',
  message: 'Deal was not found.',
});
const INVALID_DEAL_ID = Object.freeze({
  statusCode: 400,
  code: 'INVALID_DEAL_ID',
  message: 'A valid deal ID is required.',
});
const INVALID_DEAL_REQUEST = Object.freeze({
  statusCode: 400,
  code: 'INVALID_DEAL_REQUEST',
  message: 'Deal request is invalid.',
});
const INVALID_DEAL_STATUS = Object.freeze({
  statusCode: 400,
  code: 'INVALID_DEAL_STATUS',
  message: 'Deal status is invalid.',
});
const INVALID_DEAL_LOSS_REASON = Object.freeze({
  statusCode: 400,
  code: 'INVALID_DEAL_LOSS_REASON',
  message: 'A valid reason is required when marking a deal lost.',
});
const INVALID_DEAL_TRANSITION = Object.freeze({
  statusCode: 409,
  code: 'INVALID_DEAL_STATUS_TRANSITION',
  message: 'Deal status cannot be changed to the requested value.',
});
const DEAL_UPDATE_CONFLICT = Object.freeze({
  statusCode: 409,
  code: 'DEAL_UPDATE_CONFLICT',
  message: 'The deal changed while this request was being processed.',
});
const DEAL_NOT_EDITABLE = Object.freeze({
  statusCode: 409,
  code: 'DEAL_NOT_EDITABLE',
  message: 'Archived deals cannot be edited.',
});
const DEAL_RECORD_SCOPE_DENIED = Object.freeze({
  statusCode: 403,
  code: 'DEAL_RECORD_SCOPE_DENIED',
  message: 'Agents may only assign deals to themselves.',
});
const DEAL_REFERENCE_CONFLICT = Object.freeze({
  statusCode: 409,
  code: 'DEAL_REFERENCE_CONFLICT',
  message: 'A deal with this reference already exists in the workspace.',
});

function apiError(definition) {
  return new ApiError(
    definition.statusCode,
    definition.code,
    definition.message,
  );
}

function getDealMutationScopeFilter(tenantContext, actorId) {
  if (tenantContext.role !== WORKSPACE_ROLES.AGENT) {
    return {};
  }

  return { assignedAgentId: { $in: [actorId, null] } };
}

function assertAgentAssignmentAllowed(
  tenantContext,
  actorId,
  assignedAgentId,
  { allowUnassigned = false } = {},
) {
  if (tenantContext.role !== WORKSPACE_ROLES.AGENT) {
    return;
  }

  if (!assignedAgentId && allowUnassigned) {
    return;
  }
  if (
    !assignedAgentId ||
    objectIdToString(assignedAgentId) !== objectIdToString(actorId)
  ) {
    throw apiError(DEAL_RECORD_SCOPE_DENIED);
  }
}

function invalidDealRequest() {
  return apiError(INVALID_DEAL_REQUEST);
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function readDate(value) {
  if (value === null) {
    return null;
  }
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 40 ||
    !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2}))?$/.test(
      value,
    )
  ) {
    throw invalidDealRequest();
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw invalidDealRequest();
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(value) && date.toISOString().slice(0, 10) !== value) {
    throw invalidDealRequest();
  }

  return date;
}

function normalizeText(fieldName, value, { optional = false } = {}) {
  if (value === null && optional) {
    return null;
  }
  if (typeof value !== 'string') {
    throw invalidDealRequest();
  }

  const normalized = value.trim();
  const maxLength = TEXT_FIELD_LIMITS[fieldName];
  if (
    normalized.length === 0 ||
    normalized.length > maxLength ||
    CONTROL_CHARACTERS.test(normalized) ||
    (fieldName === 'dealCode' && !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,49}$/.test(normalized))
  ) {
    throw invalidDealRequest();
  }

  return fieldName === 'dealCode' ? normalized.toUpperCase() : normalized;
}

function readStatusChangeReason(status, reason) {
  if (reason === undefined && status !== DEAL_STATUSES.LOST) {
    return undefined;
  }
  if (typeof reason !== 'string') {
    throw apiError(INVALID_DEAL_LOSS_REASON);
  }

  const normalized = reason.trim();
  if (
    normalized.length === 0 ||
    normalized.length > MAX_STATUS_REASON_LENGTH ||
    CONTROL_CHARACTERS.test(normalized)
  ) {
    throw apiError(INVALID_DEAL_LOSS_REASON);
  }
  return normalized;
}

function readCreateInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw invalidDealRequest();
  }
  const allowedFields = new Set([
    'dealCode',
    'title',
    'propertyReference',
    'propertyAddress',
    'transactionType',
    'clientName',
    'assignedAgentId',
    'expectedCloseDate',
    'source',
    'notes',
  ]);
  if (
    Object.keys(input).some((field) => !allowedFields.has(field)) ||
    !Object.hasOwn(input, 'dealCode') ||
    !Object.hasOwn(input, 'title')
  ) {
    throw invalidDealRequest();
  }

  const values = {
    dealCode: normalizeText('dealCode', input.dealCode),
    title: normalizeText('title', input.title),
  };
  for (const field of [
    'propertyAddress',
    'propertyReference',
    'transactionType',
    'clientName',
    'source',
    'notes',
  ]) {
    if (Object.hasOwn(input, field)) {
      values[field] = normalizeText(field, input[field], { optional: true });
    }
  }
  if (Object.hasOwn(input, 'assignedAgentId')) {
    values.assignedAgentId =
      input.assignedAgentId === null
        ? null
        : toObjectId(input.assignedAgentId);
    if (input.assignedAgentId !== null && !values.assignedAgentId) {
      throw invalidDealRequest();
    }
  }
  if (Object.hasOwn(input, 'expectedCloseDate')) {
    values.expectedCloseDate = readDate(input.expectedCloseDate);
  }

  return values;
}

function readUpdateInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw invalidDealRequest();
  }
  const fields = Object.keys(input);
  if (
    fields.length === 0 ||
    fields.some((field) => !MUTABLE_FIELDS.includes(field))
  ) {
    throw invalidDealRequest();
  }

  const values = {};
  for (const field of fields) {
    if (field === 'assignedAgentId') {
      values.assignedAgentId =
        input.assignedAgentId === null
          ? null
          : toObjectId(input.assignedAgentId);
      if (input.assignedAgentId !== null && !values.assignedAgentId) {
        throw invalidDealRequest();
      }
    } else if (field === 'expectedCloseDate') {
      values.expectedCloseDate = readDate(input.expectedCloseDate);
    } else {
      values[field] = normalizeText(field, input[field], {
        optional: true,
      });
    }
  }
  return values;
}

function getTenantScope(tenantContext) {
  if (!isValidatedTenantContext(tenantContext)) {
    throw new ApiError(
      403,
      'TENANT_CONTEXT_REQUIRED',
      'A valid workspace context is required.',
    );
  }

  const workspaceId = toObjectId(tenantContext.workspaceId);
  const actorId = toObjectId(tenantContext.userId);
  if (!workspaceId || !actorId) {
    throw new ApiError(
      403,
      'TENANT_CONTEXT_REQUIRED',
      'A valid workspace context is required.',
    );
  }

  return { workspaceId, actorId };
}

function validateRequestId(requestId) {
  if (
    typeof requestId !== 'string' ||
    requestId.trim().length === 0 ||
    requestId.length > 64
  ) {
    throw new TypeError('A request ID is required for deal mutations.');
  }
  return requestId;
}

function validDate(value) {
  return value instanceof Date && !Number.isNaN(value.getTime())
    ? value
    : null;
}

function toDealSummary(deal) {
  if (!deal || typeof deal !== 'object') {
    throw new TypeError('A deal record is required for serialization.');
  }

  const id = objectIdToString(deal._id || deal.id);
  const workspaceId = objectIdToString(deal.workspaceId);
  if (!id || !workspaceId) {
    throw new TypeError('The deal record contains an invalid identifier.');
  }

  return {
    id,
    workspaceId,
    dealCode: deal.dealCode,
    title: deal.title,
    propertyReference: deal.propertyReference || null,
    propertyAddress: deal.propertyAddress || null,
    transactionType: deal.transactionType || null,
    clientName: deal.clientName || null,
    assignedAgentId: objectIdToString(deal.assignedAgentId),
    expectedCloseDate: validDate(deal.expectedCloseDate),
    closedAt: validDate(deal.closedAt),
    status: deal.status,
    statusHistory: Array.isArray(deal.statusHistory)
      ? deal.statusHistory.map((entry) => ({
          fromStatus: entry.fromStatus || null,
          toStatus: entry.toStatus,
          changedBy: objectIdToString(entry.changedBy),
          changedAt: validDate(entry.changedAt),
          reason: typeof entry.reason === 'string' ? entry.reason : null,
        }))
      : [],
    archivedAt: validDate(deal.archivedAt),
    archivedBy: objectIdToString(deal.archivedBy),
    source: deal.source || null,
    notes: deal.notes || null,
    createdBy: objectIdToString(deal.createdBy),
    updatedBy: objectIdToString(deal.updatedBy),
    createdAt: validDate(deal.createdAt),
    updatedAt: validDate(deal.updatedAt),
  };
}

function isDuplicateKeyError(error) {
  return Boolean(error && error.code === 11000);
}

function applySession(query, session) {
  return session && query && typeof query.session === 'function'
    ? query.session(session)
    : query;
}

function asLean(query, session) {
  const sessionQuery = applySession(query, session);
  return sessionQuery && typeof sessionQuery.lean === 'function'
    ? sessionQuery.lean()
    : sessionQuery;
}

function startTransaction(dealModel, operation) {
  return (async () => {
    const session = await dealModel.db.startSession();
    let result;
    try {
      await session.withTransaction(async () => {
        result = await operation(session);
      });
      if (result === undefined) {
        throw new Error('Deal transaction did not complete.');
      }
      return result;
    } finally {
      await session.endSession();
    }
  })();
}

function createDealService({
  dealModel = Deal,
  membershipModel = Membership,
  audit = recordAuditEvent,
  clock = () => new Date(),
} = {}) {
  if (
    !dealModel ||
    typeof dealModel.create !== 'function' ||
    typeof dealModel.find !== 'function' ||
    typeof dealModel.findOne !== 'function' ||
    typeof dealModel.findOneAndUpdate !== 'function' ||
    typeof dealModel.countDocuments !== 'function' ||
    !dealModel.db ||
    typeof dealModel.db.startSession !== 'function'
  ) {
    throw new TypeError(
      'A deal model with query, mutation, count, and transaction support is required.',
    );
  }
  if (
    !membershipModel ||
    typeof membershipModel.findOne !== 'function'
  ) {
    throw new TypeError('A membership model with active lookup is required.');
  }
  if (typeof audit !== 'function') {
    throw new TypeError('An audit service function is required.');
  }
  if (typeof clock !== 'function') {
    throw new TypeError('A deal service clock function is required.');
  }

  async function validateAssignedAgent(workspaceId, assignedAgentId, session) {
    if (!assignedAgentId) {
      return;
    }
    const membership = await asLean(
      membershipModel.findOne({
        workspaceId,
        userId: assignedAgentId,
        status: 'active',
      }),
      session,
    );
    if (
      !membership ||
      membership.status !== 'active' ||
      objectIdToString(membership.workspaceId) !==
        workspaceId.toHexString() ||
      objectIdToString(membership.userId) !==
        assignedAgentId.toHexString()
    ) {
      throw invalidDealRequest();
    }
  }

  function getCurrentTime() {
    const now = clock();
    if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
      throw new TypeError('The deal service clock must return a valid Date.');
    }
    return now;
  }

  async function createDeal(tenantContext, input, requestId) {
    const { workspaceId, actorId } = getTenantScope(tenantContext);
    const safeRequestId = validateRequestId(requestId);
    const values = readCreateInput(input);
    const now = getCurrentTime();

    try {
      return await startTransaction(dealModel, async (session) => {
        assertAgentAssignmentAllowed(
          tenantContext,
          actorId,
          values.assignedAgentId,
          { allowUnassigned: true },
        );
        await validateAssignedAgent(
          workspaceId,
          values.assignedAgentId,
          session,
        );
        const [createdDeal] = await dealModel.create(
          [
            {
              ...values,
              workspaceId,
              status: DEAL_STATUSES.PROSPECTING,
              statusHistory: [
                {
                  fromStatus: null,
                  toStatus: DEAL_STATUSES.PROSPECTING,
                  changedBy: actorId,
                  changedAt: now,
                },
              ],
              createdBy: actorId,
              updatedBy: actorId,
            },
          ],
          { session },
        );
        const deal = toDealSummary(createdDeal);
        await audit(
          {
            requestId: safeRequestId,
            actorId,
            workspaceId,
            action: 'deal.created',
            targetType: 'Deal',
            targetId: deal.id,
            after: {
              dealCode: deal.dealCode,
              status: deal.status,
            },
          },
          { session },
        );
        return deal;
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw apiError(DEAL_REFERENCE_CONFLICT);
      }
      throw error;
    }
  }

  async function listDeals(tenantContext, options = {}) {
    const { workspaceId } = getTenantScope(tenantContext);
    if (!options || typeof options !== 'object' || Array.isArray(options)) {
      throw invalidDealRequest();
    }
    const page = options.page === undefined ? DEFAULT_PAGE : options.page;
    const limit =
      options.limit === undefined ? DEFAULT_PAGE_SIZE : options.limit;
    if (
      !Number.isInteger(page) ||
      page < 1 ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > MAX_PAGE_SIZE ||
      (page - 1) * limit > MAX_OFFSET
    ) {
      throw invalidDealRequest();
    }

    const filter = { workspaceId };
    if (options.status !== undefined) {
      if (!isDealStatus(options.status)) {
        throw apiError(INVALID_DEAL_STATUS);
      }
      filter.status = options.status;
    } else {
      filter.status = { $ne: DEAL_STATUSES.ARCHIVED };
    }
    if (options.q !== undefined) {
      if (
        typeof options.q !== 'string' ||
        options.q.trim().length === 0 ||
        options.q.trim().length > MAX_SEARCH_LENGTH ||
        CONTROL_CHARACTERS.test(options.q)
      ) {
        throw invalidDealRequest();
      }
      const search = new RegExp(escapeRegex(options.q.trim()), 'i');
      filter.$or = [
        { dealCode: search },
        { title: search },
        { propertyReference: search },
        { propertyAddress: search },
        { clientName: search },
      ];
    }
    if (options.assignedAgentId !== undefined) {
      const assignedAgentId = toObjectId(options.assignedAgentId);
      if (!assignedAgentId) {
        throw invalidDealRequest();
      }
      filter.assignedAgentId = assignedAgentId;
    }

    const offset = (page - 1) * limit;
    const [deals, total] = await Promise.all([
      dealModel
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(offset)
        .limit(limit)
        .lean(),
      dealModel.countDocuments(filter),
    ]);
    if (!Array.isArray(deals) || !Number.isInteger(total) || total < 0) {
      throw new TypeError('The deal query returned invalid data.');
    }

    return {
      deals: deals.map(toDealSummary),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async function getDeal(tenantContext, dealId) {
    const { workspaceId } = getTenantScope(tenantContext);
    const id = toObjectId(dealId);
    if (!id) {
      throw apiError(INVALID_DEAL_ID);
    }

    const deal = await dealModel
      .findOne({ _id: id, workspaceId })
      .lean();
    if (!deal) {
      throw apiError(DEAL_NOT_FOUND);
    }
    return toDealSummary(deal);
  }

  async function updateDeal(
    tenantContext,
    dealId,
    input,
    requestId,
  ) {
    const { workspaceId, actorId } = getTenantScope(tenantContext);
    const safeRequestId = validateRequestId(requestId);
    const id = toObjectId(dealId);
    if (!id) {
      throw apiError(INVALID_DEAL_ID);
    }
    const changes = readUpdateInput(input);
    if (Object.hasOwn(changes, 'assignedAgentId')) {
      assertAgentAssignmentAllowed(
        tenantContext,
        actorId,
        changes.assignedAgentId,
      );
    }
    const recordScopeFilter = getDealMutationScopeFilter(
      tenantContext,
      actorId,
    );

    return startTransaction(dealModel, async (session) => {
      if (Object.hasOwn(changes, 'assignedAgentId')) {
        await validateAssignedAgent(
          workspaceId,
          changes.assignedAgentId,
          session,
        );
      }
      const query = dealModel.findOne({
        _id: id,
        workspaceId,
        ...recordScopeFilter,
      });
      const beforeRecord = await asLean(query, session);
      if (!beforeRecord) {
        throw apiError(DEAL_NOT_FOUND);
      }
      if (beforeRecord.status === DEAL_STATUSES.ARCHIVED) {
        throw apiError(DEAL_NOT_EDITABLE);
      }

      const updatedRecord = await asLean(
        dealModel.findOneAndUpdate(
          {
            _id: id,
            workspaceId,
            ...recordScopeFilter,
            status: { $ne: DEAL_STATUSES.ARCHIVED },
            updatedAt: beforeRecord.updatedAt,
          },
          {
            $set: { ...changes, updatedBy: actorId },
          },
          { new: true, runValidators: true, session },
        ),
        session,
      );
      if (!updatedRecord) {
        throw apiError(DEAL_UPDATE_CONFLICT);
      }

      const before = toDealSummary(beforeRecord);
      const after = toDealSummary(updatedRecord);
      await audit(
        {
          requestId: safeRequestId,
          actorId,
          workspaceId,
          action: 'deal.updated',
          targetType: 'Deal',
          targetId: after.id,
          before: {
            status: before.status,
            changedFields: Object.keys(changes),
          },
          after: {
            status: after.status,
            changedFields: Object.keys(changes),
          },
        },
        { session },
      );
      return after;
    });
  }

  async function changeDealStatus(
    tenantContext,
    dealId,
    status,
    requestId,
    reason,
  ) {
    const { workspaceId, actorId } = getTenantScope(tenantContext);
    const recordScopeFilter = getDealMutationScopeFilter(
      tenantContext,
      actorId,
    );
    const safeRequestId = validateRequestId(requestId);
    const id = toObjectId(dealId);
    if (!id) {
      throw apiError(INVALID_DEAL_ID);
    }
    if (!isDealStatus(status)) {
      throw apiError(INVALID_DEAL_STATUS);
    }

    const now = getCurrentTime();
    return startTransaction(dealModel, async (session) => {
      const beforeRecord = await asLean(
        dealModel.findOne({
          _id: id,
          workspaceId,
          ...recordScopeFilter,
        }),
        session,
      );
      if (!beforeRecord) {
        throw apiError(DEAL_NOT_FOUND);
      }
      if (!canTransitionDealStatus(beforeRecord.status, status)) {
        throw apiError(INVALID_DEAL_TRANSITION);
      }
      const statusReason = readStatusChangeReason(status, reason);

      const set = {
        status,
        updatedBy: actorId,
      };
      if (status === DEAL_STATUSES.CLOSED) {
        set.closedAt = now;
      }
      if (status === DEAL_STATUSES.ARCHIVED) {
        set.archivedAt = now;
        set.archivedBy = actorId;
      }

      const updatedRecord = await asLean(
        dealModel.findOneAndUpdate(
          {
            _id: id,
            workspaceId,
            ...recordScopeFilter,
            status: beforeRecord.status,
            updatedAt: beforeRecord.updatedAt,
          },
          {
            $set: set,
            $push: {
              statusHistory: {
                fromStatus: beforeRecord.status,
                toStatus: status,
                changedBy: actorId,
                changedAt: now,
                ...(statusReason === undefined ? {} : { reason: statusReason }),
              },
            },
          },
          { new: true, runValidators: true, session },
        ),
        session,
      );
      if (!updatedRecord) {
        throw apiError(DEAL_UPDATE_CONFLICT);
      }

      const before = toDealSummary(beforeRecord);
      const after = toDealSummary(updatedRecord);
      await audit(
        {
          requestId: safeRequestId,
          actorId,
          workspaceId,
          action: 'deal.status_changed',
          targetType: 'Deal',
          targetId: after.id,
          before: { status: before.status },
          after: { status: after.status },
          ...(statusReason === undefined ? {} : { reason: statusReason }),
        },
        { session },
      );
      return after;
    });
  }

  return {
    changeDealStatus,
    createDeal,
    getDeal,
    listDeals,
    updateDeal,
  };
}

module.exports = {
  DEFAULT_PAGE,
  DEFAULT_PAGE_SIZE,
  MAX_OFFSET,
  MAX_PAGE_SIZE,
  MUTABLE_FIELDS,
  createDealService,
  toDealSummary,
};
