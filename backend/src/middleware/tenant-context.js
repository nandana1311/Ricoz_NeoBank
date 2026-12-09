const ApiError = require('../utils/api-error');
const {
  objectIdToString,
  toObjectId,
} = require('../utils/mongo-id');
const { isWorkspaceRole } = require('../config/authorization');

const validatedTenantContexts = new WeakSet();

function hasTenantContext(req) {
  if (!req || !req.tenantContext || typeof req.tenantContext !== 'object') {
    return false;
  }

  const tenantContext = req.tenantContext;
  const { workspaceId, membershipId, userId, role } = tenantContext;
  const authenticatedUserId =
    req.auth && req.auth.user ? objectIdToString(req.auth.user.id) : null;

  return (
    isValidatedTenantContext(tenantContext) &&
    authenticatedUserId !== null &&
    objectIdToString(userId) === authenticatedUserId
  );
}

function isValidatedTenantContext(tenantContext) {
  if (!tenantContext || typeof tenantContext !== 'object') {
    return false;
  }

  return (
    validatedTenantContexts.has(tenantContext) &&
    objectIdToString(tenantContext.workspaceId) !== null &&
    objectIdToString(tenantContext.membershipId) !== null &&
    objectIdToString(tenantContext.userId) !== null &&
    isWorkspaceRole(tenantContext.role)
  );
}

function requireTenantContext(req, _res, next) {
  if (!hasTenantContext(req)) {
    return next(
      new ApiError(
        403,
        'TENANT_CONTEXT_REQUIRED',
        'A valid workspace context is required.',
      ),
    );
  }

  return next();
}

function createRequireWorkspaceMembership({
  membershipService,
  resolveWorkspaceId = (req) =>
    req.params && req.params.workspaceId,
} = {}) {
  if (
    !membershipService ||
    typeof membershipService.validateWorkspaceMembership !== 'function'
  ) {
    throw new TypeError(
      'A membership service with workspace validation is required.',
    );
  }
  if (typeof resolveWorkspaceId !== 'function') {
    throw new TypeError('A workspace ID resolver function is required.');
  }

  return async function requireWorkspaceMembership(req, _res, next) {
    const userId =
      req.auth && req.auth.user ? toObjectId(req.auth.user.id) : null;
    if (!userId) {
      return next(
        new ApiError(
          401,
          'AUTHENTICATION_REQUIRED',
          'Authentication is required.',
        ),
      );
    }

    let workspaceId;
    try {
      workspaceId = toObjectId(resolveWorkspaceId(req));
    } catch (error) {
      return next(error);
    }
    if (!workspaceId) {
      return next(
        new ApiError(
          400,
          'INVALID_WORKSPACE_ID',
          'A valid workspace ID is required.',
        ),
      );
    }

    try {
      const membership =
        await membershipService.validateWorkspaceMembership(
          userId.toHexString(),
          workspaceId.toHexString(),
        );
      if (
        !membership ||
        membership.status !== 'active' ||
        objectIdToString(membership.userId) !== userId.toHexString() ||
        objectIdToString(membership.workspaceId) !==
          workspaceId.toHexString() ||
        objectIdToString(membership.id) === null ||
        !isWorkspaceRole(membership.role)
      ) {
        return next(
          new ApiError(
            403,
            'WORKSPACE_ACCESS_DENIED',
            'Workspace access is not available.',
          ),
        );
      }

      const tenantContext = Object.freeze({
        workspaceId: workspaceId.toHexString(),
        membershipId: objectIdToString(membership.id),
        userId: userId.toHexString(),
        role: membership.role,
      });
      validatedTenantContexts.add(tenantContext);
      req.tenantContext = tenantContext;

      return next();
    } catch (error) {
      return next(error);
    }
  };
}

module.exports = {
  createRequireWorkspaceMembership,
  hasTenantContext,
  isValidatedTenantContext,
  requireTenantContext,
};
