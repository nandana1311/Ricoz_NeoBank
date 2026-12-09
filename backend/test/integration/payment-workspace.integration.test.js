const assert = require('node:assert/strict');
const { test, before, after, beforeEach } = require('node:test');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

const PaymentEvent = require('../../src/models/payment-event.model');
const CommissionArrangement = require('../../src/models/commission-arrangement.model');
const User = require('../../src/models/user.model');
const Workspace = require('../../src/models/workspace.model');
const Membership = require('../../src/models/membership.model');
const Deal = require('../../src/models/deal.model');
const { WORKSPACE_ROLES } = require('../../src/config/authorization');
const { COMMISSION_STATUSES } = require('../../src/config/commission-lifecycle');
const { DEAL_STATUSES } = require('../../src/config/deal-lifecycle');
const { createPaymentService } = require('../../src/services/payment.service');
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

const REQUEST_ID = 'request-payment-integration';
const VERIFIED_AT = new Date('2026-01-01T00:00:00.000Z');

let replicaSet;
let replicaSetHost;
let replicaSetPort;
let workspaceService;
let dealService;
let commissionService;
let paymentService;
let requireWorkspaceMembership;

before(async () => {
  replicaSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  process.env.MONGODB_TEST_URI = replicaSet.getUri(ALLOWED_TEST_DB_NAME);
  const parsed = new URL(process.env.MONGODB_TEST_URI);
  replicaSetHost = parsed.hostname;
  replicaSetPort = Number(parsed.port);
  await mongoose.connect(process.env.MONGODB_TEST_URI, {
    serverSelectionTimeoutMS: 10000,
  });

  await Promise.all([
    User.createIndexes(),
    Workspace.createIndexes(),
    Membership.createIndexes(),
    Deal.createIndexes(),
    CommissionArrangement.createIndexes(),
    PaymentEvent.createIndexes(),
  ]);

  workspaceService = createWorkspaceService();
  dealService = createDealService();
  commissionService = createCommissionService();
  paymentService = createPaymentService();
  requireWorkspaceMembership = createRequireWorkspaceMembership({
    membershipService: workspaceService,
  });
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

beforeEach(async () => {
  await Promise.all([
    PaymentEvent.deleteMany({}),
    CommissionArrangement.deleteMany({}),
    Deal.deleteMany({}),
    Membership.deleteMany({}),
    Workspace.deleteMany({}),
    User.deleteMany({}),
  ]);
});

async function createUser(email) {
  const passwordHash = await hashPassword('test-password');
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

function fixedCommissionInput(ownerId) {
  return {
    method: 'fixed',
    splitMethod: 'fixed_amount',
    currency: 'INR',
    amount: '50000.00',
    splits: [{ userId: ownerId.toString(), amount: '50000.00' }],
  };
}

async function createDealAndConfirmedCommission(tenant, dealCode, title, ownerId) {
  const deal = await dealService.createDeal(tenant, { dealCode, title }, REQUEST_ID);
  const commission = await commissionService.createCommission(
    tenant,
    deal.id,
    fixedCommissionInput(ownerId),
    REQUEST_ID,
  );
  const confirmed = await commissionService.confirmCommission(
    tenant,
    commission.id,
    1,
    REQUEST_ID,
  );
  return { deal, commission: confirmed };
}

// A2: Payment workspace isolation
test('A2-1: Payment belonging to Workspace A cannot be read by Workspace B', async () => {
  const ownerA = await createUser('owner-a-pay@example.com');
  const ownerB = await createUser('owner-b-pay@example.com');

  const workspaceA = await createWorkspace('Workspace A Pay', ownerA._id);
  const workspaceB = await createWorkspace('Workspace B Pay', ownerB._id);
  await createMembership(workspaceA._id, ownerA._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  await createMembership(workspaceB._id, ownerB._id, WORKSPACE_ROLES.BROKERAGE_OWNER);

  const tenantA = await makeTenant(ownerA._id, workspaceA._id);
  const tenantB = await makeTenant(ownerB._id, workspaceB._id);

  const { commission: commissionA } = await createDealAndConfirmedCommission(
    tenantA,
    'rz-a-pay-1',
    'A Commission',
    ownerA._id,
  );

  await paymentService.recordPayment(
    tenantA,
    commissionA.id,
    { amount: '10000.00', paidAt: '2026-01-15T00:00:00.000Z' },
    REQUEST_ID,
  );

  await assert.rejects(
    paymentService.recordPayment(
      tenantB,
      commissionA.id,
      { amount: '10000.00', paidAt: '2026-01-15T00:00:00.000Z' },
      REQUEST_ID,
    ),
    { statusCode: 404, code: 'COMMISSION_NOT_FOUND' },
  );

  await assert.rejects(
    paymentService.listPayments(tenantB, commissionA.id, { page: 1, limit: 20 }),
    { statusCode: 404, code: 'COMMISSION_NOT_FOUND' },
  );

  await assert.rejects(
    paymentService.getOutstanding(tenantB, commissionA.id),
    { statusCode: 404, code: 'COMMISSION_NOT_FOUND' },
  );
});

test('A2-2: Payment listing returns only records belonging to the active workspace', async () => {
  const ownerA = await createUser('owner-a-list@example.com');
  const ownerB = await createUser('owner-b-list@example.com');

  const workspaceA = await createWorkspace('Workspace A List', ownerA._id);
  const workspaceB = await createWorkspace('Workspace B List', ownerB._id);
  await createMembership(workspaceA._id, ownerA._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  await createMembership(workspaceB._id, ownerB._id, WORKSPACE_ROLES.BROKERAGE_OWNER);

  const tenantA = await makeTenant(ownerA._id, workspaceA._id);
  const tenantB = await makeTenant(ownerB._id, workspaceB._id);

  const { commission: commissionA } = await createDealAndConfirmedCommission(
    tenantA,
    'rz-a-list-1',
    'A Commission List',
    ownerA._id,
  );
  const { commission: commissionB } = await createDealAndConfirmedCommission(
    tenantB,
    'rz-b-list-1',
    'B Commission List',
    ownerB._id,
  );

  await paymentService.recordPayment(
    tenantA,
    commissionA.id,
    { amount: '10000.00', paidAt: '2026-01-15T00:00:00.000Z' },
    REQUEST_ID,
  );
  await paymentService.recordPayment(
    tenantB,
    commissionB.id,
    { amount: '20000.00', paidAt: '2026-01-20T00:00:00.000Z' },
    REQUEST_ID,
  );

  const paymentsA = await paymentService.listPayments(tenantA, commissionA.id, {
    page: 1,
    limit: 20,
  });
  assert.equal(paymentsA.payments.length, 1);
  assert.equal(paymentsA.payments[0].amount, '10000.00');

  const paymentsB = await paymentService.listPayments(tenantB, commissionB.id, {
    page: 1,
    limit: 20,
  });
  assert.equal(paymentsB.payments.length, 1);
  assert.equal(paymentsB.payments[0].amount, '20000.00');
});

test('A2-3: Outstanding amount is workspace-scoped', async () => {
  const ownerA = await createUser('owner-a-outstanding@example.com');
  const ownerB = await createUser('owner-b-outstanding@example.com');

  const workspaceA = await createWorkspace('Workspace A Outstanding', ownerA._id);
  const workspaceB = await createWorkspace('Workspace B Outstanding', ownerB._id);
  await createMembership(workspaceA._id, ownerA._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  await createMembership(workspaceB._id, ownerB._id, WORKSPACE_ROLES.BROKERAGE_OWNER);

  const tenantA = await makeTenant(ownerA._id, workspaceA._id);
  const tenantB = await makeTenant(ownerB._id, workspaceB._id);

  const { commission: commissionA } = await createDealAndConfirmedCommission(
    tenantA,
    'rz-a-out-1',
    'A Outstanding',
    ownerA._id,
  );
  const { commission: commissionB } = await createDealAndConfirmedCommission(
    tenantB,
    'rz-b-out-1',
    'B Outstanding',
    ownerB._id,
  );

  await paymentService.recordPayment(
    tenantA,
    commissionA.id,
    { amount: '30000.00', paidAt: '2026-01-15T00:00:00.000Z' },
    REQUEST_ID,
  );

  const outstandingA = await paymentService.getOutstanding(tenantA, commissionA.id);
  assert.equal(outstandingA.outstanding, '20000.00');
  assert.equal(outstandingA.confirmed, '50000.00');
  assert.equal(outstandingA.received, '30000.00');
  assert.equal(outstandingA.corrections, '0.00');

  const outstandingB = await paymentService.getOutstanding(tenantB, commissionB.id);
  assert.equal(outstandingB.outstanding, '50000.00');
  assert.equal(outstandingB.received, '0.00');
});

// A3: Payment membership validation
test('A3-1: Non-member is rejected when recording payment', async () => {
  const owner = await createUser('owner-member@example.com');
  const nonMember = await createUser('non-member@example.com');

  const workspace = await createWorkspace('Workspace Member', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);

  const tenantOwner = await makeTenant(owner._id, workspace._id);
  const { commission } = await createDealAndConfirmedCommission(
    tenantOwner,
    'rz-member-1',
    'Member Commission',
    owner._id,
  );

  const nonMemberReq = {
    auth: { user: { id: nonMember._id } },
    params: { workspaceId: workspace._id },
  };
  let middlewareError;
  await requireWorkspaceMembership(nonMemberReq, {}, (error) => {
    middlewareError = error;
  });
  assert.ok(middlewareError);
  assert.equal(middlewareError.statusCode, 403);
  assert.equal(middlewareError.code, 'WORKSPACE_ACCESS_DENIED');
});

test('A3-2: Suspended membership is rejected', async () => {
  const owner = await createUser('owner-suspended@example.com');
  const suspended = await createUser('suspended@example.com');

  const workspace = await createWorkspace('Workspace Suspended', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  await createMembership(
    workspace._id,
    suspended._id,
    WORKSPACE_ROLES.AGENT,
    'suspended',
  );

  const suspendedReq = {
    auth: { user: { id: suspended._id } },
    params: { workspaceId: workspace._id },
  };
  let middlewareError;
  await requireWorkspaceMembership(suspendedReq, {}, (error) => {
    middlewareError = error;
  });
  assert.ok(middlewareError);
  assert.equal(middlewareError.statusCode, 403);
  assert.equal(middlewareError.code, 'WORKSPACE_ACCESS_DENIED');
});

// Partial payments and outstanding derivation
test('Partial payments correctly reduce outstanding', async () => {
  const owner = await createUser('owner-partial-int@example.com');
  const workspace = await createWorkspace('Workspace Partial Int', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);

  const { commission } = await createDealAndConfirmedCommission(
    tenant,
    'rz-partial-int-1',
    'Partial Int',
    owner._id,
  );

  let outstanding = await paymentService.getOutstanding(tenant, commission.id);
  assert.equal(outstanding.outstanding, '50000.00');
  assert.equal(outstanding.received, '0.00');

  await paymentService.recordPayment(
    tenant,
    commission.id,
    { amount: '20000.00', paidAt: '2026-01-15T00:00:00.000Z' },
    REQUEST_ID,
  );

  outstanding = await paymentService.getOutstanding(tenant, commission.id);
  assert.equal(outstanding.outstanding, '30000.00');
  assert.equal(outstanding.received, '20000.00');

  await paymentService.recordPayment(
    tenant,
    commission.id,
    { amount: '15000.00', paidAt: '2026-01-20T00:00:00.000Z' },
    REQUEST_ID,
  );

  outstanding = await paymentService.getOutstanding(tenant, commission.id);
  assert.equal(outstanding.outstanding, '15000.00');
  assert.equal(outstanding.received, '35000.00');
});

// Idempotency key prevents duplicate payments - same payload returns existing payment
test('Duplicate idempotency key with same payload returns existing payment', async () => {
  const owner = await createUser('owner-idem-int@example.com');
  const workspace = await createWorkspace('Workspace Idem Int', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);

  const { commission } = await createDealAndConfirmedCommission(
    tenant,
    'rz-idem-int-1',
    'Idem Int',
    owner._id,
  );

  const payment1 = await paymentService.recordPayment(
    tenant,
    commission.id,
    {
      amount: '10000.00',
      paidAt: '2026-01-15T00:00:00.000Z',
      idempotencyKey: 'idem-key-integration-123',
    },
    REQUEST_ID,
  );

  const payment2 = await paymentService.recordPayment(
    tenant,
    commission.id,
    {
      amount: '10000.00',
      paidAt: '2026-01-15T00:00:00.000Z',
      idempotencyKey: 'idem-key-integration-123',
    },
    REQUEST_ID,
  );

  assert.equal(payment2.id, payment1.id);
  assert.equal(payment2.idempotencyKey, 'idem-key-integration-123');
  assert.equal(payment2.amount, '10000.00');
});

// Idempotency key with different payload returns conflict
test('Duplicate idempotency key with different payload returns conflict', async () => {
  const owner = await createUser('owner-idem-conflict-int@example.com');
  const workspace = await createWorkspace('Workspace Idem Conflict Int', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);

  const { commission } = await createDealAndConfirmedCommission(
    tenant,
    'rz-idem-conflict-int-1',
    'Idem Conflict Int',
    owner._id,
  );

  await paymentService.recordPayment(
    tenant,
    commission.id,
    {
      amount: '10000.00',
      paidAt: '2026-01-15T00:00:00.000Z',
      idempotencyKey: 'idem-key-conflict-int',
    },
    REQUEST_ID,
  );

  await assert.rejects(
    paymentService.recordPayment(
      tenant,
      commission.id,
      {
        amount: '20000.00', // Different amount
        paidAt: '2026-01-15T00:00:00.000Z',
        idempotencyKey: 'idem-key-conflict-int',
      },
      REQUEST_ID,
    ),
    { statusCode: 409, code: 'IDEMPOTENCY_KEY_CONFLICT' },
  );
});

// Audit events are created
test('Payment recording creates audit event', async () => {
  const owner = await createUser('owner-audit@example.com');
  const workspace = await createWorkspace('Workspace Audit', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);

  const { commission } = await createDealAndConfirmedCommission(
    tenant,
    'rz-audit-1',
    'Audit Commission',
    owner._id,
  );

  const payment = await paymentService.recordPayment(
    tenant,
    commission.id,
    { amount: '10000.00', paidAt: '2026-01-15T00:00:00.000Z' },
    REQUEST_ID,
  );

  const AuditEvent = require('../../src/models/audit-event.model');
  const audits = await AuditEvent.find({
    action: 'payment.recorded',
    targetId: payment.id,
  }).lean();

  assert.equal(audits.length, 1);
  assert.ok(audits[0].workspaceId);
  assert.ok(audits[0].actorId);
  assert.equal(audits[0].action, 'payment.recorded');
  assert.ok(audits[0].after.amount);
  assert.equal(audits[0].after.amount, '10000.00');
});

// Concurrency: two payments with different idempotency keys exceeding outstanding
test('Concurrent payments exceeding outstanding are limited to confirmed amount', async () => {
  const owner = await createUser('owner-concurrent-exceed@example.com');
  const workspace = await createWorkspace('Workspace Concurrent Exceed', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);

  const { commission } = await createDealAndConfirmedCommission(
    tenant,
    'rz-concurrent-exceed-1',
    'Concurrent Exceed',
    owner._id,
  );

  // Commission amount is 50000.00, try to pay 30000 + 30000 = 60000 concurrently
  const payment1Promise = paymentService.recordPayment(
    tenant,
    commission.id,
    { amount: '30000.00', paidAt: '2026-01-15T00:00:00.000Z', idempotencyKey: 'concurrent-exceed-1' },
    REQUEST_ID,
  );
  const payment2Promise = paymentService.recordPayment(
    tenant,
    commission.id,
    { amount: '30000.00', paidAt: '2026-01-15T00:00:00.000Z', idempotencyKey: 'concurrent-exceed-2' },
    REQUEST_ID,
  );

  const results = await Promise.allSettled([payment1Promise, payment2Promise]);

  // Exactly one should succeed, one should fail with PAYMENT_EXCEEDS_OUTSTANDING or CONCURRENT_PAYMENT_CONFLICT
  const fulfilled = results.filter((r) => r.status === 'fulfilled');
  const rejected = results.filter((r) => r.status === 'rejected');

  assert.equal(fulfilled.length, 1, 'Exactly one payment should succeed');
  assert.equal(rejected.length, 1, 'Exactly one payment should fail');

  // Total received should not exceed confirmed amount
  const outstanding = await paymentService.getOutstanding(tenant, commission.id);
  assert.ok(
    Number(outstanding.received.replace('.', '')) <= Number(outstanding.confirmed.replace('.', '')),
    'Total received must not exceed confirmed amount',
  );
});

// Concurrency: two payments within outstanding both succeed
test('Concurrent payments within outstanding both succeed', async () => {
  const owner = await createUser('owner-concurrent-within@example.com');
  const workspace = await createWorkspace('Workspace Concurrent Within', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);

  const { commission } = await createDealAndConfirmedCommission(
    tenant,
    'rz-concurrent-within-1',
    'Concurrent Within',
    owner._id,
  );

  // Commission amount is 50000.00, try to pay 10000 + 15000 = 25000 concurrently (within limit)
  const payment1Promise = paymentService.recordPayment(
    tenant,
    commission.id,
    { amount: '10000.00', paidAt: '2026-01-15T00:00:00.000Z', idempotencyKey: 'concurrent-within-1' },
    REQUEST_ID,
  );
  const payment2Promise = paymentService.recordPayment(
    tenant,
    commission.id,
    { amount: '15000.00', paidAt: '2026-01-15T00:00:00.000Z', idempotencyKey: 'concurrent-within-2' },
    REQUEST_ID,
  );

  const results = await Promise.allSettled([payment1Promise, payment2Promise]);

  // Both should succeed
  const fulfilled = results.filter((r) => r.status === 'fulfilled');
  const rejected = results.filter((r) => r.status === 'rejected');

  assert.equal(fulfilled.length, 2, 'Both payments should succeed');
  assert.equal(rejected.length, 0, 'No payment should fail');

  const outstanding = await paymentService.getOutstanding(tenant, commission.id);
  assert.equal(outstanding.received, '25000.00');
  assert.equal(outstanding.outstanding, '25000.00');
});

// Concurrency: failed payment does not leave paymentVersion incremented
test('Failed payment rolls back paymentVersion increment', async () => {
  const owner = await createUser('owner-concurrent-fail@example.com');
  const workspace = await createWorkspace('Workspace Concurrent Fail', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);

  const { commission } = await createDealAndConfirmedCommission(
    tenant,
    'rz-concurrent-fail-1',
    'Concurrent Fail',
    owner._id,
  );

  // First, make a valid payment
  await paymentService.recordPayment(
    tenant,
    commission.id,
    { amount: '10000.00', paidAt: '2026-01-15T00:00:00.000Z', idempotencyKey: 'fail-test-1' },
    REQUEST_ID,
  );

  // Get the commission to check paymentVersion
  const CommissionArrangement = require('../../src/models/commission-arrangement.model');
  const commBefore = await CommissionArrangement.findOne({ arrangementId: commission.id, isCurrent: true }).lean();
  const versionBefore = commBefore.paymentVersion;

  // Try to make a payment that exceeds outstanding (should fail)
  // Outstanding is now 40000, try to pay 50000
  await assert.rejects(
    paymentService.recordPayment(
      tenant,
      commission.id,
      { amount: '50000.00', paidAt: '2026-01-20T00:00:00.000Z', idempotencyKey: 'fail-test-2' },
      REQUEST_ID,
    ),
    { statusCode: 409, code: 'PAYMENT_EXCEEDS_OUTSTANDING' },
  );

  // Check paymentVersion was NOT incremented by the failed attempt
  const commAfter = await CommissionArrangement.findOne({ arrangementId: commission.id, isCurrent: true }).lean();
  assert.equal(commAfter.paymentVersion, versionBefore, 'paymentVersion should not be incremented on failed payment');
});

// Concurrency: audit failure rolls back payment and version
test('Audit failure rolls back payment and version update', async () => {
  const owner = await createUser('owner-audit-fail@example.com');
  const workspace = await createWorkspace('Workspace Audit Fail', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);

  const { commission } = await createDealAndConfirmedCommission(
    tenant,
    'rz-audit-fail-1',
    'Audit Fail',
    owner._id,
  );

  // Create a payment service with a failing audit function
  const { createPaymentService } = require('../../src/services/payment.service');
  const failingAudit = async () => {
    throw new Error('Audit service unavailable');
  };
  const paymentServiceWithFailingAudit = createPaymentService({ audit: failingAudit });

  // Get initial version
  const CommissionArrangement = require('../../src/models/commission-arrangement.model');
  const commBefore = await CommissionArrangement.findOne({ arrangementId: commission.id, isCurrent: true }).lean();
  const versionBefore = commBefore.paymentVersion;

  // Try to record payment - should fail due to audit failure
  await assert.rejects(
    paymentServiceWithFailingAudit.recordPayment(
      tenant,
      commission.id,
      { amount: '10000.00', paidAt: '2026-01-15T00:00:00.000Z', idempotencyKey: 'audit-fail-1' },
      REQUEST_ID,
    ),
    { message: 'Audit service unavailable' },
  );

  // Check no payment was created
  const PaymentEvent = require('../../src/models/payment-event.model');
  const payments = await PaymentEvent.find({ arrangementId: commission.id, idempotencyKey: 'audit-fail-1' }).lean();
  assert.equal(payments.length, 0, 'No payment should be created when audit fails');

  // Check version was not incremented
  const commAfter = await CommissionArrangement.findOne({ arrangementId: commission.id, isCurrent: true }).lean();
  assert.equal(commAfter.paymentVersion, versionBefore, 'paymentVersion should not be incremented when audit fails');
});