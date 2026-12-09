const express = require('express');
const {
  SESSION_IDLE_TIMEOUT_MS,
} = require('../../config/authentication');
const { PERMISSIONS } = require('../../config/authorization');
const {
  DEAL_STATUSES,
  isDealStatus,
} = require('../../config/deal-lifecycle');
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
const { createDealService, MUTABLE_FIELDS } = require('../../services/deal.service');
const { toObjectId } = require('../../utils/mongo-id');

const INVALID_REQUEST = Object.freeze({
  statusCode: 400,
  code: 'INVALID_DEAL_REQUEST',
  message: 'Deal request is invalid.',
});
const INVALID_PAGINATION = Object.freeze({
  statusCode: 400,
  code: 'INVALID_PAGINATION',
  message: 'Pagination parameters are invalid.',
});
const MAX_PAGE = 10000;
const MAX_LIMIT = 100;
const MAX_SEARCH_LENGTH = 100;

function apiError(definition) {
  return new ApiError(
    definition.statusCode,
    definition.code,
    definition.message,
  );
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
    keys.some((field) => typeof body[field] !== 'string' && body[field] !== null)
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
  const allowedFields = new Set(['page', 'limit', 'status', 'q', 'assignedAgentId']);
  const keys = Object.keys(query || {});
  if (keys.some((key) => !allowedFields.has(key))) {
    throw apiError(INVALID_PAGINATION);
  }

  const page = parsePositiveInteger(query.page, 1, MAX_PAGE);
  const limit = parsePositiveInteger(query.limit, 20, MAX_LIMIT);
  if ((page - 1) * limit > 10000) {
    throw apiError(INVALID_PAGINATION);
  }
  if (
    query.status !== undefined &&
    (typeof query.status !== 'string' || !isDealStatus(query.status))
  ) {
    throw new ApiError(400, 'INVALID_DEAL_STATUS', 'Deal status is invalid.');
  }
  if (
    query.q !== undefined &&
    (typeof query.q !== 'string' ||
      query.q.trim().length === 0 ||
      query.q.trim().length > MAX_SEARCH_LENGTH)
  ) {
    throw apiError(INVALID_PAGINATION);
  }
  if (
    query.assignedAgentId !== undefined &&
    (typeof query.assignedAgentId !== 'string' ||
      !toObjectId(query.assignedAgentId))
  ) {
    throw apiError(INVALID_PAGINATION);
  }

  return {
    page,
    limit,
    ...(query.status === undefined ? {} : { status: query.status }),
    ...(query.q === undefined ? {} : { q: query.q }),
    ...(query.assignedAgentId === undefined ? {} : { assignedAgentId: query.assignedAgentId }),
  };
}

function requireDealId(req, _res, next) {
  if (!toObjectId(req.params.dealId)) {
    return next(
      new ApiError(400, 'INVALID_DEAL_ID', 'A valid deal ID is required.'),
    );
  }
  return next();
}

function createDealRouter({
  dealService = createDealService(),
  workspaceService = createWorkspaceService(),
  sessionService = createSessionService(),
  frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000',
  nodeEnv = process.env.NODE_ENV || 'development',
} = {}) {
  if (
    !dealService ||
    typeof dealService.createDeal !== 'function' ||
    typeof dealService.listDeals !== 'function' ||
    typeof dealService.getDeal !== 'function' ||
    typeof dealService.updateDeal !== 'function' ||
    typeof dealService.changeDealStatus !== 'function'
  ) {
    throw new TypeError('A complete deal service is required.');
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

  router.post(
    '/',
    requireSession,
    requireCsrf,
    requireWorkspaceMembership,
    requireTenantContext,
    requirePermission(PERMISSIONS.DEALS_CREATE),
    async (req, res) => {
      const body = readBody(
        req.body,
        [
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
        ],
        ['dealCode', 'title'],
      );
      const deal = await dealService.createDeal(
        req.tenantContext,
        body,
        req.requestId,
      );
      return sendSuccess(res, { deal }, { statusCode: 201 });
    },
  );

  router.get(
    '/',
    ...workspaceAccess,
    requirePermission(PERMISSIONS.DEALS_VIEW),
    async (req, res) => {
      const result = await dealService.listDeals(
        req.tenantContext,
        readListOptions(req.query),
      );
      return sendSuccess(res, result);
    },
  );

  router.get(
    '/:dealId',
    ...workspaceAccess,
    requireDealId,
    requirePermission(PERMISSIONS.DEALS_VIEW),
    async (req, res) => {
      const deal = await dealService.getDeal(
        req.tenantContext,
        req.params.dealId,
      );
      return sendSuccess(res, { deal });
    },
  );

  router.patch(
    '/:dealId',
    requireSession,
    requireCsrf,
    requireWorkspaceMembership,
    requireTenantContext,
    requireDealId,
    requirePermission(PERMISSIONS.DEALS_UPDATE),
    async (req, res) => {
      const body = readBody(req.body, MUTABLE_FIELDS);
      const deal = await dealService.updateDeal(
        req.tenantContext,
        req.params.dealId,
        body,
        req.requestId,
      );
      return sendSuccess(res, { deal });
    },
  );

  router.patch(
    '/:dealId/status',
    requireSession,
    requireCsrf,
    requireWorkspaceMembership,
    requireTenantContext,
    requireDealId,
    (req, res, next) => {
      const body = readBody(req.body, ['status', 'reason'], ['status']);
      const permission =
        body.status === DEAL_STATUSES.ARCHIVED
          ? PERMISSIONS.DEALS_ARCHIVE
          : PERMISSIONS.DEALS_UPDATE;
      return requirePermission(permission)(req, res, next);
    },
    async (req, res) => {
      const deal = await dealService.changeDealStatus(
        req.tenantContext,
        req.params.dealId,
        req.body.status,
        req.requestId,
        req.body.reason,
      );
      return sendSuccess(res, { deal });
    },
  );

  return router;
}

module.exports = {
  createDealRouter,
};
