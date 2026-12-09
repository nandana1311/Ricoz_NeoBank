const express = require('express');
const {
  SESSION_IDLE_TIMEOUT_MS,
} = require('../../config/authentication');
const ApiError = require('../../utils/api-error');
const { sendSuccess } = require('../../utils/api-response');
const {
  getAuthenticationCookieSettings,
} = require('../../utils/auth-cookie');
const {
  createRequireWorkspaceMembership,
  requireTenantContext,
} = require('../../middleware/tenant-context');
const { createRequireCsrf } = require('../../middleware/require-csrf');
const { createRequireSession } = require('../../middleware/require-session');
const { createSessionService } = require('../../services/session.service');
const { createWorkspaceService } = require('../../services/workspace.service');
const { createDealRouter } = require('./deal.routes');
const { createDealService } = require('../../services/deal.service');
const { createCommissionRouter } = require('./commission.routes');
const { createCommissionService } = require('../../services/commission.service');
const { createPaymentRouter } = require('./payment.routes');
const { createPaymentService } = require('../../services/payment.service');

const MINIMAL_PAYMENT_SERVICE = Object.freeze({
  recordPayment: () => { throw new Error('Payment service not configured'); },
  listPayments: () => { throw new Error('Payment service not configured'); },
});

const INVALID_REQUEST = Object.freeze({
  statusCode: 400,
  code: 'INVALID_REQUEST',
  message: 'Request body is invalid.',
});

function invalidRequest() {
  return new ApiError(
    INVALID_REQUEST.statusCode,
    INVALID_REQUEST.code,
    INVALID_REQUEST.message,
  );
}

function readWorkspaceBody(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw invalidRequest();
  }

  const keys = Object.keys(body);
  if (
    keys.length !== 1 ||
    !Object.hasOwn(body, 'name') ||
    typeof body.name !== 'string'
  ) {
    throw invalidRequest();
  }

  return body;
}

function createWorkspaceRouter({
  workspaceService = createWorkspaceService(),
  sessionService = createSessionService(),
  dealService = createDealService(),
  commissionService = createCommissionService(),
  paymentService = MINIMAL_PAYMENT_SERVICE,
  frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000',
  nodeEnv = process.env.NODE_ENV || 'development',
} = {}) {
  if (
    !workspaceService ||
    typeof workspaceService.createWorkspace !== 'function' ||
    typeof workspaceService.listUserWorkspaces !== 'function' ||
    typeof workspaceService.getWorkspaceDetails !== 'function' ||
    typeof workspaceService.validateWorkspaceMembership !== 'function'
  ) {
    throw new TypeError('A complete workspace service is required.');
  }
  if (
    !sessionService ||
    typeof sessionService.findValidSession !== 'function' ||
    typeof sessionService.verifySessionCsrf !== 'function'
  ) {
    throw new TypeError('A session service with CSRF verification is required.');
  }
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
    !paymentService ||
    typeof paymentService.recordPayment !== 'function' ||
    typeof paymentService.listPayments !== 'function'
  ) {
    throw new TypeError('A complete payment service is required.');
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

  const router = express.Router();
  router.use(
    '/:workspaceId/deals',
    createDealRouter({
      dealService,
      workspaceService,
      sessionService,
      frontendUrl,
      nodeEnv,
    }),
  );
  router.use(
    '/:workspaceId',
    createCommissionRouter({
      commissionService,
      workspaceService,
      sessionService,
      frontendUrl,
      nodeEnv,
    }),
  );
  router.use(
    '/:workspaceId/commissions/:commissionId/payments',
    createPaymentRouter({
      paymentService,
      workspaceService,
      sessionService,
      frontendUrl,
      nodeEnv,
    }),
  );

  router.post('/', requireSession, requireCsrf, async (req, res) => {
    const { name } = readWorkspaceBody(req.body);
    const result = await workspaceService.createWorkspace({
      userId: req.auth.user.id,
      name,
      requestId: req.requestId,
    });

    return sendSuccess(res, result, { statusCode: 201 });
  });

  router.get('/', requireSession, async (req, res) => {
    const workspaces = await workspaceService.listUserWorkspaces(
      req.auth.user.id,
    );
    return sendSuccess(res, { workspaces });
  });

  router.get(
    '/:workspaceId',
    requireSession,
    requireWorkspaceMembership,
    requireTenantContext,
    async (req, res) => {
      const workspace = await workspaceService.getWorkspaceDetails(
        req.tenantContext.workspaceId,
      );
      return sendSuccess(res, { workspace });
    },
  );

  return router;
}

module.exports = {
  createWorkspaceRouter,
};
