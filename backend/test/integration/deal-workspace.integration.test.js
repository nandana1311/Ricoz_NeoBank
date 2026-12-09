const assert = require('node:assert/strict');
const { after, before, beforeEach, test } = require('node:test');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

const User = require('../../src/models/user.model');
const Workspace = require('../../src/models/workspace.model');
const Membership = require('../../src/models/membership.model');
const Deal = require('../../src/models/deal.model');
const AuditEvent = require('../../src/models/audit-event.model');
const { WORKSPACE_ROLES } = require('../../src/config/authorization');
const { DEAL_STATUSES } = require('../../src/config/deal-lifecycle');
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

const REQUEST_ID = 'request-deal-integration';
const VERIFIED_AT = new Date('2026-01-01T00:00:00.000Z');

let replicaSet;
let replicaSetHost;
let replicaSetPort;
let workspaceService;
let dealService;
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
    AuditEvent.createIndexes(),
  ]);

  workspaceService = createWorkspaceService();
  dealService = createDealService();
  requireWorkspaceMembership = createRequireWorkspaceMembership({
    membershipService: workspaceService,
  });
});

beforeEach(async () => {
  await Promise.all([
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

async function createMembership(workspaceId, userId, role) {
  const [membership] = await Membership.create([
    {
      workspaceId,
      userId,
      role,
      status: 'active',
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

test('A1: each member retrieves and lists only their own workspace deals', async () => {
  const ownerA = await createUser('owner-a@example.com');
  const memberA = await createUser('member-a@example.com');
  const ownerB = await createUser('owner-b@example.com');

  const workspaceA = await createWorkspace('Workspace A', ownerA._id);
  const workspaceB = await createWorkspace('Workspace B', ownerB._id);
  await createMembership(workspaceA._id, ownerA._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  await createMembership(workspaceA._id, memberA._id, WORKSPACE_ROLES.AGENT);
  await createMembership(workspaceB._id, ownerB._id, WORKSPACE_ROLES.BROKERAGE_OWNER);

  const tenantA = await makeTenant(memberA._id, workspaceA._id);
  const tenantB = await makeTenant(ownerB._id, workspaceB._id);

  const dealA = await dealService.createDeal(
    tenantA,
    { dealCode: 'rz-a-1', title: 'Deal in workspace A' },
    REQUEST_ID,
  );
  const dealB = await dealService.createDeal(
    tenantB,
    { dealCode: 'rz-b-1', title: 'Deal in workspace B' },
    REQUEST_ID,
  );

  const listA = await dealService.listDeals(tenantA, { page: 1, limit: 20 });
  assert.equal(listA.deals.length, 1);
  assert.equal(listA.deals[0].id, dealA.id);
  assert.ok(listA.deals.every((deal) => deal.workspaceId === workspaceA._id.toHexString()));

  const listB = await dealService.listDeals(tenantB, { page: 1, limit: 20 });
  assert.equal(listB.deals.length, 1);
  assert.equal(listB.deals[0].id, dealB.id);
  assert.ok(listB.deals.every((deal) => deal.workspaceId === workspaceB._id.toHexString()));

  const fetchedA = await dealService.getDeal(tenantA, dealA.id);
  assert.equal(fetchedA.dealCode, 'RZ-A-1');

  await assert.rejects(dealService.getDeal(tenantA, dealB.id), {
    statusCode: 404,
    code: 'DEAL_NOT_FOUND',
  });
  await assert.rejects(dealService.getDeal(tenantB, dealA.id), {
    statusCode: 404,
    code: 'DEAL_NOT_FOUND',
  });

  const persisted = await Deal.findById(dealB.id).lean();
  assert.equal(persisted.workspaceId.toHexString(), workspaceB._id.toHexString());
});

test('B1: created deal is persisted with normalized code, initial status and history', async () => {
  const owner = await createUser('owner-b1@example.com');
  const workspace = await createWorkspace('Workspace B1', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);

  const created = await dealService.createDeal(
    tenant,
    { dealCode: '  rz-b1-1  ', title: '  Persisted deal  ' },
    REQUEST_ID,
  );

  assert.equal(created.dealCode, 'RZ-B1-1');
  assert.equal(created.title, 'Persisted deal');
  assert.equal(created.status, DEAL_STATUSES.PROSPECTING);

  const stored = await Deal.findById(created.id).lean();
  assert.ok(stored);
  assert.equal(stored.dealCode, 'RZ-B1-1');
  assert.equal(stored.status, DEAL_STATUSES.PROSPECTING);
  assert.equal(stored.statusHistory.length, 1);
  const initial = stored.statusHistory[0];
  assert.equal(initial.fromStatus, null);
  assert.equal(initial.toStatus, DEAL_STATUSES.PROSPECTING);
  assert.equal(initial.changedBy.toHexString(), owner._id.toHexString());
  assert.ok(initial.changedAt instanceof Date);
  assert.ok(!Number.isNaN(initial.changedAt.getTime()));

  const fetched = await dealService.getDeal(tenant, created.id);
  assert.equal(fetched.dealCode, 'RZ-B1-1');
  assert.equal(fetched.status, DEAL_STATUSES.PROSPECTING);
  assert.equal(fetched.statusHistory.length, 1);
  assert.equal(fetched.statusHistory[0].changedBy, owner._id.toHexString());
});

test('B2: status transitions append ordered history and update final status', async () => {
  const owner = await createUser('owner-b2@example.com');
  const workspace = await createWorkspace('Workspace B2', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);

  const created = await dealService.createDeal(
    tenant,
    { dealCode: 'rz-b2-1', title: 'Lifecycle deal' },
    REQUEST_ID,
  );

  const qualified = await dealService.changeDealStatus(
    tenant,
    created.id,
    DEAL_STATUSES.QUALIFIED,
    REQUEST_ID,
  );
  assert.equal(qualified.status, DEAL_STATUSES.QUALIFIED);

  const negotiation = await dealService.changeDealStatus(
    tenant,
    created.id,
    DEAL_STATUSES.NEGOTIATION,
    REQUEST_ID,
  );
  assert.equal(negotiation.status, DEAL_STATUSES.NEGOTIATION);

  const stored = await Deal.findById(created.id).lean();
  assert.equal(stored.status, DEAL_STATUSES.NEGOTIATION);
  assert.equal(stored.statusHistory.length, 3);

  assert.deepEqual(
    stored.statusHistory.map((entry) => [entry.fromStatus, entry.toStatus]),
    [
      [null, DEAL_STATUSES.PROSPECTING],
      [DEAL_STATUSES.PROSPECTING, DEAL_STATUSES.QUALIFIED],
      [DEAL_STATUSES.QUALIFIED, DEAL_STATUSES.NEGOTIATION],
    ],
  );
  for (const entry of stored.statusHistory) {
    assert.equal(entry.changedBy.toHexString(), owner._id.toHexString());
    assert.ok(entry.changedAt instanceof Date && !Number.isNaN(entry.changedAt.getTime()));
  }
});

test('B4: legacy history entry without reason is retrieved compatibly', async () => {
  const owner = await createUser('owner-b4@example.com');
  const workspace = await createWorkspace('Workspace B4', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);

  const legacyHistory = [
    {
      fromStatus: null,
      toStatus: DEAL_STATUSES.PROSPECTING,
      changedBy: owner._id,
      changedAt: new Date('2025-12-01T00:00:00.000Z'),
    },
    {
      fromStatus: DEAL_STATUSES.PROSPECTING,
      toStatus: DEAL_STATUSES.QUALIFIED,
      changedBy: owner._id,
      changedAt: new Date('2025-12-02T00:00:00.000Z'),
    },
  ];

  const [legacy] = await Deal.create([
    {
      workspaceId: workspace._id,
      dealCode: 'RZ-B4-1',
      title: 'Legacy history deal',
      status: DEAL_STATUSES.QUALIFIED,
      statusHistory: legacyHistory,
      createdBy: owner._id,
      updatedBy: owner._id,
    },
  ]);

  const stored = await Deal.findById(legacy._id).lean();
  assert.ok(stored.statusHistory.every((entry) => entry.reason === undefined));

  const fetched = await dealService.getDeal(tenant, legacy._id);
  assert.equal(fetched.id, legacy._id.toHexString());
  assert.equal(fetched.status, DEAL_STATUSES.QUALIFIED);
  assert.equal(fetched.statusHistory.length, 2);
  assert.ok(fetched.statusHistory.every((entry) => entry.reason === null));
  assert.deepEqual(
    fetched.statusHistory.map((entry) => [entry.fromStatus, entry.toStatus]),
    [
      [null, DEAL_STATUSES.PROSPECTING],
      [DEAL_STATUSES.PROSPECTING, DEAL_STATUSES.QUALIFIED],
    ],
  );
});