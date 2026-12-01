const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { test } = require('node:test');
const {
  PERMISSIONS,
  PLATFORM_ROLES,
  ROLE_PERMISSIONS,
  WORKSPACE_ROLES,
  hasWorkspacePermission,
  isWorkspacePermission,
  isWorkspaceRole,
} = require('../src/config/authorization');
const Membership = require('../src/models/membership.model');
const Workspace = require('../src/models/workspace.model');
const {
  createRequireWorkspaceMembership,
  hasTenantContext,
  requireTenantContext,
} = require('../src/middleware/tenant-context');
const requirePermission = require('../src/middleware/require-permission');
const { createWorkspaceService } = require('../src/services/workspace.service');

const USER_ID = new mongoose.Types.ObjectId();
const OTHER_USER_ID = new mongoose.Types.ObjectId();
const WORKSPACE_ID = new mongoose.Types.ObjectId();
const OTHER_WORKSPACE_ID = new mongoose.Types.ObjectId();
const MEMBERSHIP_ID = new mongoose.Types.ObjectId();
const REQUEST_ID = 'c0a80123-4567-489a-8abc-0123456789ab';
const VERIFIED_AT = new Date('2026-01-01T00:00:00.000Z');

function selectedResult(value) {
  return {
    select() {
      return Promise.resolve(value);
    },
  };
}

function leanResult(value) {
  return {
    select() {
      return this;
    },
    lean() {
      return Promise.resolve(value);
    },
  };
}

function invokeMiddleware(middleware, req) {
  return new Promise((resolve) => {
    middleware(req, {}, (error) => resolve(error || null));
  });
}

function authenticatedRequest(userId = USER_ID.toHexString()) {
  return {
    auth: { user: { id: userId } },
    params: { workspaceId: WORKSPACE_ID.toHexString() },
  };
}

async function tenantRequest(role = WORKSPACE_ROLES.AGENT) {
  const req = authenticatedRequest();
  const middleware = createRequireWorkspaceMembership({
    membershipService: {
      async validateWorkspaceMembership(userId, workspaceId) {
        return {
          id: MEMBERSHIP_ID.toHexString(),
          userId,
          workspaceId,
          role,
          status: 'active',
        };
      },
    },
  });
  const error = await invokeMiddleware(middleware, req);
  assert.equal(error, null);
  return req;
}

function makeSession() {
  return {
    transactionStarted: false,
    ended: false,
    async withTransaction(callback) {
      this.transactionStarted = true;
      await callback();
    },
    async endSession() {
      this.ended = true;
    },
  };
}

function makeWorkspaceService(overrides = {}) {
  const session = overrides.session || makeSession();
  const workspaceModel = {
    db: {
      async startSession() {
        return session;
      },
    },
    async create() {
      throw new Error('Unexpected workspace create.');
    },
    find() {
      return leanResult([]);
    },
    findOne() {
      return leanResult(null);
    },
    ...overrides.workspaceModel,
  };
  const membershipModel = {
    async create() {
      throw new Error('Unexpected membership create.');
    },
    find() {
      return leanResult([]);
    },
    findOne() {
      return leanResult(null);
    },
    ...overrides.membershipModel,
  };
  const userModel = {
    findById() {
      return selectedResult({
        _id: USER_ID,
        status: 'active',
        emailVerifiedAt: VERIFIED_AT,
      });
    },
    ...overrides.userModel,
  };

  return {
    session,
    service: createWorkspaceService({
      workspaceModel,
      membershipModel,
      userModel,
      audit: overrides.audit || (async () => undefined),
    }),
  };
}

test('workspace and membership schemas enforce valid names, statuses, and workspace roles', async () => {
  const workspace = new Workspace({
    name: '  North Realty  ',
    createdBy: USER_ID,
  });
  assert.equal(workspace.name, 'North Realty');
  assert.equal(workspace.status, 'active');
  await workspace.validate();

  const invalidWorkspace = new Workspace({
    name: '   ',
    createdBy: USER_ID,
    status: 'pending',
  });
  await assert.rejects(
    invalidWorkspace.validate(),
    (error) =>
      error.errors.name !== undefined && error.errors.status !== undefined,
  );

  const membership = new Membership({
    workspaceId: WORKSPACE_ID,
    userId: USER_ID,
    role: WORKSPACE_ROLES.BROKERAGE_OWNER,
    createdBy: USER_ID,
  });
  assert.equal(membership.status, 'active');
  await membership.validate();

  const platformAdminMembership = new Membership({
    workspaceId: WORKSPACE_ID,
    userId: USER_ID,
    role: PLATFORM_ROLES.ADMINISTRATOR,
    createdBy: USER_ID,
  });
  await assert.rejects(
    platformAdminMembership.validate(),
    (error) => error.errors.role !== undefined,
  );
});

test('workspace and membership models define tenant and lookup indexes', () => {
  assert.ok(
    Workspace.schema.indexes().some(
      ([keys, options]) =>
        keys.createdBy === 1 &&
        keys.createdAt === -1 &&
        options.name === 'workspace_creator_created_at',
    ),
  );
  assert.ok(
    Membership.schema.indexes().some(
      ([keys, options]) =>
        keys.workspaceId === 1 &&
        keys.userId === 1 &&
        options.unique === true &&
        options.name === 'uniq_membership_workspace_user',
    ),
  );
  assert.ok(
    Membership.schema.indexes().some(
      ([keys, options]) =>
        keys.userId === 1 &&
        keys.status === 1 &&
        keys.workspaceId === 1 &&
        options.name === 'membership_user_status_workspace',
    ),
  );
});

test('workspace roles and permissions keep platform administration separate', () => {
  assert.deepEqual(Object.keys(ROLE_PERMISSIONS).sort(), [
    WORKSPACE_ROLES.AGENT,
    WORKSPACE_ROLES.BROKERAGE_ADMIN,
    WORKSPACE_ROLES.BROKERAGE_OWNER,
    WORKSPACE_ROLES.FINANCE_OPERATIONS,
    WORKSPACE_ROLES.READ_ONLY_REVIEWER,
    WORKSPACE_ROLES.TEAM_MANAGER,
  ].sort());
  assert.equal(isWorkspaceRole(PLATFORM_ROLES.ADMINISTRATOR), false);
  assert.equal(
    hasWorkspacePermission(
      WORKSPACE_ROLES.BROKERAGE_OWNER,
      PERMISSIONS.WORKSPACE_TRANSFER_OWNERSHIP,
    ),
    true,
  );
  assert.equal(
    hasWorkspacePermission(
      WORKSPACE_ROLES.BROKERAGE_ADMIN,
      PERMISSIONS.WORKSPACE_TRANSFER_OWNERSHIP,
    ),
    false,
  );
  assert.equal(
    hasWorkspacePermission(
      WORKSPACE_ROLES.READ_ONLY_REVIEWER,
      PERMISSIONS.DEALS_VIEW,
    ),
    true,
  );
  assert.equal(
    hasWorkspacePermission(
      WORKSPACE_ROLES.READ_ONLY_REVIEWER,
      PERMISSIONS.DEALS_UPDATE,
    ),
    false,
  );
  assert.equal(
    hasWorkspacePermission(
      WORKSPACE_ROLES.FINANCE_OPERATIONS,
      PERMISSIONS.EXPENSES_APPROVE,
    ),
    true,
  );
  assert.equal(isWorkspacePermission('platform.admin'), false);
});

test('role permission defaults distinguish ownership, management, finance, and review', () => {
  const expected = [
    [WORKSPACE_ROLES.BROKERAGE_OWNER, PERMISSIONS.WORKSPACE_TRANSFER_OWNERSHIP, true],
    [WORKSPACE_ROLES.BROKERAGE_ADMIN, PERMISSIONS.MEMBERS_MANAGE_ROLES, true],
    [WORKSPACE_ROLES.TEAM_MANAGER, PERMISSIONS.AGENTS_MANAGE, true],
    [WORKSPACE_ROLES.TEAM_MANAGER, PERMISSIONS.COMMISSIONS_APPROVE, false],
    [WORKSPACE_ROLES.AGENT, PERMISSIONS.DEALS_CREATE, true],
    [WORKSPACE_ROLES.AGENT, PERMISSIONS.AGENTS_MANAGE, false],
    [WORKSPACE_ROLES.FINANCE_OPERATIONS, PERMISSIONS.PAYMENTS_CORRECT, true],
    [WORKSPACE_ROLES.FINANCE_OPERATIONS, PERMISSIONS.DEALS_UPDATE, false],
    [WORKSPACE_ROLES.READ_ONLY_REVIEWER, PERMISSIONS.DOCUMENTS_VIEW, true],
    [WORKSPACE_ROLES.READ_ONLY_REVIEWER, PERMISSIONS.REPORTS_EXPORT, false],
  ];

  for (const [role, permission, expectedResult] of expected) {
    assert.equal(
      hasWorkspacePermission(role, permission),
      expectedResult,
      `${role} ${expectedResult ? 'should' : 'should not'} have ${permission}`,
    );
  }
});

test('permission middleware allows mapped permissions and denies unmapped access', async () => {
  assert.equal(
    await invokeMiddleware(
      requirePermission(PERMISSIONS.DEALS_CREATE),
      await tenantRequest(WORKSPACE_ROLES.AGENT),
    ),
    null,
  );

  const denied = await invokeMiddleware(
    requirePermission(PERMISSIONS.DEALS_CREATE),
    await tenantRequest(WORKSPACE_ROLES.READ_ONLY_REVIEWER),
  );
  assert.equal(denied.code, 'FORBIDDEN');
  assert.throws(() => requirePermission('unknown.permission'), TypeError);
});

test('tenant context cannot be supplied without authenticated matching membership context', async () => {
  const req = authenticatedRequest();
  req.tenantContext = { workspaceId: WORKSPACE_ID.toHexString() };

  assert.equal(hasTenantContext(req), false);
  const error = await invokeMiddleware(requireTenantContext, req);
  assert.equal(error.code, 'TENANT_CONTEXT_REQUIRED');
});

test('workspace membership middleware validates path workspace against the authenticated user', async () => {
  let received;
  const req = authenticatedRequest();
  req.body = { workspaceId: OTHER_WORKSPACE_ID.toHexString() };
  const middleware = createRequireWorkspaceMembership({
    membershipService: {
      async validateWorkspaceMembership(userId, workspaceId) {
        received = { userId, workspaceId };
        return {
          id: MEMBERSHIP_ID.toHexString(),
          userId,
          workspaceId,
          role: WORKSPACE_ROLES.AGENT,
          status: 'active',
        };
      },
    },
  });

  assert.equal(await invokeMiddleware(middleware, req), null);
  assert.deepEqual(received, {
    userId: USER_ID.toHexString(),
    workspaceId: WORKSPACE_ID.toHexString(),
  });
  assert.deepEqual(req.tenantContext, {
    workspaceId: WORKSPACE_ID.toHexString(),
    membershipId: MEMBERSHIP_ID.toHexString(),
    userId: USER_ID.toHexString(),
    role: WORKSPACE_ROLES.AGENT,
  });
  assert.equal(Object.isFrozen(req.tenantContext), true);
  assert.equal(hasTenantContext(req), true);
});

test('workspace membership middleware does not accept a body workspace ID by itself', async () => {
  let serviceCalled = false;
  const req = { auth: { user: { id: USER_ID.toHexString() } } };
  req.body = { workspaceId: WORKSPACE_ID.toHexString() };
  const middleware = createRequireWorkspaceMembership({
    membershipService: {
      async validateWorkspaceMembership() {
        serviceCalled = true;
        return null;
      },
    },
  });

  const error = await invokeMiddleware(middleware, req);
  assert.equal(error.code, 'INVALID_WORKSPACE_ID');
  assert.equal(serviceCalled, false);
});

test('workspace membership middleware denies nonmembers and mismatched membership records', async () => {
  const middleware = createRequireWorkspaceMembership({
    membershipService: {
      async validateWorkspaceMembership() {
        return null;
      },
    },
  });
  const nonmemberError = await invokeMiddleware(
    middleware,
    authenticatedRequest(),
  );
  assert.equal(nonmemberError.code, 'WORKSPACE_ACCESS_DENIED');

  const mismatchedMiddleware = createRequireWorkspaceMembership({
    membershipService: {
      async validateWorkspaceMembership(userId) {
        return {
          id: MEMBERSHIP_ID.toHexString(),
          userId: OTHER_USER_ID.toHexString(),
          workspaceId: WORKSPACE_ID.toHexString(),
          role: WORKSPACE_ROLES.AGENT,
          status: 'active',
        };
      },
    },
  });
  const mismatchedError = await invokeMiddleware(
    mismatchedMiddleware,
    authenticatedRequest(),
  );
  assert.equal(mismatchedError.code, 'WORKSPACE_ACCESS_DENIED');

  const otherWorkspaceMiddleware = createRequireWorkspaceMembership({
    membershipService: {
      async validateWorkspaceMembership(userId) {
        return {
          id: MEMBERSHIP_ID.toHexString(),
          userId,
          workspaceId: OTHER_WORKSPACE_ID.toHexString(),
          role: WORKSPACE_ROLES.AGENT,
          status: 'active',
        };
      },
    },
  });
  const otherWorkspaceError = await invokeMiddleware(
    otherWorkspaceMiddleware,
    authenticatedRequest(),
  );
  assert.equal(otherWorkspaceError.code, 'WORKSPACE_ACCESS_DENIED');
});

test('workspace membership middleware requires authentication and propagates service failures', async () => {
  const middleware = createRequireWorkspaceMembership({
    membershipService: {
      async validateWorkspaceMembership() {
        throw new Error('database lookup failed');
      },
    },
  });
  const unauthenticatedError = await invokeMiddleware(middleware, {
    params: { workspaceId: WORKSPACE_ID.toHexString() },
  });
  assert.equal(unauthenticatedError.code, 'AUTHENTICATION_REQUIRED');

  const databaseError = await invokeMiddleware(
    middleware,
    authenticatedRequest(),
  );
  assert.match(databaseError.message, /database lookup failed/);
});

test('workspace creation atomically creates an owner membership and audits both records', async () => {
  const session = makeSession();
  const audits = [];
  const createdWorkspace = {
    _id: WORKSPACE_ID,
    name: 'North Realty',
    status: 'active',
    createdAt: new Date('2026-11-01T00:00:00.000Z'),
    updatedAt: new Date('2026-11-01T00:00:00.000Z'),
  };
  const createdMembership = {
    _id: MEMBERSHIP_ID,
    userId: USER_ID,
    workspaceId: WORKSPACE_ID,
    role: WORKSPACE_ROLES.BROKERAGE_OWNER,
    status: 'active',
  };
  const { service } = makeWorkspaceService({
    session,
    workspaceModel: {
      async create(documents, options) {
        assert.equal(documents[0].name, 'North Realty');
        assert.equal(options.session, session);
        return [createdWorkspace];
      },
    },
    membershipModel: {
      async create(documents, options) {
        assert.equal(options.session, session);
        assert.equal(documents[0].role, WORKSPACE_ROLES.BROKERAGE_OWNER);
        assert.equal(documents[0].userId, USER_ID);
        assert.equal(documents[0].workspaceId, WORKSPACE_ID);
        return [createdMembership];
      },
    },
    audit: async (event, options) => {
      audits.push({ event, options });
    },
  });

  const result = await service.createWorkspace({
    userId: USER_ID.toHexString(),
    name: '  North Realty  ',
    requestId: REQUEST_ID,
  });

  assert.equal(session.transactionStarted, true);
  assert.equal(session.ended, true);
  assert.equal(result.workspace.id, WORKSPACE_ID.toHexString());
  assert.equal(result.workspace.name, 'North Realty');
  assert.equal(result.membership.role, WORKSPACE_ROLES.BROKERAGE_OWNER);
  assert.deepEqual(
    audits.map(({ event }) => event.action),
    ['workspace.created', 'membership.created'],
  );
  assert.ok(audits.every(({ options }) => options.session === session));
});

test('workspace creation rejects invalid names and ineligible creators before writing', async () => {
  let sessionStarted = false;
  const invalidName = makeWorkspaceService({
    session: {
      ...makeSession(),
      async withTransaction(callback) {
        sessionStarted = true;
        await callback();
      },
    },
  });
  await assert.rejects(
    invalidName.service.createWorkspace({
      userId: USER_ID.toHexString(),
      name: '   ',
      requestId: REQUEST_ID,
    }),
    (error) => error.code === 'INVALID_WORKSPACE_NAME',
  );
  assert.equal(sessionStarted, false);

  const ineligible = makeWorkspaceService({
    userModel: {
      findById() {
        return selectedResult({
          _id: USER_ID,
          status: 'suspended',
          emailVerifiedAt: VERIFIED_AT,
        });
      },
    },
  });
  await assert.rejects(
    ineligible.service.createWorkspace({
      userId: USER_ID.toHexString(),
      name: 'North Realty',
      requestId: REQUEST_ID,
    }),
    (error) => error.code === 'WORKSPACE_ACCESS_DENIED',
  );
  assert.equal(ineligible.session.transactionStarted, false);
});

test('workspace creation surfaces transaction and audit failures and always ends the session', async () => {
  const transactionError = new Error('transaction unavailable');
  const session = {
    async withTransaction() {
      throw transactionError;
    },
    async endSession() {
      this.ended = true;
    },
  };
  const transactionFailure = makeWorkspaceService({ session });
  await assert.rejects(
    transactionFailure.service.createWorkspace({
      userId: USER_ID.toHexString(),
      name: 'North Realty',
      requestId: REQUEST_ID,
    }),
    transactionError,
  );
  assert.equal(session.ended, true);

  const auditSession = makeSession();
  const auditFailure = new Error('audit storage unavailable');
  const failingAudit = makeWorkspaceService({
    session: auditSession,
    workspaceModel: {
      async create() {
        return [
          {
            _id: WORKSPACE_ID,
            name: 'North Realty',
            status: 'active',
          },
        ];
      },
    },
    membershipModel: {
      async create() {
        return [
          {
            _id: MEMBERSHIP_ID,
            userId: USER_ID,
            workspaceId: WORKSPACE_ID,
            role: WORKSPACE_ROLES.BROKERAGE_OWNER,
            status: 'active',
          },
        ];
      },
    },
    audit: async () => {
      throw auditFailure;
    },
  });
  await assert.rejects(
    failingAudit.service.createWorkspace({
      userId: USER_ID.toHexString(),
      name: 'North Realty',
      requestId: REQUEST_ID,
    }),
    auditFailure,
  );
  assert.equal(auditSession.ended, true);
});

test('workspace listing returns only active memberships in active workspaces', async () => {
  const activeMembership = {
    _id: MEMBERSHIP_ID,
    userId: USER_ID,
    workspaceId: WORKSPACE_ID,
    role: WORKSPACE_ROLES.AGENT,
    status: 'active',
  };
  const inactiveWorkspaceMembership = {
    _id: new mongoose.Types.ObjectId(),
    userId: USER_ID,
    workspaceId: OTHER_WORKSPACE_ID,
    role: WORKSPACE_ROLES.FINANCE_OPERATIONS,
    status: 'active',
  };
  const { service } = makeWorkspaceService({
    membershipModel: {
      find(filter) {
        assert.equal(filter.userId, USER_ID);
        assert.equal(filter.status, 'active');
        return leanResult([activeMembership, inactiveWorkspaceMembership]);
      },
    },
    workspaceModel: {
      find(filter) {
        assert.deepEqual(filter._id.$in, [
          WORKSPACE_ID,
          OTHER_WORKSPACE_ID,
        ]);
        assert.equal(filter.status, 'active');
        return leanResult([
          {
            _id: WORKSPACE_ID,
            name: 'North Realty',
            status: 'active',
          },
          {
            _id: OTHER_WORKSPACE_ID,
            name: 'Suspended Realty',
            status: 'suspended',
          },
        ]);
      },
    },
  });

  const workspaces = await service.listUserWorkspaces(USER_ID.toHexString());
  assert.equal(workspaces.length, 1);
  assert.equal(workspaces[0].workspace.name, 'North Realty');
  assert.equal(workspaces[0].membership.role, WORKSPACE_ROLES.AGENT);
});

test('workspace details return only an active workspace summary', async () => {
  const { service } = makeWorkspaceService({
    workspaceModel: {
      findOne(filter) {
        assert.equal(filter._id.toHexString(), WORKSPACE_ID.toHexString());
        assert.equal(filter.status, 'active');
        return leanResult({
          _id: WORKSPACE_ID,
          name: 'North Realty',
          status: 'active',
          createdAt: new Date('2026-12-01T10:00:00.000Z'),
          updatedAt: new Date('2026-12-02T10:00:00.000Z'),
          createdBy: USER_ID,
        });
      },
    },
  });

  assert.deepEqual(
    await service.getWorkspaceDetails(WORKSPACE_ID.toHexString()),
    {
      id: WORKSPACE_ID.toHexString(),
      name: 'North Realty',
      status: 'active',
      createdAt: new Date('2026-12-01T10:00:00.000Z'),
      updatedAt: new Date('2026-12-02T10:00:00.000Z'),
    },
  );
  await assert.rejects(
    service.getWorkspaceDetails('not-an-object-id'),
    (error) => error.code === 'WORKSPACE_NOT_FOUND',
  );
});

test('workspace membership validation requires eligible user, active membership, and active workspace', async () => {
  const activeMembership = {
    _id: MEMBERSHIP_ID,
    userId: USER_ID,
    workspaceId: WORKSPACE_ID,
    role: WORKSPACE_ROLES.AGENT,
    status: 'active',
  };
  let workspaceStatus = 'active';
  const { service } = makeWorkspaceService({
    membershipModel: {
      findOne(filter) {
        assert.equal(filter.userId, USER_ID);
        assert.equal(
          filter.workspaceId.toHexString(),
          WORKSPACE_ID.toHexString(),
        );
        assert.equal(filter.status, 'active');
        return leanResult(activeMembership);
      },
    },
    workspaceModel: {
      findOne(filter) {
        assert.equal(
          filter._id.toHexString(),
          WORKSPACE_ID.toHexString(),
        );
        assert.equal(filter.status, 'active');
        return leanResult({
          _id: WORKSPACE_ID,
          status: workspaceStatus,
        });
      },
    },
  });

  assert.deepEqual(
    await service.validateWorkspaceMembership(
      USER_ID.toHexString(),
      WORKSPACE_ID.toHexString(),
    ),
    {
      id: MEMBERSHIP_ID.toHexString(),
      userId: USER_ID.toHexString(),
      workspaceId: WORKSPACE_ID.toHexString(),
      role: WORKSPACE_ROLES.AGENT,
      status: 'active',
    },
  );

  workspaceStatus = 'suspended';
  assert.equal(
    await service.validateWorkspaceMembership(
      USER_ID.toHexString(),
      WORKSPACE_ID.toHexString(),
    ),
    null,
  );
  assert.equal(
    await service.validateWorkspaceMembership(
      USER_ID.toHexString(),
      'not-an-object-id',
    ),
    null,
  );
});

test('workspace membership validation fails closed for cross-user or inactive membership data', async () => {
  const { service } = makeWorkspaceService({
    membershipModel: {
      findOne() {
        return leanResult({
          _id: MEMBERSHIP_ID,
          userId: OTHER_USER_ID,
          workspaceId: WORKSPACE_ID,
          role: WORKSPACE_ROLES.AGENT,
          status: 'active',
        });
      },
    },
  });

  assert.equal(
    await service.validateWorkspaceMembership(
      USER_ID.toHexString(),
      WORKSPACE_ID.toHexString(),
    ),
    null,
  );

  const inactiveMembership = makeWorkspaceService({
    membershipModel: {
      findOne() {
        return leanResult({
          _id: MEMBERSHIP_ID,
          userId: USER_ID,
          workspaceId: WORKSPACE_ID,
          role: WORKSPACE_ROLES.AGENT,
          status: 'suspended',
        });
      },
    },
  });
  assert.equal(
    await inactiveMembership.service.validateWorkspaceMembership(
      USER_ID.toHexString(),
      WORKSPACE_ID.toHexString(),
    ),
    null,
  );
});
