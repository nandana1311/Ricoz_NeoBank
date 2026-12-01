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
