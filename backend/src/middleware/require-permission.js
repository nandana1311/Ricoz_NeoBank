const ApiError = require('../utils/api-error');
const {
  hasWorkspacePermission,
  isWorkspacePermission,
} = require('../config/authorization');
const { hasTenantContext } = require('./tenant-context');

function requirePermission(permission) {
  if (!isWorkspacePermission(permission)) {
    throw new TypeError('A known workspace permission is required.');
  }

  return function permissionGuard(req, _res, next) {
    if (!hasTenantContext(req)) {
      return next(
        new ApiError(
          403,
          'TENANT_CONTEXT_REQUIRED',
          'A valid workspace context is required.',
        ),
      );
    }

    if (!hasWorkspacePermission(req.tenantContext.role, permission)) {
      return next(
        new ApiError(
          403,
          'FORBIDDEN',
          'You are not authorized to perform this action.',
        ),
      );
    }

    return next();
  };
}

module.exports = requirePermission;
