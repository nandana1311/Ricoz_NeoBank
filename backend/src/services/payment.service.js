const mongoose = require('mongoose');
const PaymentEvent = require('../models/payment-event.model');
const CommissionArrangement = require('../models/commission-arrangement.model');
const ApiError = require('../utils/api-error');
const { isValidatedTenantContext } = require('../middleware/tenant-context');
const { COMMISSION_STATUSES } = require('../config/commission-lifecycle');
const { objectIdToString, toObjectId } = require('../utils/mongo-id');
const {
  parseMoney,
  formatMoney,
  CURRENCY,
} = require('../utils/commission-money');
const { recordAuditEvent } = require('./audit.service');

const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;
const MAX_OFFSET = 10000;

const ERRORS = Object.freeze({
  INVALID_PAYMENT_ID: {
    statusCode: 400,
    code: 'INVALID_PAYMENT_ID',
    message: 'A valid payment ID is required.',
  },
  INVALID_COMMISSION_ID: {
    statusCode: 400,
    code: 'INVALID_COMMISSION_ID',
    message: 'A valid commission ID is required.',
  },
  INVALID_REQUEST: {
    statusCode: 400,
    code: 'INVALID_PAYMENT_REQUEST',
    message: 'Payment request is invalid.',
  },
  INVALID_PAGINATION: {
    statusCode: 400,
    code: 'INVALID_PAGINATION',
    message: 'Pagination parameters are invalid.',
  },
  COMMISSION_NOT_FOUND: {
    statusCode: 404,
    code: 'COMMISSION_NOT_FOUND',
    message: 'Commission arrangement was not found.',
  },
  PAYMENT_NOT_FOUND: {
    statusCode: 404,
    code: 'PAYMENT_NOT_FOUND',
    message: 'Payment event was not found.',
  },
  COMMISSION_NOT_CONFIRMED: {
    statusCode: 409,
    code: 'COMMISSION_NOT_CONFIRMED',
    message: 'Payments can only be recorded against confirmed commission arrangements.',
  },
  PAYMENT_EXCEEDS_OUTSTANDING: {
    statusCode: 409,
    code: 'PAYMENT_EXCEEDS_OUTSTANDING',
    message: 'Payment amount exceeds the outstanding commission amount.',
  },
  DUPLICATE_PAYMENT: {
    statusCode: 409,
    code: 'DUPLICATE_PAYMENT',
    message: 'A payment with this idempotency key has already been recorded.',
  },
  IDEMPOTENCY_KEY_CONFLICT: {
    statusCode: 409,
    code: 'IDEMPOTENCY_KEY_CONFLICT',
    message: 'Idempotency key already used with different payment details.',
  },
  CONCURRENT_PAYMENT_CONFLICT: {
    statusCode: 409,
    code: 'CONCURRENT_PAYMENT_CONFLICT',
    message: 'Concurrent payment modified the commission; please retry.',
  },
});

function apiError(definition) {
  return new ApiError(definition.statusCode, definition.code, definition.message);
}

function invalidRequest() {
  return apiError(ERRORS.INVALID_REQUEST);
}

function readMoney(value) {
  const units = parseMoney(value);
  if (units === null) {
    throw invalidRequest();
  }
  return units;
}

function validateRequestId(requestId) {
  if (
    typeof requestId !== 'string' ||
    requestId.trim().length === 0 ||
    requestId.length > 64
  ) {
    throw new TypeError('A request ID is required for payment mutations.');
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

function parsePageOptions(options) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw apiError(ERRORS.INVALID_PAGINATION);
  }
  const allowedFields = new Set(['page', 'limit']);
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

function toPaymentSummary(record) {
  if (!record || typeof record !== 'object') {
    throw new TypeError('A payment event is required for serialization.');
  }
  const id = objectIdToString(record._id);
  const workspaceId = objectIdToString(record.workspaceId);
  const arrangementId = objectIdToString(record.arrangementId);
  if (!id || !workspaceId || !arrangementId) {
    throw new TypeError('The payment record contains an invalid identifier.');
  }

  return {
    id,
    workspaceId,
    arrangementId,
    amount: record.amount.toString(),
    currency: record.currency,
    paidAt: record.paidAt,
    payerReference: record.payerReference,
    paymentMethodLabel: record.paymentMethodLabel,
    transactionReference: record.transactionReference,
    documentId: objectIdToString(record.documentId),
    eventType: record.eventType,
    correctionOfPaymentId: objectIdToString(record.correctionOfPaymentId),
    idempotencyKey: record.idempotencyKey,
    notes: record.notes,
    createdBy: objectIdToString(record.createdBy),
    createdAt: record.createdAt,
  };
}

async function getConfirmedCommission(workspaceId, arrangementId, session) {
  const id = toObjectId(arrangementId);
  if (!id) {
    throw apiError(ERRORS.INVALID_COMMISSION_ID);
  }

  const record = await asLean(
    CommissionArrangement.findOne({
      workspaceId,
      arrangementId: id,
      isCurrent: true,
    }),
    session,
  );

  if (!record) {
    throw apiError(ERRORS.COMMISSION_NOT_FOUND);
  }

  if (record.status !== COMMISSION_STATUSES.CONFIRMED) {
    throw apiError(ERRORS.COMMISSION_NOT_CONFIRMED);
  }

  return record;
}

async function calculateReceivedAmount(workspaceId, arrangementId, session) {
  const payments = await asLean(
    PaymentEvent.find({
      workspaceId,
      arrangementId,
      eventType: 'receipt',
    }),
    session,
  );

  if (!Array.isArray(payments)) {
    throw new TypeError('Payment query returned invalid data.');
  }

  let total = 0n;
  for (const payment of payments) {
    const amount = parseMoney(payment.amount.toString());
    if (amount !== null) {
      total += amount;
    }
  }
  return total;
}

async function calculateCorrectionAmount(workspaceId, arrangementId, session) {
  const corrections = await asLean(
    PaymentEvent.find({
      workspaceId,
      arrangementId,
      eventType: 'correction',
      correctionOfPaymentId: { $exists: true, $ne: null },
    }),
    session,
  );

  if (!Array.isArray(corrections)) {
    throw new TypeError('Correction query returned invalid data.');
  }

  let total = 0n;
  for (const correction of corrections) {
    const amount = parseMoney(correction.amount.toString());
    if (amount !== null) {
      total += amount;
    }
  }
  return total;
}

async function getOutstandingAmount(workspaceId, arrangementId, session) {
  const commission = await getConfirmedCommission(workspaceId, arrangementId, session);
  const expectedAmount = parseMoney(commission.amount.toString());
  if (expectedAmount === null) {
    throw new TypeError('Confirmed commission amount is invalid.');
  }

  const received = await calculateReceivedAmount(workspaceId, arrangementId, session);
  const corrections = await calculateCorrectionAmount(workspaceId, arrangementId, session);

  return expectedAmount - received + corrections;
}

function createPaymentService({
  paymentModel = PaymentEvent,
  commissionModel = CommissionArrangement,
  audit = recordAuditEvent,
  clock = () => new Date(),
} = {}) {
  if (
    !paymentModel ||
    typeof paymentModel.create !== 'function' ||
    typeof paymentModel.find !== 'function' ||
    typeof paymentModel.findOne !== 'function' ||
    typeof paymentModel.countDocuments !== 'function' ||
    !paymentModel.db ||
    typeof paymentModel.db.startSession !== 'function'
  ) {
    throw new TypeError(
      'A payment model with query, mutation, count, and transaction support is required.',
    );
  }
  if (!commissionModel || typeof commissionModel.findOne !== 'function') {
    throw new TypeError('A commission model with workspace-scoped lookup is required.');
  }
  if (typeof audit !== 'function') {
    throw new TypeError('An audit service function is required.');
  }
  if (typeof clock !== 'function') {
    throw new TypeError('A payment service clock function is required.');
  }

  function getCurrentTime() {
    const now = clock();
    if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
      throw new TypeError('The payment service clock must return a valid Date.');
    }
    return now;
  }

  async function recordPayment(tenantContext, arrangementId, input, requestId) {
    const { workspaceId, actorId } = getTenantScope(tenantContext);
    const safeRequestId = validateRequestId(requestId);

    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw invalidRequest();
    }

    const allowedFields = new Set([
      'amount',
      'paidAt',
      'payerReference',
      'paymentMethodLabel',
      'transactionReference',
      'documentId',
      'notes',
      'idempotencyKey',
    ]);
    const keys = Object.keys(input);
    if (keys.some((field) => !allowedFields.has(field))) {
      throw invalidRequest();
    }
    if (!Object.hasOwn(input, 'amount') || !Object.hasOwn(input, 'paidAt')) {
      throw invalidRequest();
    }

    const amountUnits = readMoney(input.amount);
    let paidAt;
    if (typeof input.paidAt === 'string') {
      const date = new Date(input.paidAt);
      if (Number.isNaN(date.getTime())) {
        throw invalidRequest();
      }
      paidAt = date;
    } else {
      throw invalidRequest();
    }

    const idempotencyKey = input.idempotencyKey;
    if (
      idempotencyKey !== undefined &&
      (typeof idempotencyKey !== 'string' || idempotencyKey.trim().length === 0)
    ) {
      throw invalidRequest();
    }

    const paymentDataForComparison = {
      amount: formatMoney(amountUnits),
      paidAt: paidAt.toISOString(),
      payerReference: input.payerReference || null,
      paymentMethodLabel: input.paymentMethodLabel || null,
      transactionReference: input.transactionReference || null,
      documentId: input.documentId || null,
      notes: input.notes || null,
    };

    // Retry loop for handling duplicate key races
    // Max 3 attempts to handle rare race where another transaction creates the payment
    // between our check and create
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await (async () => {
          const session = await paymentModel.db.startSession();
          try {
            return await session.withTransaction(async (txnSession) => {
              // 1. Acquire optimistic lock first by incrementing paymentVersion
              const commissionId = toObjectId(arrangementId);
              const updatedCommission = await commissionModel.findOneAndUpdate(
                { _id: commissionId, isCurrent: true },
                { $inc: { paymentVersion: 1 } },
                { session: txnSession, new: true },
              );
              if (!updatedCommission) {
                throw apiError(ERRORS.CONCURRENT_PAYMENT_CONFLICT);
              }

              // 2. Re-read commission and validate status after acquiring lock
              const commission = await getConfirmedCommission(workspaceId, arrangementId, txnSession);

              // 3. Calculate fresh outstanding inside the transaction
              const outstanding = await getOutstandingAmount(workspaceId, arrangementId, txnSession);
              if (amountUnits > outstanding) {
                throw apiError(ERRORS.PAYMENT_EXCEEDS_OUTSTANDING);
              }

              // 4. Check for existing payment with this idempotency key (if provided)
              if (idempotencyKey) {
                const existing = await paymentModel
                  .findOne({ workspaceId, arrangementId, idempotencyKey })
                  .session(txnSession)
                  .lean();
                if (existing) {
                  const existingPayload = {
                    amount: existing.amount.toString(),
                    paidAt: existing.paidAt.toISOString(),
                    payerReference: existing.payerReference,
                    paymentMethodLabel: existing.paymentMethodLabel,
                    transactionReference: existing.transactionReference,
                    documentId: objectIdToString(existing.documentId),
                    notes: existing.notes,
                  };
                  const fieldsMatch = Object.keys(paymentDataForComparison).every(
                    (key) => paymentDataForComparison[key] === existingPayload[key],
                  );
                  if (fieldsMatch) {
                    // Idempotent success: return existing payment
                    return toPaymentSummary(existing);
                  }
                  // Payload mismatch: conflict
                  throw apiError(ERRORS.IDEMPOTENCY_KEY_CONFLICT);
                }
              }

              // 5. Create new payment
              const now = getCurrentTime();
              const paymentData = {
                workspaceId,
                arrangementId,
                amount: mongoose.Types.Decimal128.fromString(formatMoney(amountUnits)),
                currency: CURRENCY,
                paidAt,
                payerReference: input.payerReference || null,
                paymentMethodLabel: input.paymentMethodLabel || null,
                transactionReference: input.transactionReference || null,
                documentId: toObjectId(input.documentId),
                eventType: 'receipt',
                idempotencyKey: idempotencyKey || null,
                notes: input.notes || null,
                createdBy: actorId,
                createdAt: now,
              };

              let createdRecord;
              try {
                [createdRecord] = await paymentModel.create([paymentData], { session: txnSession });
              } catch (createError) {
                if (isDuplicateKeyError(createError) && idempotencyKey) {
                  // Rare race: another transaction created the payment between our check and create
                  // Abort this transaction and retry the whole operation
                  throw createError;
                }
                throw createError;
              }
              const payment = toPaymentSummary(createdRecord);

              await audit(
                {
                  requestId: safeRequestId,
                  actorId,
                  workspaceId,
                  action: 'payment.recorded',
                  targetType: 'PaymentEvent',
                  targetId: payment.id,
                  after: {
                    amount: payment.amount,
                    currency: payment.currency,
                    paidAt: payment.paidAt,
                    arrangementId: payment.arrangementId,
                  },
                },
                { session: txnSession },
              );

              return payment;
            });
          } finally {
            await session.endSession();
          }
        })();
      } catch (error) {
        if (isDuplicateKeyError(error) && idempotencyKey && attempt < 2) {
          // Retry the whole operation - another transaction beat us
          continue;
        }
        if (isDuplicateKeyError(error)) {
          throw apiError(ERRORS.DUPLICATE_PAYMENT);
        }
        throw error;
      }
    }
    // Should not reach here
    throw apiError(ERRORS.DUPLICATE_PAYMENT);
  }

  async function listPayments(tenantContext, arrangementId, options = {}) {
    const { workspaceId } = getTenantScope(tenantContext);
    const id = toObjectId(arrangementId);
    if (!id) {
      throw apiError(ERRORS.INVALID_COMMISSION_ID);
    }
    const { page, limit } = parsePageOptions(options);

    const commissionExists = await commissionModel
      .findOne({ workspaceId, arrangementId: id })
      .lean();
    if (!commissionExists) {
      throw apiError(ERRORS.COMMISSION_NOT_FOUND);
    }

    const filter = { workspaceId, arrangementId: id };
    const offset = (page - 1) * limit;
    const [records, total] = await Promise.all([
      paymentModel
        .find(filter)
        .sort({ paidAt: -1, createdAt: -1, _id: -1 })
        .skip(offset)
        .limit(limit)
        .lean(),
      paymentModel.countDocuments(filter),
    ]);

    if (!Array.isArray(records) || !Number.isInteger(total) || total < 0) {
      throw new TypeError('The payment query returned invalid data.');
    }

    return {
      payments: records.map(toPaymentSummary),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async function getOutstanding(tenantContext, arrangementId) {
    const { workspaceId } = getTenantScope(tenantContext);
    const commission = await getConfirmedCommission(workspaceId, arrangementId);
    const confirmedAmount = parseMoney(commission.amount.toString());
    if (confirmedAmount === null) {
      throw new TypeError('Confirmed commission amount is invalid.');
    }

    const received = await calculateReceivedAmount(workspaceId, arrangementId);
    const corrections = await calculateCorrectionAmount(workspaceId, arrangementId);

    const outstandingUnits = confirmedAmount - received + corrections;

    return {
      outstanding: formatMoney(outstandingUnits),
      confirmed: formatMoney(confirmedAmount),
      received: formatMoney(received),
      corrections: formatMoney(corrections),
      currency: CURRENCY,
    };
  }

  return {
    recordPayment,
    listPayments,
    getOutstanding,
  };
}

function isDuplicateKeyError(error) {
  return Boolean(error && error.code === 11000);
}

module.exports = {
  DEFAULT_PAGE,
  DEFAULT_PAGE_SIZE,
  MAX_OFFSET,
  MAX_PAGE_SIZE,
  createPaymentService,
  toPaymentSummary,
  getOutstandingAmount,
  calculateReceivedAmount,
  calculateCorrectionAmount,
  getConfirmedCommission,
  ERRORS,
};