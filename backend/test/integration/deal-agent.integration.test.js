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

const REQUEST_ID = 'request-deal-batch2';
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

// B3: Lost reason persistence and validation
test('B3: Lost transition trims reason, persists it in history and audit', async () => {
  const owner = await createUser('owner-b3@example.com');
  const workspace = await createWorkspace('Workspace B3', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);

  const created = await dealService.createDeal(
    tenant,
    { dealCode: 'rz-b3-1', title: 'Lost reason deal' },
    REQUEST_ID,
  );

  const reason = '  Client selected another property  ';
  const updated = await dealService.changeDealStatus(
    tenant,
    created.id,
    DEAL_STATUSES.LOST,
    REQUEST_ID,
    reason,
  );

  assert.equal(updated.status, DEAL_STATUSES.LOST);
  assert.equal(updated.statusHistory.length, 2);
  const lostEntry = updated.statusHistory[1];
  assert.equal(lostEntry.toStatus, DEAL_STATUSES.LOST);
  assert.equal(lostEntry.reason, 'Client selected another property');
  assert.equal(lostEntry.fromStatus, DEAL_STATUSES.PROSPECTING);

  const stored = await Deal.findById(created.id).lean();
  const storedLost = stored.statusHistory[1];
  assert.equal(storedLost.reason, 'Client selected another property');

  const auditEvents = await AuditEvent.find({
    targetType: 'Deal',
    targetId: created.id,
    action: 'deal.status_changed',
  }).lean();
  assert.ok(auditEvents.length >= 1);
  const lostAudit = auditEvents.find((e) => e.reason === 'Client selected another property');
  assert.ok(lostAudit);
});

test('B3: Lost transition rejects missing reason and DB remains unchanged', async () => {
  const owner = await createUser('owner-b3-reject@example.com');
  const workspace = await createWorkspace('Workspace B3 Reject', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);

  const created = await dealService.createDeal(
    tenant,
    { dealCode: 'rz-b3-2', title: 'Reject missing reason' },
    REQUEST_ID,
  );

  for (const reason of [undefined, '   ', 42, null]) {
    await assert.rejects(
      dealService.changeDealStatus(
        tenant,
        created.id,
        DEAL_STATUSES.LOST,
        REQUEST_ID,
        reason,
      ),
      { statusCode: 400, code: 'INVALID_DEAL_LOSS_REASON' },
    );
  }

  const stored = await Deal.findById(created.id).lean();
  assert.equal(stored.status, DEAL_STATUSES.PROSPECTING);
  assert.equal(stored.statusHistory.length, 1);

  const auditEvents = await AuditEvent.find({
    targetType: 'Deal',
    targetId: created.id,
    action: 'deal.status_changed',
  }).lean();
  const lostAudits = auditEvents.filter((e) => e.reason && e.reason.length > 0);
  assert.equal(lostAudits.length, 0);
});

test('B3: Lost transition rejects control characters in reason', async () => {
  const owner = await createUser('owner-b3-ctrl@example.com');
  const workspace = await createWorkspace('Workspace B3 Ctrl', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);

  const created = await dealService.createDeal(
    tenant,
    { dealCode: 'rz-b3-3', title: 'Reject control chars' },
    REQUEST_ID,
  );

  await assert.rejects(
    dealService.changeDealStatus(
      tenant,
      created.id,
      DEAL_STATUSES.LOST,
      REQUEST_ID,
      'reason\x00with\x07control',
    ),
    { statusCode: 400, code: 'INVALID_DEAL_LOSS_REASON' },
  );

  const stored = await Deal.findById(created.id).lean();
  assert.equal(stored.status, DEAL_STATUSES.PROSPECTING);
  assert.equal(stored.statusHistory.length, 1);
});

// C1: Agent cannot mutate another member's assigned deal
test('C1: Agent updateDeal on another member assigned deal returns DEAL_NOT_FOUND and DB unchanged', async () => {
  const owner = await createUser('owner-c1@example.com');
  const agent = await createUser('agent-c1@example.com');
  const otherMember = await createUser('other-c1@example.com');

  const workspace = await createWorkspace('Workspace C1', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  await createMembership(workspace._id, agent._id, WORKSPACE_ROLES.AGENT);
  await createMembership(workspace._id, otherMember._id, WORKSPACE_ROLES.AGENT);

  const ownerTenant = await makeTenant(owner._id, workspace._id);
  const agentTenant = await makeTenant(agent._id, workspace._id);

  // Owner creates deal assigned to otherMember
  const created = await dealService.createDeal(
    ownerTenant,
    { dealCode: 'rz-c1-1', title: 'Other member deal', assignedAgentId: otherMember._id },
    REQUEST_ID,
  );

  await assert.rejects(
    dealService.updateDeal(
      agentTenant,
      created.id,
      { title: 'Unauthorized update' },
      REQUEST_ID,
    ),
    { statusCode: 404, code: 'DEAL_NOT_FOUND' },
  );

  const stored = await Deal.findById(created.id).lean();
  assert.equal(stored.title, 'Other member deal');
  assert.equal(stored.assignedAgentId.toHexString(), otherMember._id.toHexString());

  const auditEvents = await AuditEvent.find({
    targetType: 'Deal',
    targetId: created.id,
    action: 'deal.updated',
  }).lean();
  assert.equal(auditEvents.length, 0);
});

test('C1: Agent changeDealStatus on another member assigned deal returns DEAL_NOT_FOUND and DB unchanged', async () => {
  const owner = await createUser('owner-c1-status@example.com');
  const agent = await createUser('agent-c1-status@example.com');
  const otherMember = await createUser('other-c1-status@example.com');

  const workspace = await createWorkspace('Workspace C1 Status', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  await createMembership(workspace._id, agent._id, WORKSPACE_ROLES.AGENT);
  await createMembership(workspace._id, otherMember._id, WORKSPACE_ROLES.AGENT);

  const ownerTenant = await makeTenant(owner._id, workspace._id);
  const agentTenant = await makeTenant(agent._id, workspace._id);

  // Owner creates deal assigned to otherMember
  const created = await dealService.createDeal(
    ownerTenant,
    { dealCode: 'rz-c1-2', title: 'Other member deal status', assignedAgentId: otherMember._id },
    REQUEST_ID,
  );

  await assert.rejects(
    dealService.changeDealStatus(
      agentTenant,
      created.id,
      DEAL_STATUSES.LOST,
      REQUEST_ID,
      'Client selected another property',
    ),
    { statusCode: 404, code: 'DEAL_NOT_FOUND' },
  );

  const stored = await Deal.findById(created.id).lean();
  assert.equal(stored.status, DEAL_STATUSES.PROSPECTING);
  assert.equal(stored.statusHistory.length, 1);

  const auditEvents = await AuditEvent.find({
    targetType: 'Deal',
    targetId: created.id,
    action: 'deal.status_changed',
  }).lean();
  assert.equal(auditEvents.length, 0);
});

// C2: Agent cannot reassign or clear assignment
test('C2: Agent cannot reassign own deal to another member', async () => {
  const owner = await createUser('owner-c2@example.com');
  const agent = await createUser('agent-c2@example.com');
  const otherMember = await createUser('other-c2@example.com');

  const workspace = await createWorkspace('Workspace C2', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  await createMembership(workspace._id, agent._id, WORKSPACE_ROLES.AGENT);
  await createMembership(workspace._id, otherMember._id, WORKSPACE_ROLES.AGENT);

  const agentTenant = await makeTenant(agent._id, workspace._id);

  const created = await dealService.createDeal(
    agentTenant,
    { dealCode: 'rz-c2-1', title: 'Own deal reassign', assignedAgentId: agent._id },
    REQUEST_ID,
  );

  await assert.rejects(
    dealService.updateDeal(
      agentTenant,
      created.id,
      { assignedAgentId: otherMember._id },
      REQUEST_ID,
    ),
    { statusCode: 403, code: 'DEAL_RECORD_SCOPE_DENIED' },
  );

  const stored = await Deal.findById(created.id).lean();
  assert.equal(stored.assignedAgentId.toHexString(), agent._id.toHexString());
});

test('C2: Agent cannot clear own deal assignment', async () => {
  const owner = await createUser('owner-c2-null@example.com');
  const agent = await createUser('agent-c2-null@example.com');
  const otherMember = await createUser('other-c2-null@example.com');

  const workspace = await createWorkspace('Workspace C2 Null', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  await createMembership(workspace._id, agent._id, WORKSPACE_ROLES.AGENT);
  await createMembership(workspace._id, otherMember._id, WORKSPACE_ROLES.AGENT);

  const agentTenant = await makeTenant(agent._id, workspace._id);

  const created = await dealService.createDeal(
    agentTenant,
    { dealCode: 'rz-c2-2', title: 'Own deal clear', assignedAgentId: agent._id },
    REQUEST_ID,
  );

  await assert.rejects(
    dealService.updateDeal(
      agentTenant,
      created.id,
      { assignedAgentId: null },
      REQUEST_ID,
    ),
    { statusCode: 403, code: 'DEAL_RECORD_SCOPE_DENIED' },
  );

  const stored = await Deal.findById(created.id).lean();
  assert.equal(stored.assignedAgentId.toHexString(), agent._id.toHexString());
});

// C3: Agent cannot create a deal assigned to another member
test('C3: Agent createDeal with another member assignedAgentId returns 403 and no deal persisted', async () => {
  const owner = await createUser('owner-c3@example.com');
  const agent = await createUser('agent-c3@example.com');
  const otherMember = await createUser('other-c3@example.com');

  const workspace = await createWorkspace('Workspace C3', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  await createMembership(workspace._id, agent._id, WORKSPACE_ROLES.AGENT);
  await createMembership(workspace._id, otherMember._id, WORKSPACE_ROLES.AGENT);

  const agentTenant = await makeTenant(agent._id, workspace._id);

  await assert.rejects(
    dealService.createDeal(
      agentTenant,
      { dealCode: 'rz-c3-1', title: 'Create assigned to other', assignedAgentId: otherMember._id },
      REQUEST_ID,
    ),
    { statusCode: 403, code: 'DEAL_RECORD_SCOPE_DENIED' },
  );

  const deals = await Deal.find({ workspaceId: workspace._id }).lean();
  assert.equal(deals.length, 0);
});