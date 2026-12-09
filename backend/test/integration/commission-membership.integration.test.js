const assert = require('node:assert/strict');
const { after, before, beforeEach, test } = require('node:test');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

const User = require('../../src/models/user.model');
const Workspace = require('../../src/models/workspace.model');
const Membership = require('../../src/models/membership.model');
const Deal = require('../../src/models/deal.model');
const CommissionArrangement = require('../../src/models/commission-arrangement.model');
const AuditEvent = require('../../src/models/audit-event.model');
const { WORKSPACE_ROLES } = require('../../src/config/authorization');
const { COMMISSION_STATUSES } = require('../../src/config/commission-lifecycle');
const { DEAL_STATUSES } = require('../../src/config/deal-lifecycle');
const { createCommissionService } = require('../../src/services/commission.service');
const { createDealService } = require('../../src/services/deal.service');
const { createWorkspaceService } = require('../../src/services/workspace.service');
const { hashPassword } = require('../../src/services/password.service');
const {
  createRequireWorkspaceMembership,
  requireTenantContext,
} = require('../../src/middleware/tenant-context');
const {
  ALLOWED_TEST_DB_NAME,
  integrationTestConfig,
  assertSafeToDropDatabase,
} = require('../helpers/integration-db');

const REQUEST_ID = 'request-commission-integration';
const VERIFIED_AT = new Date('2026-01-01T00:00:00.000Z');

let replicaSet;
let replicaSetHost;
let replicaSetPort;
let workspaceService;
let dealService;
let commissionService;
let requireWorkspaceMembership;

before(async () => {
  replicaSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  process.env.MONGODB_TEST_URI = replicaSet.getUri(ALLOWED_TEST_DB_NAME);
  const parsed = new URL(process.env.MONGODB_TEST_URI);
  replicaSetHost = parsed.hostname;
  replicaSetPort = Number(parsed.port);

  const config = integrationTestConfig();
  await mongoose.connect(config.uri, {
    serverSelectionTimeoutMS: config.serverSelectionTimeoutMS,
  });

  await Promise.all([
    User.createIndexes(),
    Workspace.createIndexes(),
    Membership.createIndexes(),
    Deal.createIndexes(),
    CommissionArrangement.createIndexes(),
    AuditEvent.createIndexes(),
  ]);

  workspaceService = createWorkspaceService();
  dealService = createDealService();
  commissionService = createCommissionService();
  requireWorkspaceMembership = createRequireWorkspaceMembership({
    membershipService: workspaceService,
  });
});

beforeEach(async () => {
  await Promise.all([
    CommissionArrangement.deleteMany({}),
    Deal.deleteMany({}),
    Membership.deleteMany({}),
    Workspace.deleteMany({}),
    User.deleteMany({}),
  ]);
});

after(async () => {
  try {
    if (mongoose.connection.readyState === 1) {
      assertSafeToDropDatabase(mongoose.connection, {
        expectedHost: replicaSetHost,
        expectedPort: replicaSetPort,
      });
      await mongoose.connection.dropDatabase();
    }
  } finally {
    await mongoose.disconnect();
    if (replicaSet) {
      await replicaSet.stop();
    }
  }
});

async function createUser(email) {
  const passwordHash = await hashPassword('integration-password');
  const [user] = await User.create([
    {
      emailNormalized: email,
      passwordHash,
      status: 'active',
      emailVerifiedAt: VERIFIED_AT,
    },
  ]);
  return user;
}

async function createWorkspace(name, ownerId) {
  const [workspace] = await Workspace.create([
    { name, status: 'active', createdBy: ownerId },
  ]);
  return workspace;
}

async function createMembership(workspaceId, userId, role, status = 'active') {
  const [membership] = await Membership.create([
    {
      workspaceId,
      userId,
      role,
      status,
      createdBy: userId,
    },
  ]);
  return membership;
}

async function makeTenant(userId, workspaceId) {
  const req = {
    auth: { user: { id: userId } },
    params: { workspaceId },
  };
  let middlewareError;
  await requireWorkspaceMembership(req, {}, (error) => {
    middlewareError = error;
  });
  if (middlewareError) {
    throw middlewareError;
  }
  await requireTenantContext(req, {}, (error) => {
    middlewareError = error;
  });
  if (middlewareError) {
    throw middlewareError;
  }
  return req.tenantContext;
}

function fixedCommissionInput() {
  return {
    method: 'fixed',
    currency: 'INR',
    amount: '50000.00',
    splits: [],
  };
}

async function createDealAndCommission(tenant, dealCode, title) {
  const deal = await dealService.createDeal(tenant, { dealCode, title }, REQUEST_ID);
  const commission = await commissionService.createCommission(
    tenant,
    deal.id,
    fixedCommissionInput(),
    REQUEST_ID,
  );
  return { deal, commission };
}

// A2: Commission workspace isolation
test('A2-1: Commission belonging to Workspace A cannot be read by Workspace B', async () => {
  const ownerA = await createUser('owner-a-comm@example.com');
  const ownerB = await createUser('owner-b-comm@example.com');

  const workspaceA = await createWorkspace('Workspace A Commission', ownerA._id);
  const workspaceB = await createWorkspace('Workspace B Commission', ownerB._id);
  await createMembership(workspaceA._id, ownerA._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  await createMembership(workspaceB._id, ownerB._id, WORKSPACE_ROLES.BROKERAGE_OWNER);

  const tenantA = await makeTenant(ownerA._id, workspaceA._id);
  const tenantB = await makeTenant(ownerB._id, workspaceB._id);

  const { commission: commissionA } = await createDealAndCommission(tenantA, 'rz-a-1', 'Deal in A');
  const { commission: commissionB } = await createDealAndCommission(tenantB, 'rz-b-1', 'Deal in B');

  const fetchedA = await commissionService.getCommission(tenantA, commissionA.id);
  assert.equal(fetchedA.id, commissionA.id);

  await assert.rejects(
    commissionService.getCommission(tenantA, commissionB.id),
    { statusCode: 404, code: 'COMMISSION_NOT_FOUND' },
  );
  await assert.rejects(
    commissionService.getCommission(tenantB, commissionA.id),
    { statusCode: 404, code: 'COMMISSION_NOT_FOUND' },
  );

  const persisted = await CommissionArrangement.findById(commissionB.id).lean();
  assert.equal(persisted.workspaceId.toHexString(), workspaceB._id.toHexString());
});

test('A2-2: Commission listing returns only records belonging to the active workspace', async () => {
  const ownerA = await createUser('owner-a-list@example.com');
  const ownerB = await createUser('owner-b-list@example.com');

  const workspaceA = await createWorkspace('Workspace A List', ownerA._id);
  const workspaceB = await createWorkspace('Workspace B List', ownerB._id);
  await createMembership(workspaceA._id, ownerA._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  await createMembership(workspaceB._id, ownerB._id, WORKSPACE_ROLES.BROKERAGE_OWNER);

  const tenantA = await makeTenant(ownerA._id, workspaceA._id);
  const tenantB = await makeTenant(ownerB._id, workspaceB._id);

  await createDealAndCommission(tenantA, 'rz-a-1', 'A1');
  await createDealAndCommission(tenantA, 'rz-a-2', 'A2');
  await createDealAndCommission(tenantB, 'rz-b-1', 'B1');

  const listA = await commissionService.listCommissions(tenantA, { page: 1, limit: 20 });
  assert.equal(listA.commissions.length, 2);
  assert.ok(listA.commissions.every((c) => c.workspaceId === workspaceA._id.toHexString()));

  const listB = await commissionService.listCommissions(tenantB, { page: 1, limit: 20 });
  assert.equal(listB.commissions.length, 1);
  assert.ok(listB.commissions.every((c) => c.workspaceId === workspaceB._id.toHexString()));
});

test('A2-3: Commission version/history access cannot cross workspace boundaries', async () => {
  const ownerA = await createUser('owner-a-ver@example.com');
  const ownerB = await createUser('owner-b-ver@example.com');

  const workspaceA = await createWorkspace('Workspace A Version', ownerA._id);
  const workspaceB = await createWorkspace('Workspace B Version', ownerB._id);
  await createMembership(workspaceA._id, ownerA._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  await createMembership(workspaceB._id, ownerB._id, WORKSPACE_ROLES.BROKERAGE_OWNER);

  const tenantA = await makeTenant(ownerA._id, workspaceA._id);
  const tenantB = await makeTenant(ownerB._id, workspaceB._id);

  const { commission: commissionA } = await createDealAndCommission(tenantA, 'rz-a-ver-1', 'Versioned in A');

  await commissionService.amendCommission(
    tenantA,
    commissionA.id,
    {
      ...fixedCommissionInput(),
      expectedVersion: 1,
      reason: 'Amend v1',
    },
    REQUEST_ID,
  );

  await assert.rejects(
    commissionService.listCommissionVersions(tenantB, commissionA.id, { page: 1, limit: 20 }),
    { statusCode: 404, code: 'COMMISSION_NOT_FOUND' },
  );

  const versionsA = await commissionService.listCommissionVersions(tenantA, commissionA.id, { page: 1, limit: 20 });
  assert.equal(versionsA.versions.length, 2);
  assert.ok(versionsA.versions.every((v) => v.workspaceId === workspaceA._id.toHexString()));
});

test('A2-4: Unauthorized access follows existing error behavior (404 not found)', async () => {
  const ownerA = await createUser('owner-a-404@example.com');
  const ownerB = await createUser('owner-b-404@example.com');

  const workspaceA = await createWorkspace('Workspace A 404', ownerA._id);
  const workspaceB = await createWorkspace('Workspace B 404', ownerB._id);
  await createMembership(workspaceA._id, ownerA._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  await createMembership(workspaceB._id, ownerB._id, WORKSPACE_ROLES.BROKERAGE_OWNER);

  const tenantA = await makeTenant(ownerA._id, workspaceA._id);
  const tenantB = await makeTenant(ownerB._id, workspaceB._id);

  const { commission: commissionA } = await createDealAndCommission(tenantA, 'rz-a-404', 'A commission');

  await assert.rejects(
    commissionService.getCommission(tenantB, commissionA.id),
    { statusCode: 404, code: 'COMMISSION_NOT_FOUND' },
  );
  await assert.rejects(
    commissionService.listCommissionVersions(tenantB, commissionA.id, { page: 1, limit: 20 }),
    { statusCode: 404, code: 'COMMISSION_NOT_FOUND' },
  );
  await assert.rejects(
    commissionService.amendCommission(tenantB, commissionA.id, {
      ...fixedCommissionInput(),
      expectedVersion: 1,
      reason: 'Unauthorized amend',
    }, REQUEST_ID),
    { statusCode: 404, code: 'COMMISSION_NOT_FOUND' },
  );
  await assert.rejects(
    commissionService.confirmCommission(tenantB, commissionA.id, 1, REQUEST_ID),
    { statusCode: 404, code: 'COMMISSION_NOT_FOUND' },
  );
});

test('A2-5: Rejected access does not modify underlying database records', async () => {
  const ownerA = await createUser('owner-a-no-mod@example.com');
  const ownerB = await createUser('owner-b-no-mod@example.com');

  const workspaceA = await createWorkspace('Workspace A NoMod', ownerA._id);
  const workspaceB = await createWorkspace('Workspace B NoMod', ownerB._id);
  await createMembership(workspaceA._id, ownerA._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  await createMembership(workspaceB._id, ownerB._id, WORKSPACE_ROLES.BROKERAGE_OWNER);

  const tenantA = await makeTenant(ownerA._id, workspaceA._id);
  const tenantB = await makeTenant(ownerB._id, workspaceB._id);

  const { commission: commissionA } = await createDealAndCommission(tenantA, 'rz-a-nomod', 'Original Title');

  await assert.rejects(
    commissionService.amendCommission(tenantB, commissionA.id, {
      ...fixedCommissionInput(),
      amount: '99999.99',
      expectedVersion: 1,
      reason: 'Unauthorized amend',
    }, REQUEST_ID),
    { statusCode: 404, code: 'COMMISSION_NOT_FOUND' },
  );

  const stored = await CommissionArrangement.findById(commissionA.id).lean();
  assert.equal(stored.amount.toString(), '50000.00');
  assert.equal(stored.version, 1);
  assert.equal(stored.isCurrent, true);

  const versions = await commissionService.listCommissionVersions(tenantA, commissionA.id, { page: 1, limit: 20 });
  assert.equal(versions.versions.length, 1);
});

// A3: Membership validation
test('A3-1: Non-member is rejected when attempting an operation requiring workspace membership', async () => {
  const owner = await createUser('owner-a3-1@example.com');
  const nonMember = await createUser('non-member-a3-1@example.com');

  const workspace = await createWorkspace('Workspace A3-1', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);

  const ownerTenant = await makeTenant(owner._id, workspace._id);

  const { commission } = await createDealAndCommission(ownerTenant, 'rz-a3-1', 'Owner commission');

  await assert.rejects(
    makeTenant(nonMember._id, workspace._id),
    { statusCode: 403, code: 'WORKSPACE_ACCESS_DENIED' },
  );
});

test('A3-2: Suspended membership is rejected', async () => {
  const owner = await createUser('owner-a3-2@example.com');
  const suspendedUser = await createUser('suspended-a3-2@example.com');

  const workspace = await createWorkspace('Workspace A3-2', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  await createMembership(workspace._id, suspendedUser._id, WORKSPACE_ROLES.AGENT, 'suspended');

  await assert.rejects(
    makeTenant(suspendedUser._id, workspace._id),
    { statusCode: 403, code: 'WORKSPACE_ACCESS_DENIED' },
  );

  const ownerTenant = await makeTenant(owner._id, workspace._id);
  const { commission } = await createDealAndCommission(ownerTenant, 'rz-a3-2', 'Owner commission');

  const stored = await CommissionArrangement.findById(commission.id).lean();
  assert.equal(stored.workspaceId.toHexString(), workspace._id.toHexString());
});

test('A3-3: Inactive membership is rejected', async () => {
  const owner = await createUser('owner-a3-3@example.com');
  const inactiveUser = await createUser('inactive-a3-3@example.com');

  const workspace = await createWorkspace('Workspace A3-3', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);

  const ownerTenant = await makeTenant(owner._id, workspace._id);
  const { commission } = await createDealAndCommission(ownerTenant, 'rz-a3-3', 'Owner commission');

  const stored = await CommissionArrangement.findById(commission.id).lean();
  assert.equal(stored.workspaceId.toHexString(), workspace._id.toHexString());

  await createMembership(workspace._id, inactiveUser._id, WORKSPACE_ROLES.AGENT, 'suspended');

  await assert.rejects(
    makeTenant(inactiveUser._id, workspace._id),
    { statusCode: 403, code: 'WORKSPACE_ACCESS_DENIED' },
  );
});