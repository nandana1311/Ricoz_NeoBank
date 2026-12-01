const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { test } = require('node:test');
const { PERMISSIONS, WORKSPACE_ROLES } = require('../src/config/authorization');
const requirePermission = require('../src/middleware/require-permission');
const {
  createRequireWorkspaceMembership,
  requireTenantContext,
} = require('../src/middleware/tenant-context');

const USER_ID = new mongoose.Types.ObjectId().toHexString();
const WORKSPACE_ID = new mongoose.Types.ObjectId().toHexString();
const MEMBERSHIP_ID = new mongoose.Types.ObjectId().toHexString();

function invokeMiddleware(middleware, req) {
  return new Promise((resolve) => {
    middleware(req, {}, (error) => resolve(error || null));
  });
}

async function tenantRequest(role = WORKSPACE_ROLES.AGENT) {
  const req = {
    auth: { user: { id: USER_ID } },
    params: { workspaceId: WORKSPACE_ID },
  };
  const middleware = createRequireWorkspaceMembership({
    membershipService: {
      async validateWorkspaceMembership(userId, workspaceId) {
        return {
          id: MEMBERSHIP_ID,
          userId,
          workspaceId,
          role,
          status: 'active',
        };
      },
    },
  });
  assert.equal(await invokeMiddleware(middleware, req), null);
  return req;
}

test('workspace selection from request body is not accepted as validated tenant context', async () => {
  let membershipLookupCalled = false;
  const middleware = createRequireWorkspaceMembership({
    membershipService: {
      async validateWorkspaceMembership() {
        membershipLookupCalled = true;
        return null;
      },
    },
  });
  const error = await invokeMiddleware(middleware, {
    auth: { user: { id: USER_ID } },
    body: { workspaceId: WORKSPACE_ID },
  });

  assert.equal(error.code, 'INVALID_WORKSPACE_ID');
  assert.equal(membershipLookupCalled, false);
});

test('tenant context requires validated membership identity and role', async () => {
  const error = await invokeMiddleware(requireTenantContext, {
    auth: { user: { id: USER_ID } },
    tenantContext: { workspaceId: WORKSPACE_ID },
  });

  assert.equal(error.code, 'TENANT_CONTEXT_REQUIRED');
  assert.equal(error.statusCode, 403);
});

test('permission checks deny when the role does not have the requested permission', async () => {
  const error = await invokeMiddleware(
    requirePermission(PERMISSIONS.DEALS_CREATE),
    await tenantRequest(WORKSPACE_ROLES.READ_ONLY_REVIEWER),
  );

  assert.equal(error.code, 'FORBIDDEN');
  assert.equal(error.statusCode, 403);
});

test('permission checks allow only mapped permissions from validated tenant context', async () => {
  const error = await invokeMiddleware(
    requirePermission(PERMISSIONS.DEALS_CREATE),
    await tenantRequest(WORKSPACE_ROLES.AGENT),
  );

  assert.equal(error, null);
});
