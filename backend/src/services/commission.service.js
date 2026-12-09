const mongoose = require('mongoose');
const CommissionArrangement = require('../models/commission-arrangement.model');
const Deal = require('../models/deal.model');
const Membership = require('../models/membership.model');
const ApiError = require('../utils/api-error');
const {
  CURRENCY,
  PERCENTAGE_FACTOR,
  calculatePercentageAmount,
  decimal128String,
  formatMoney,
  formatPercentage,
  parseMoney,
  parsePercentage,
} = require('../utils/commission-money');
const { isValidatedTenantContext } = require('../middleware/tenant-context');
const { objectIdToString, toObjectId } = require('../utils/mongo-id');
const {
  COMMISSION_STATUSES,
  canTransitionCommissionStatus,
  isCommissionStatus,
} = require('../config/commission-lifecycle');
const { recordAuditEvent } = require('./audit.service');

const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;
const MAX_OFFSET = 10000;
const MAX_SPLITS = 100;
const MAX_DESCRIPTION_LENGTH = 160;
const MAX_REASON_LENGTH = 1000;

const ERRORS = Object.freeze({
  INVALID_COMMISSION_ID: {
    statusCode: 400,
    code: 'INVALID_COMMISSION_ID',
    message: 'A valid commission ID is required.',
  },
  INVALID_DEAL_ID: {
    statusCode: 400,
    code: 'INVALID_DEAL_ID',
    message: 'A valid deal ID is required.',
  },
  INVALID_REQUEST: {
    statusCode: 400,
    code: 'INVALID_COMMISSION_REQUEST',
    message: 'Commission request is invalid.',
  },
  INVALID_CURRENCY: {
    statusCode: 400,
    code: 'INVALID_COMMISSION_CURRENCY',
    message: 'Commission currency is not supported.',
  },
  INVALID_PARTICIPANT: {
    statusCode: 400,
    code: 'INVALID_COMMISSION_PARTICIPANT',
    message: 'A split participant is not an active workspace member.',
  },
  INVALID_PAGINATION: {
    statusCode: 400,
    code: 'INVALID_PAGINATION',
    message: 'Pagination parameters are invalid.',
  },
  DEAL_NOT_FOUND: {
    statusCode: 404,
    code: 'DEAL_NOT_FOUND',
    message: 'Deal was not found.',
  },
  DEAL_NOT_ELIGIBLE: {
    statusCode: 409,
    code: 'COMMISSION_DEAL_NOT_ELIGIBLE',
    message: 'Commission terms cannot be created for this deal.',
  },
  COMMISSION_NOT_FOUND: {
    statusCode: 404,
    code: 'COMMISSION_NOT_FOUND',
    message: 'Commission arrangement was not found.',
  },
  COMMISSION_ALREADY_EXISTS: {
    statusCode: 409,
    code: 'COMMISSION_ALREADY_EXISTS',
    message: 'A commission arrangement already exists for this deal.',
  },
  VERSION_CONFLICT: {
    statusCode: 409,
    code: 'COMMISSION_VERSION_CONFLICT',
    message: 'The commission arrangement changed. Reload and retry.',
  },
  INVALID_TRANSITION: {
    statusCode: 409,
    code: 'INVALID_COMMISSION_TRANSITION',
    message: 'Commission status cannot be changed as requested.',
  },
  SPLIT_MISMATCH: {
    statusCode: 409,
    code: 'COMMISSION_SPLIT_TOTAL_MISMATCH',
    message: 'Commission splits must equal the commission total before confirmation.',
  },
  ROUNDING_REQUIRED: {
    statusCode: 400,
    code: 'COMMISSION_ROUNDING_REQUIRED',
    message: 'The percentage calculation does not produce an exact INR paise amount.',
  },
});

function apiError(definition) {
  return new ApiError(
    definition.statusCode,
    definition.code,
    definition.message,
  );
}

function invalidRequest() {
  return apiError(ERRORS.INVALID_REQUEST);
}

function requireText(value, maxLength) {
  if (
    typeof value !== 'string' ||
    value.trim().length === 0 ||
    value.trim().length > maxLength ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    throw invalidRequest();
  }
  return value.trim();
}

function validateRequestId(requestId) {
  if (
    typeof requestId !== 'string' ||
    requestId.trim().length === 0 ||
    requestId.length > 64
  ) {
    throw new TypeError('A request ID is required for commission mutations.');
  }
  return requestId;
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

function readMoney(value) {
  const units = parseMoney(value);
  if (units === null) {
    throw invalidRequest();
  }
  return units;
}

function readSplitPercentage(value) {
  const units = parsePercentage(value);
  if (units === null || units > 100n * PERCENTAGE_FACTOR) {
    throw invalidRequest();
  }
  return units;
}

function readTerms(input, additionalFields = []) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw invalidRequest();
  }
  const allowedFields = new Set([
    'method',
    'currency',
    'amount',
    'baseDescription',
    'baseAmount',
    'rate',
    'splitMethod',
    'splits',
    ...additionalFields,
  ]);
  if (Object.keys(input).some((field) => !allowedFields.has(field))) {
    throw invalidRequest();
  }

  if (input.currency !== CURRENCY) {
    throw apiError(ERRORS.INVALID_CURRENCY);
  }

  let amountUnits;
  let percentageBaseDescription = null;
  let percentageBaseAmountUnits = null;
  let percentageRateUnits = null;
  if (input.method === 'fixed') {
    if (
      !Object.hasOwn(input, 'amount') ||
      Object.hasOwn(input, 'baseDescription') ||
      Object.hasOwn(input, 'baseAmount') ||
      Object.hasOwn(input, 'rate')
    ) {
      throw invalidRequest();
    }
    amountUnits = readMoney(input.amount);
  } else if (input.method === 'percentage') {
    if (
      Object.hasOwn(input, 'amount') ||
      !Object.hasOwn(input, 'baseDescription') ||
      !Object.hasOwn(input, 'baseAmount') ||
      !Object.hasOwn(input, 'rate')
    ) {
      throw invalidRequest();
    }
    percentageBaseDescription = requireText(
      input.baseDescription,
      MAX_DESCRIPTION_LENGTH,
    );
    percentageBaseAmountUnits = readMoney(input.baseAmount);
    percentageRateUnits = parsePercentage(input.rate);
    if (percentageRateUnits === null) {
      throw invalidRequest();
    }
    amountUnits = calculatePercentageAmount(
      percentageBaseAmountUnits,
      percentageRateUnits,
    );
    if (amountUnits === null) {
      throw apiError(ERRORS.ROUNDING_REQUIRED);
    }
    if (parseMoney(formatMoney(amountUnits)) === null) {
      throw invalidRequest();
    }
  } else {
    throw invalidRequest();
  }

  const rawSplits = input.splits === undefined ? [] : input.splits;
  if (
    !Array.isArray(rawSplits) ||
    rawSplits.length > MAX_SPLITS ||
    (rawSplits.length === 0 &&
      input.splitMethod !== undefined &&
      input.splitMethod !== null) ||
    (rawSplits.length > 0 &&
      !['fixed_amount', 'percentage'].includes(input.splitMethod))
  ) {
    throw invalidRequest();
  }

  const seenUsers = new Set();
  const splits = rawSplits.map((split) => {
    if (!split || typeof split !== 'object' || Array.isArray(split)) {
      throw invalidRequest();
    }
    const expectedFields =
      input.splitMethod === 'fixed_amount'
        ? ['userId', 'amount']
        : ['userId', 'percentage'];
    if (
      Object.keys(split).length !== expectedFields.length ||
      Object.keys(split).some((field) => !expectedFields.includes(field))
    ) {
      throw invalidRequest();
    }

    const userId = toObjectId(split.userId);
    if (!userId || seenUsers.has(userId.toHexString())) {
      throw invalidRequest();
    }
    seenUsers.add(userId.toHexString());

    if (input.splitMethod === 'fixed_amount') {
      return { userId, amountUnits: readMoney(split.amount) };
    }
    return {
      userId,
      percentageUnits: readSplitPercentage(split.percentage),
    };
  });

  const splitMethod = splits.length > 0 ? input.splitMethod : null;
  return {
    amountUnits,
    currency: CURRENCY,
    method: input.method,
    percentageBaseDescription,
    percentageBaseAmountUnits,
    percentageRateUnits,
    splitMethod,
    splits,
  };
}

function decimal128(value) {
  return mongoose.Types.Decimal128.fromString(value);
}

function toStoredTerms(terms, memberships) {
  return {
    method: terms.method,
    amount: decimal128(formatMoney(terms.amountUnits)),
    currency: terms.currency,
    percentageBaseDescription: terms.percentageBaseDescription,
    percentageBaseAmount:
      terms.percentageBaseAmountUnits === null
        ? null
        : decimal128(formatMoney(terms.percentageBaseAmountUnits)),
    percentageRate:
      terms.percentageRateUnits === null
        ? null
        : decimal128(formatPercentage(terms.percentageRateUnits)),
    splitMethod: terms.splitMethod,
    splits: terms.splits.map((split) => {
      const membership = memberships.get(split.userId.toHexString());
      return {
        userId: split.userId,
        membershipId: toObjectId(membership._id || membership.id),
        ...(terms.splitMethod === 'fixed_amount'
          ? { amount: decimal128(formatMoney(split.amountUnits)) }
          : {
              percentage: decimal128(
                formatPercentage(split.percentageUnits),
              ),
            }),
      };
    }),
  };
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

function startTransaction(model, operation) {
  return (async () => {
    const session = await model.db.startSession();
    let result;
    try {
      await session.withTransaction(async () => {
        result = await operation(session);
      });
      if (result === undefined) {
        throw new Error('Commission transaction did not complete.');
      }
      return result;
    } finally {
      await session.endSession();
    }
  })();
}

function validDate(value) {
  return value instanceof Date && !Number.isNaN(value.getTime())
    ? value
    : null;
}

function optionalMoney(value) {
  return value === null || value === undefined
    ? null
    : decimal128String(value, formatMoney);
}

function optionalPercentage(value) {
  return value === null || value === undefined
    ? null
    : decimal128String(value, formatPercentage);
}

function toCommissionSummary(record) {
  if (!record || typeof record !== 'object') {
    throw new TypeError('A commission arrangement is required for serialization.');
  }
  const id = objectIdToString(record.arrangementId);
  const versionId = objectIdToString(record._id || record.id);
  const workspaceId = objectIdToString(record.workspaceId);
  const dealId = objectIdToString(record.dealId);
  if (!id || !versionId || !workspaceId || !dealId) {
    throw new TypeError('The commission record contains an invalid identifier.');
  }

  return {
    id,
    versionId,
    workspaceId,
    dealId,
    version: record.version,
    isCurrent: record.isCurrent,
    previousVersionId: objectIdToString(record.previousVersionId),
    supersededBy: objectIdToString(record.supersededBy),
    status: record.status,
    method: record.method,
    amount: decimal128String(record.amount, formatMoney),
    currency: record.currency,
    baseDescription: record.percentageBaseDescription || null,
    baseAmount: optionalMoney(record.percentageBaseAmount),
    rate: optionalPercentage(record.percentageRate),
    splitMethod: record.splitMethod || null,
    splits: (record.splits || []).map((split) => ({
      userId: objectIdToString(split.userId),
      membershipId: objectIdToString(split.membershipId),
      ...(record.splitMethod === 'fixed_amount'
        ? { amount: decimal128String(split.amount, formatMoney) }
        : {
            percentage: decimal128String(
              split.percentage,
              formatPercentage,
            ),
          }),
    })),
    amendmentReason: record.amendmentReason || null,
    confirmedAt: validDate(record.confirmedAt),
    confirmedBy: objectIdToString(record.confirmedBy),
    supersededAt: validDate(record.supersededAt),
    statusHistory: (record.statusHistory || []).map((entry) => ({
      fromStatus: entry.fromStatus || null,
      toStatus: entry.toStatus,
      changedBy: objectIdToString(entry.changedBy),
      changedAt: validDate(entry.changedAt),
    })),
    createdBy: objectIdToString(record.createdBy),
    updatedBy: objectIdToString(record.updatedBy),
    createdAt: validDate(record.createdAt),
    updatedAt: validDate(record.updatedAt),
  };
}

function auditSummary(commission) {
  return {
    dealId: commission.dealId,
    version: commission.version,
    status: commission.status,
    method: commission.method,
    amount: commission.amount,
    currency: commission.currency,
    splitCount: commission.splits.length,
  };
}

function parsePageOptions(options, extraFields = []) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw apiError(ERRORS.INVALID_PAGINATION);
  }
  const allowedFields = new Set(['page', 'limit', ...extraFields]);
  if (Object.keys(options).some((field) => !allowedFields.has(field))) {
    throw apiError(ERRORS.INVALID_PAGINATION);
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
    throw apiError(ERRORS.INVALID_PAGINATION);
  }
  return { page, limit };
}

function isDuplicateKeyError(error) {
  return Boolean(error && error.code === 11000);
}

function createCommissionService({
  commissionModel = CommissionArrangement,
  dealModel = Deal,
  membershipModel = Membership,
  audit = recordAuditEvent,
  clock = () => new Date(),
} = {}) {
  if (
    !commissionModel ||
    typeof commissionModel.create !== 'function' ||
    typeof commissionModel.find !== 'function' ||
    typeof commissionModel.findOne !== 'function' ||
    typeof commissionModel.findOneAndUpdate !== 'function' ||
    typeof commissionModel.countDocuments !== 'function' ||
    !commissionModel.db ||
    typeof commissionModel.db.startSession !== 'function'
  ) {
    throw new TypeError(
      'A commission model with query, mutation, count, and transaction support is required.',
    );
  }
  if (!dealModel || typeof dealModel.findOne !== 'function') {
    throw new TypeError('A deal model with workspace-scoped lookup is required.');
  }
  if (!membershipModel || typeof membershipModel.findOne !== 'function') {
    throw new TypeError('A membership model with active lookup is required.');
  }
  if (typeof audit !== 'function') {
    throw new TypeError('An audit service function is required.');
  }
  if (typeof clock !== 'function') {
    throw new TypeError('A commission service clock function is required.');
  }

  function getCurrentTime() {
    const now = clock();
    if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
      throw new TypeError('The commission service clock must return a valid Date.');
    }
    return now;
  }

  async function getDeal(workspaceId, dealId, session) {
    const deal = await asLean(
      dealModel.findOne({ _id: dealId, workspaceId }),
      session,
    );
    if (
      !deal ||
      objectIdToString(deal.workspaceId) !== workspaceId.toHexString()
    ) {
      throw apiError(ERRORS.DEAL_NOT_FOUND);
    }
    return deal;
  }

  async function resolveSplitMemberships(workspaceId, splits, session) {
    const memberships = new Map();
    for (const split of splits) {
      const membership = await asLean(
        membershipModel.findOne({
          workspaceId,
          userId: split.userId,
          status: 'active',
        }),
        session,
      );
      if (
        !membership ||
        membership.status !== 'active' ||
        objectIdToString(membership.workspaceId) !== workspaceId.toHexString() ||
        objectIdToString(membership.userId) !== split.userId.toHexString() ||
        !toObjectId(membership._id || membership.id)
      ) {
        throw apiError(ERRORS.INVALID_PARTICIPANT);
      }
      memberships.set(split.userId.toHexString(), membership);
    }
    return memberships;
  }

  function assertExpectedVersion(value) {
    if (!Number.isSafeInteger(value) || value < 1) {
      throw invalidRequest();
    }
    return value;
  }

  function readAmendmentInput(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw invalidRequest();
    }
    const expectedVersion = assertExpectedVersion(input.expectedVersion);
    const reason = requireText(input.reason, MAX_REASON_LENGTH);
    const terms = readTerms(input, ['expectedVersion', 'reason']);
    return { expectedVersion, reason, terms };
  }

  function buildDocument({
    arrangementId,
    dealId,
    workspaceId,
    actorId,
    terms,
    memberships,
    now,
    version,
    previousVersionId = null,
    amendmentReason = null,
  }) {
    const storedTerms = toStoredTerms(terms, memberships);
    return {
      ...(version === 1 ? { _id: arrangementId } : {}),
      ...storedTerms,
      workspaceId,
      dealId,
      arrangementId,
      version,
      isCurrent: true,
      previousVersionId,
      supersededBy: null,
      status: COMMISSION_STATUSES.PROVISIONAL,
      statusHistory: [
        {
          fromStatus: null,
          toStatus: COMMISSION_STATUSES.PROVISIONAL,
          changedBy: actorId,
          changedAt: now,
        },
      ],
      amendmentReason,
      supersededAt: null,
      confirmedAt: null,
      confirmedBy: null,
      createdBy: actorId,
      updatedBy: actorId,
    };
  }

  async function createCommission(tenantContext, dealId, input, requestId) {
    const { workspaceId, actorId } = getTenantScope(tenantContext);
    const id = toObjectId(dealId);
    if (!id) {
      throw apiError(ERRORS.INVALID_DEAL_ID);
    }
    const safeRequestId = validateRequestId(requestId);
    const terms = readTerms(input);
    const arrangementId = new mongoose.Types.ObjectId();
    const now = getCurrentTime();

    try {
      return await startTransaction(commissionModel, async (session) => {
        const deal = await getDeal(workspaceId, id, session);
        if (deal.status === 'archived') {
          throw apiError(ERRORS.DEAL_NOT_ELIGIBLE);
        }
        const existing = await asLean(
          commissionModel.findOne({
            workspaceId,
            dealId: id,
            version: 1,
          }),
          session,
        );
        if (existing) {
          throw apiError(ERRORS.COMMISSION_ALREADY_EXISTS);
        }

        const memberships = await resolveSplitMemberships(
          workspaceId,
          terms.splits,
          session,
        );
        const [createdRecord] = await commissionModel.create(
          [
            buildDocument({
              arrangementId,
              dealId: id,
              workspaceId,
              actorId,
              terms,
              memberships,
              now,
              version: 1,
            }),
          ],
          { session },
        );
        const commission = toCommissionSummary(createdRecord);
        await audit(
          {
            requestId: safeRequestId,
            actorId,
            workspaceId,
            action: 'commission.created',
            targetType: 'CommissionArrangement',
            targetId: commission.id,
            after: auditSummary(commission),
          },
          { session },
        );
        return commission;
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw apiError(ERRORS.COMMISSION_ALREADY_EXISTS);
      }
      throw error;
    }
  }

  async function listCommissions(tenantContext, options = {}) {
    const { workspaceId } = getTenantScope(tenantContext);
    const { page, limit } = parsePageOptions(options, [
      'status',
      'dealId',
      'method',
    ]);
    const filter = { workspaceId, isCurrent: true };
    if (options.status !== undefined) {
      if (
        !isCommissionStatus(options.status) ||
        options.status === COMMISSION_STATUSES.SUPERSEDED
      ) {
        throw invalidRequest();
      }
      filter.status = options.status;
    }
    if (options.dealId !== undefined) {
      filter.dealId = toObjectId(options.dealId);
      if (!filter.dealId) {
        throw apiError(ERRORS.INVALID_DEAL_ID);
      }
    }
    if (options.method !== undefined) {
      if (!['fixed', 'percentage'].includes(options.method)) {
        throw invalidRequest();
      }
      filter.method = options.method;
    }

    const offset = (page - 1) * limit;
    const [records, total] = await Promise.all([
      commissionModel
        .find(filter)
        .sort({ updatedAt: -1, _id: -1 })
        .skip(offset)
        .limit(limit)
        .lean(),
      commissionModel.countDocuments(filter),
    ]);
    if (!Array.isArray(records) || !Number.isInteger(total) || total < 0) {
      throw new TypeError('The commission query returned invalid data.');
    }

    return {
      commissions: records.map(toCommissionSummary),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async function getCurrentRecord(workspaceId, arrangementId, session) {
    const record = await asLean(
      commissionModel.findOne({
        workspaceId,
        arrangementId,
        isCurrent: true,
      }),
      session,
    );
    if (!record) {
      throw apiError(ERRORS.COMMISSION_NOT_FOUND);
    }
    return record;
  }

  async function getCommission(tenantContext, arrangementId) {
    const { workspaceId } = getTenantScope(tenantContext);
    const id = toObjectId(arrangementId);
    if (!id) {
      throw apiError(ERRORS.INVALID_COMMISSION_ID);
    }
    return toCommissionSummary(await getCurrentRecord(workspaceId, id));
  }

  async function listCommissionVersions(
    tenantContext,
    arrangementId,
    options = {},
  ) {
    const { workspaceId } = getTenantScope(tenantContext);
    const id = toObjectId(arrangementId);
    if (!id) {
      throw apiError(ERRORS.INVALID_COMMISSION_ID);
    }
    const { page, limit } = parsePageOptions(options);
    const exists = await commissionModel
      .findOne({ workspaceId, arrangementId: id })
      .lean();
    if (!exists) {
      throw apiError(ERRORS.COMMISSION_NOT_FOUND);
    }

    const filter = { workspaceId, arrangementId: id };
    const offset = (page - 1) * limit;
    const [records, total] = await Promise.all([
      commissionModel
        .find(filter)
        .sort({ version: -1, _id: -1 })
        .skip(offset)
        .limit(limit)
        .lean(),
      commissionModel.countDocuments(filter),
    ]);
    if (!Array.isArray(records) || !Number.isInteger(total) || total < 0) {
      throw new TypeError('The commission version query returned invalid data.');
    }
    return {
      versions: records.map(toCommissionSummary),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async function amendCommission(
    tenantContext,
    arrangementId,
    input,
    requestId,
  ) {
    const { workspaceId, actorId } = getTenantScope(tenantContext);
    const id = toObjectId(arrangementId);
    if (!id) {
      throw apiError(ERRORS.INVALID_COMMISSION_ID);
    }
    const safeRequestId = validateRequestId(requestId);
    const { expectedVersion, reason, terms } = readAmendmentInput(input);
    const newVersionId = new mongoose.Types.ObjectId();
    const now = getCurrentTime();

    try {
      return await startTransaction(commissionModel, async (session) => {
        const current = await getCurrentRecord(workspaceId, id, session);
        if (current.version !== expectedVersion) {
          throw apiError(ERRORS.VERSION_CONFLICT);
        }
        if (
          !canTransitionCommissionStatus(
            current.status,
            COMMISSION_STATUSES.SUPERSEDED,
          )
        ) {
          throw apiError(ERRORS.INVALID_TRANSITION);
        }
        const memberships = await resolveSplitMemberships(
          workspaceId,
          terms.splits,
          session,
        );
        const superseded = await asLean(
          commissionModel.findOneAndUpdate(
            {
              _id: current._id,
              workspaceId,
              arrangementId: id,
              version: expectedVersion,
              isCurrent: true,
              status: current.status,
            },
            {
              $set: {
                isCurrent: false,
                status: COMMISSION_STATUSES.SUPERSEDED,
                supersededBy: newVersionId,
                supersededAt: now,
                updatedBy: actorId,
              },
              $push: {
                statusHistory: {
                  fromStatus: current.status,
                  toStatus: COMMISSION_STATUSES.SUPERSEDED,
                  changedBy: actorId,
                  changedAt: now,
                },
              },
            },
            { new: true, runValidators: true, session },
          ),
          session,
        );
        if (!superseded) {
          throw apiError(ERRORS.VERSION_CONFLICT);
        }

        const [createdRecord] = await commissionModel.create(
          [
            buildDocument({
              arrangementId: id,
              dealId: current.dealId,
              workspaceId,
              actorId,
              terms,
              memberships,
              now,
              version: current.version + 1,
              previousVersionId: current._id,
              amendmentReason: reason,
            }),
          ],
          { session },
        );
        const commission = toCommissionSummary(createdRecord);
        const before = toCommissionSummary(current);
        await audit(
          {
            requestId: safeRequestId,
            actorId,
            workspaceId,
            action: 'commission.amended',
            targetType: 'CommissionArrangement',
            targetId: commission.id,
            reason,
            before: auditSummary(before),
            after: auditSummary(commission),
          },
          { session },
        );
        return commission;
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw apiError(ERRORS.VERSION_CONFLICT);
      }
      throw error;
    }
  }

  function validateSplitTotals(record) {
    if (!Array.isArray(record.splits) || record.splits.length === 0) {
      throw apiError(ERRORS.SPLIT_MISMATCH);
    }

    if (record.splitMethod === 'fixed_amount') {
      const total = record.splits.reduce((sum, split) => {
        const amount = parseMoney(split.amount && split.amount.toString());
        if (amount === null) {
          throw apiError(ERRORS.SPLIT_MISMATCH);
        }
        return sum + amount;
      }, 0n);
      const commissionAmount = parseMoney(record.amount.toString());
      if (commissionAmount === null || total !== commissionAmount) {
        throw apiError(ERRORS.SPLIT_MISMATCH);
      }
      return;
    }

    if (record.splitMethod === 'percentage') {
      const total = record.splits.reduce((sum, split) => {
        const percentage = parsePercentage(
          split.percentage && split.percentage.toString(),
        );
        if (percentage === null) {
          throw apiError(ERRORS.SPLIT_MISMATCH);
        }
        return sum + percentage;
      }, 0n);
      if (total !== 100n * PERCENTAGE_FACTOR) {
        throw apiError(ERRORS.SPLIT_MISMATCH);
      }
      return;
    }

    throw apiError(ERRORS.SPLIT_MISMATCH);
  }

  async function confirmCommission(
    tenantContext,
    arrangementId,
    expectedVersion,
    requestId,
  ) {
    const { workspaceId, actorId } = getTenantScope(tenantContext);
    const id = toObjectId(arrangementId);
    if (!id) {
      throw apiError(ERRORS.INVALID_COMMISSION_ID);
    }
    const version = assertExpectedVersion(expectedVersion);
    const safeRequestId = validateRequestId(requestId);
    const now = getCurrentTime();

    return startTransaction(commissionModel, async (session) => {
      const current = await getCurrentRecord(workspaceId, id, session);
      if (current.version !== version) {
        throw apiError(ERRORS.VERSION_CONFLICT);
      }
      if (
        !canTransitionCommissionStatus(
          current.status,
          COMMISSION_STATUSES.CONFIRMED,
        )
      ) {
        throw apiError(ERRORS.INVALID_TRANSITION);
      }
      validateSplitTotals(current);

      const splitParticipants = (current.splits || []).map((split) => ({
        userId: split.userId,
      }));
      const memberships = await resolveSplitMemberships(
        workspaceId,
        splitParticipants,
        session,
      );
      for (const split of current.splits) {
        const membership = memberships.get(
          objectIdToString(split.userId),
        );
        if (
          !membership ||
          objectIdToString(membership._id || membership.id) !==
            objectIdToString(split.membershipId)
        ) {
          throw apiError(ERRORS.INVALID_PARTICIPANT);
        }
      }

      const updatedRecord = await asLean(
        commissionModel.findOneAndUpdate(
          {
            _id: current._id,
            workspaceId,
            arrangementId: id,
            version,
            isCurrent: true,
            status: COMMISSION_STATUSES.PROVISIONAL,
          },
          {
            $set: {
              status: COMMISSION_STATUSES.CONFIRMED,
              confirmedAt: now,
              confirmedBy: actorId,
              updatedBy: actorId,
            },
            $push: {
              statusHistory: {
                fromStatus: COMMISSION_STATUSES.PROVISIONAL,
                toStatus: COMMISSION_STATUSES.CONFIRMED,
                changedBy: actorId,
                changedAt: now,
              },
            },
          },
          { new: true, runValidators: true, session },
        ),
        session,
      );
      if (!updatedRecord) {
        throw apiError(ERRORS.VERSION_CONFLICT);
      }

      const commission = toCommissionSummary(updatedRecord);
      await audit(
        {
          requestId: safeRequestId,
          actorId,
          workspaceId,
          action: 'commission.confirmed',
          targetType: 'CommissionArrangement',
          targetId: commission.id,
          before: {
            ...auditSummary(commission),
            status: COMMISSION_STATUSES.PROVISIONAL,
          },
          after: auditSummary(commission),
        },
        { session },
      );
      return commission;
    });
  }

  return {
    amendCommission,
    confirmCommission,
    createCommission,
    getCommission,
    listCommissionVersions,
    listCommissions,
  };
}

module.exports = {
  DEFAULT_PAGE,
  DEFAULT_PAGE_SIZE,
  MAX_OFFSET,
  MAX_PAGE_SIZE,
  createCommissionService,
  toCommissionSummary,
};
