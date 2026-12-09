const express = require('express');
const {
  SESSION_IDLE_TIMEOUT_MS,
} = require('../../config/authentication');
const {
  COMMISSION_STATUSES,
  isCommissionStatus,
} = require('../../config/commission-lifecycle');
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
const { createCommissionService } = require('../../services/commission.service');
const { toObjectId } = require('../../utils/mongo-id');

const INVALID_REQUEST = Object.freeze({
  statusCode: 400,
  code: 'INVALID_COMMISSION_REQUEST',
  message: 'Commission request is invalid.',
});
const INVALID_PAGINATION = Object.freeze({
  statusCode: 400,
  code: 'INVALID_PAGINATION',
  message: 'Pagination parameters are invalid.',
});
const MAX_PAGE = 10000;
const MAX_LIMIT = 100;
const TERM_FIELDS = Object.freeze([
  'method',
  'currency',
  'amount',
  'baseDescription',
  'baseAmount',
  'rate',
  'splitMethod',
  'splits',
]);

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
    keys.some((field) => !allowedFields.includes(field)) ||
    requiredFields.some((field) => !Object.hasOwn(body, field))
  ) {
    throw apiError(INVALID_REQUEST);
  }

  for (const [field, value] of Object.entries(body)) {
    if (field === 'splits') {
      if (!Array.isArray(value)) {
        throw apiError(INVALID_REQUEST);
      }
    } else if (field === 'expectedVersion') {
      if (!Number.isSafeInteger(value) || value < 1) {
        throw apiError(INVALID_REQUEST);
      }
    } else if (
      value !== null &&
      typeof value !== 'string'
    ) {
      throw apiError(INVALID_REQUEST);
    }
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
  const allowedFields = new Set([
    'page',
    'limit',
    'status',
    'dealId',
    'method',
  ]);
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
    (!isCommissionStatus(query.status) ||
      query.status === COMMISSION_STATUSES.SUPERSEDED)
  ) {
    throw apiError(INVALID_REQUEST);
  }
  if (
    query.method !== undefined &&
    !['fixed', 'percentage'].includes(query.method)
  ) {
    throw apiError(INVALID_REQUEST);
  }
  if (
    query.dealId !== undefined &&
    (typeof query.dealId !== 'string' || !toObjectId(query.dealId))
  ) {
    throw apiError(INVALID_REQUEST);
  }

  return {
    page,
    limit,
    ...(query.status === undefined ? {} : { status: query.status }),
    ...(query.dealId === undefined ? {} : { dealId: query.dealId }),
    ...(query.method === undefined ? {} : { method: query.method }),
  };
}

function readVersionListOptions(query) {
  const keys = Object.keys(query || {});
  if (keys.some((key) => !['page', 'limit'].includes(key))) {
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

function createCommissionRouter({
  commissionService = createCommissionService(),
  workspaceService = createWorkspaceService(),
  sessionService = createSessionService(),
  frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000',
  nodeEnv = process.env.NODE_ENV || 'development',
} = {}) {
  if (
    !commissionService ||
    typeof commissionService.createCommission !== 'function' ||
    typeof commissionService.listCommissions !== 'function' ||
    typeof commissionService.getCommission !== 'function' ||
    typeof commissionService.listCommissionVersions !== 'function' ||
    typeof commissionService.amendCommission !== 'function' ||
    typeof commissionService.confirmCommission !== 'function'
  ) {
    throw new TypeError('A complete commission service is required.');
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
  const router = express.Router({ mergeParams: true });

  router.post(
    '/deals/:dealId/commissions',
    ...mutationWorkspaceAccess,
    requireObjectId('dealId', 'INVALID_DEAL_ID', 'A valid deal ID is required.'),
    requirePermission(PERMISSIONS.COMMISSIONS_MANAGE),
    async (req, res) => {
      const body = readBody(req.body, TERM_FIELDS, ['method', 'currency']);
      const commission = await commissionService.createCommission(
        req.tenantContext,
        req.params.dealId,
        body,
        req.requestId,
      );
      return sendSuccess(res, { commission }, { statusCode: 201 });
    },
  );

  router.get(
    '/commissions',
    ...workspaceAccess,
    requirePermission(PERMISSIONS.COMMISSIONS_VIEW),
    async (req, res) => {
      const result = await commissionService.listCommissions(
        req.tenantContext,
        readListOptions(req.query),
      );
      return sendSuccess(res, result);
    },
  );

  router.get(
    '/commissions/:arrangementId/versions',
    ...workspaceAccess,
    requireObjectId(
      'arrangementId',
      'INVALID_COMMISSION_ID',
      'A valid commission ID is required.',
    ),
    requirePermission(PERMISSIONS.COMMISSIONS_VIEW),
    async (req, res) => {
      const result = await commissionService.listCommissionVersions(
        req.tenantContext,
        req.params.arrangementId,
        readVersionListOptions(req.query),
      );
      return sendSuccess(res, result);
    },
  );

  router.get(
    '/commissions/:arrangementId',
    ...workspaceAccess,
    requireObjectId(
      'arrangementId',
      'INVALID_COMMISSION_ID',
      'A valid commission ID is required.',
    ),
    requirePermission(PERMISSIONS.COMMISSIONS_VIEW),
    async (req, res) => {
      const commission = await commissionService.getCommission(
        req.tenantContext,
        req.params.arrangementId,
      );
      return sendSuccess(res, { commission });
    },
  );

  router.patch(
    '/commissions/:arrangementId',
    ...mutationWorkspaceAccess,
    requireObjectId(
      'arrangementId',
      'INVALID_COMMISSION_ID',
      'A valid commission ID is required.',
    ),
    requirePermission(PERMISSIONS.COMMISSIONS_MANAGE),
    async (req, res) => {
      const body = readBody(
        req.body,
        [...TERM_FIELDS, 'expectedVersion', 'reason'],
        ['method', 'currency', 'expectedVersion', 'reason'],
      );
      const commission = await commissionService.amendCommission(
        req.tenantContext,
        req.params.arrangementId,
        body,
        req.requestId,
      );
      return sendSuccess(res, { commission });
    },
  );

  router.post(
    '/commissions/:arrangementId/confirm',
    ...mutationWorkspaceAccess,
    requireObjectId(
      'arrangementId',
      'INVALID_COMMISSION_ID',
      'A valid commission ID is required.',
    ),
    requirePermission(PERMISSIONS.COMMISSIONS_APPROVE),
    async (req, res) => {
      const body = readBody(req.body, ['expectedVersion'], ['expectedVersion']);
      const commission = await commissionService.confirmCommission(
        req.tenantContext,
        req.params.arrangementId,
        body.expectedVersion,
        req.requestId,
      );
      return sendSuccess(res, { commission });
    },
  );

  return router;
}

module.exports = {
  createCommissionRouter,
};
