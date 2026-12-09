const express = require('express');
const {
  SESSION_IDLE_TIMEOUT_MS,
} = require('../../config/authentication');
const { PERMISSIONS } = require('../../config/authorization');
const ApiError = require('../../utils/api-error');
const { sendSuccess } = require('../../utils/api-response');
const {
  getAuthenticationCookieSettings,
} = require('../../utils/auth-cookie');
const { createRequireCsrf } = require('../../middleware/require-csrf');
const { createRequireSession } = require('../../middleware/require-session');
const {
  createRequireWorkspaceMembership,
  requireTenantContext,
} = require('../../middleware/tenant-context');
const requirePermission = require('../../middleware/require-permission');
const { createSessionService } = require('../../services/session.service');
const { createWorkspaceService } = require('../../services/workspace.service');
const { createPaymentService } = require('../../services/payment.service');
const { toObjectId } = require('../../utils/mongo-id');

const INVALID_REQUEST = Object.freeze({
  statusCode: 400,
  code: 'INVALID_PAYMENT_REQUEST',
  message: 'Payment request is invalid.',
});
const INVALID_PAGINATION = Object.freeze({
  statusCode: 400,
  code: 'INVALID_PAGINATION',
  message: 'Pagination parameters are invalid.',
});
const MAX_PAGE = 10000;
const MAX_LIMIT = 100;

function apiError(definition) {
  return new ApiError(definition.statusCode, definition.code, definition.message);
}

function invalidRequest() {
  return apiError(INVALID_REQUEST);
}

function readBody(body, allowedFields, requiredFields = []) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw apiError(INVALID_REQUEST);
  }
  const keys = Object.keys(body);
  if (
    keys.length === 0 ||
    keys.some((field) => !allowedFields.includes(field)) ||
    requiredFields.some((field) => !Object.hasOwn(body, field)) ||
    keys.some((field) =>
      typeof body[field] !== 'string' &&
      body[field] !== null &&
      typeof body[field] !== 'object'
    )
  ) {
    throw apiError(INVALID_REQUEST);
  }
  return body;
}

function parsePositiveInteger(value, fallback, maximum) {
  if (value === undefined) {
    return fallback;
  }
  if (
    typeof value !== 'string' ||
    !/^[1-9]\d*$/.test(value) ||
    Number(value) > maximum
  ) {
    throw apiError(INVALID_PAGINATION);
  }
  return Number(value);
}

function readListOptions(query) {
  const allowedFields = new Set(['page', 'limit']);
  const keys = Object.keys(query || {});
  if (keys.some((key) => !allowedFields.has(key))) {
    throw apiError(INVALID_PAGINATION);
  }

  const page = parsePositiveInteger(query.page, 1, MAX_PAGE);
  const limit = parsePositiveInteger(query.limit, 20, MAX_LIMIT);
  if ((page - 1) * limit > 10000) {
    throw apiError(INVALID_PAGINATION);
  }
  return { page, limit };
}

function requireObjectId(parameter, code, message) {
  return function objectIdGuard(req, _res, next) {
    if (!toObjectId(req.params[parameter])) {
      return next(new ApiError(400, code, message));
    }
    return next();
  };
}

function createPaymentRouter({
  paymentService = createPaymentService(),
  workspaceService = createWorkspaceService(),
  sessionService = createSessionService(),
  frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000',
  nodeEnv = process.env.NODE_ENV || 'development',
} = {}) {
  if (
    !paymentService ||
    typeof paymentService.recordPayment !== 'function' ||
    typeof paymentService.listPayments !== 'function'
  ) {
    throw new TypeError('A complete payment service is required.');
  }
  if (
    !workspaceService ||
    typeof workspaceService.validateWorkspaceMembership !== 'function'
  ) {
    throw new TypeError('A workspace membership service is required.');
  }
  if (
    !sessionService ||
    typeof sessionService.findValidSession !== 'function' ||
    typeof sessionService.verifySessionCsrf !== 'function'
  ) {
    throw new TypeError('A session service with CSRF verification is required.');
  }

  const { frontendOrigin, secureMode } = getAuthenticationCookieSettings(
    frontendUrl,
    nodeEnv,
  );
  const requireSession = createRequireSession({
    sessionService,
    idleTimeoutMs: SESSION_IDLE_TIMEOUT_MS,
    secureMode,
    touchOnSuccess: true,
  });
  const requireCsrf = createRequireCsrf({
    sessionService,
    idleTimeoutMs: SESSION_IDLE_TIMEOUT_MS,
    secureMode,
    frontendOrigin,
  });
  const requireWorkspaceMembership = createRequireWorkspaceMembership({
    membershipService: workspaceService,
  });
  const router = express.Router({ mergeParams: true });

  const workspaceAccess = [
    requireSession,
    requireWorkspaceMembership,
    requireTenantContext,
  ];
  const mutationWorkspaceAccess = [
    requireSession,
    requireCsrf,
    requireWorkspaceMembership,
    requireTenantContext,
  ];

  router.post(
    '/',
    ...mutationWorkspaceAccess,
    requireObjectId(
      'commissionId',
      'INVALID_COMMISSION_ID',
      'A valid commission ID is required.',
    ),
    requirePermission(PERMISSIONS.PAYMENTS_MANAGE),
    async (req, res) => {
      const body = readBody(
        req.body,
        [
          'amount',
          'paidAt',
          'payerReference',
          'paymentMethodLabel',
          'transactionReference',
          'documentId',
          'notes',
          'idempotencyKey',
        ],
        ['amount', 'paidAt'],
      );
      const payment = await paymentService.recordPayment(
        req.tenantContext,
        req.params.commissionId,
        body,
        req.requestId,
      );
      return sendSuccess(res, { payment }, { statusCode: 201 });
    },
  );

  router.get(
    '/',
    ...workspaceAccess,
    requirePermission(PERMISSIONS.PAYMENTS_VIEW),
    async (req, res) => {
      const result = await paymentService.listPayments(
        req.tenantContext,
        req.params.commissionId,
        readListOptions(req.query),
      );
      return sendSuccess(res, result);
    },
  );

  return router;
}

module.exports = {
  createPaymentRouter,
};