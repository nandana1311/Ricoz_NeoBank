const assert = require('node:assert/strict');
const { test, before, after, beforeEach } = require('node:test');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const { MONGOOSE_TEST_OPTIONS } = require('./test-helpers');

const PaymentEvent = require('../src/models/payment-event.model');
const CommissionArrangement = require('../src/models/commission-arrangement.model');
const User = require('../src/models/user.model');
const Workspace = require('../src/models/workspace.model');
const Membership = require('../src/models/membership.model');
const Deal = require('../src/models/deal.model');
const { WORKSPACE_ROLES } = require('../src/config/authorization');
const { COMMISSION_STATUSES } = require('../src/config/commission-lifecycle');
const { DEAL_STATUSES } = require('../src/config/deal-lifecycle');
const { createPaymentService } = require('../src/services/payment.service');
const { createCommissionService } = require('../src/services/commission.service');
const { createDealService } = require('../src/services/deal.service');
const { createWorkspaceService } = require('../src/services/workspace.service');
const { hashPassword } = require('../src/services/password.service');
const {
  createRequireWorkspaceMembership,
  requireTenantContext,
} = require('../src/middleware/tenant-context');

const REQUEST_ID = 'request-payment-test';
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
  const uri = replicaSet.getUri('ricoz_integration_test');
  const parsed = new URL(uri);
  replicaSetHost = parsed.hostname;
  replicaSetPort = Number(parsed.port);
  await mongoose.connect(uri, MONGOOSE_TEST_OPTIONS);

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

test('PaymentEvent model validates required fields', async () => {
  const owner = await createUser('owner-model@example.com');
  const workspace = await createWorkspace('Workspace Model', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);
  const { commission } = await createDealAndConfirmedCommission(tenant, 'rz-model-1', 'Model test', owner._id);

  await assert.rejects(
    PaymentEvent.create([{
      workspaceId: workspace._id,
      arrangementId: commission.id,
      currency: 'INR',
      paidAt: new Date(),
      createdBy: owner._id,
    }]),
    { name: 'ValidationError' },
  );
});

test('PaymentEvent model rejects negative amount', async () => {
  const owner = await createUser('owner-neg@example.com');
  const workspace = await createWorkspace('Workspace Neg', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);
  const { commission } = await createDealAndConfirmedCommission(tenant, 'rz-neg-1', 'Neg test', owner._id);

  await assert.rejects(
    PaymentEvent.create([{
      workspaceId: workspace._id,
      arrangementId: commission.id,
      amount: mongoose.Types.Decimal128.fromString('-100.00'),
      currency: 'INR',
      paidAt: new Date(),
      createdBy: owner._id,
    }]),
    { name: 'ValidationError' },
  );
});

test('PaymentEvent model rejects zero amount', async () => {
  const owner = await createUser('owner-zero@example.com');
  const workspace = await createWorkspace('Workspace Zero', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);
  const { commission } = await createDealAndConfirmedCommission(tenant, 'rz-zero-1', 'Zero test', owner._id);

  await assert.rejects(
    PaymentEvent.create([{
      workspaceId: workspace._id,
      arrangementId: commission.id,
      amount: mongoose.Types.Decimal128.fromString('0.00'),
      currency: 'INR',
      paidAt: new Date(),
      createdBy: owner._id,
    }]),
    { name: 'ValidationError' },
  );
});

test('PaymentEvent model accepts positive amount', async () => {
  const owner = await createUser('owner-pos@example.com');
  const workspace = await createWorkspace('Workspace Pos', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);
  const { commission } = await createDealAndConfirmedCommission(tenant, 'rz-pos-1', 'Pos test', owner._id);

  const [payment] = await PaymentEvent.create([{
    workspaceId: workspace._id,
    arrangementId: commission.id,
    amount: mongoose.Types.Decimal128.fromString('10000.00'),
    currency: 'INR',
    paidAt: new Date('2026-01-15T00:00:00.000Z'),
    createdBy: owner._id,
  }]);

  assert.equal(payment.amount.toString(), '10000.00');
  assert.equal(payment.eventType, 'receipt');
  assert.equal(payment.correctionOfPaymentId, null);
});

test('PaymentEvent model enforces correction link for correction events', async () => {
  const owner = await createUser('owner-corr-link@example.com');
  const workspace = await createWorkspace('Workspace CorrLink', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);
  const { commission } = await createDealAndConfirmedCommission(tenant, 'rz-corr-link-1', 'Corr link test', owner._id);

  await assert.rejects(
    PaymentEvent.create([{
      workspaceId: workspace._id,
      arrangementId: commission.id,
      amount: mongoose.Types.Decimal128.fromString('1000.00'),
      currency: 'INR',
      paidAt: new Date(),
      eventType: 'correction',
      createdBy: owner._id,
    }]),
    { name: 'ValidationError' },
  );
});

test('PaymentEvent model rejects correctionOfPaymentId for receipt events', async () => {
  const owner = await createUser('owner-receipt-corr@example.com');
  const workspace = await createWorkspace('Workspace ReceiptCorr', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);
  const { commission } = await createDealAndConfirmedCommission(tenant, 'rz-receipt-corr-1', 'Receipt corr test', owner._id);

  await assert.rejects(
    PaymentEvent.create([{
      workspaceId: workspace._id,
      arrangementId: commission.id,
      amount: mongoose.Types.Decimal128.fromString('1000.00'),
      currency: 'INR',
      paidAt: new Date(),
      eventType: 'receipt',
      correctionOfPaymentId: new mongoose.Types.ObjectId(),
      createdBy: owner._id,
    }]),
    { name: 'ValidationError' },
  );
});

async function createDealAndProvisionalCommission(tenant, dealCode, title, ownerId) {
  const deal = await dealService.createDeal(tenant, { dealCode, title }, REQUEST_ID);
  const commission = await commissionService.createCommission(
    tenant,
    deal.id,
    fixedCommissionInput(ownerId),
    REQUEST_ID,
  );
  return { deal, commission };
}

test('service rejects payment against provisional commission', async () => {
  const owner = await createUser('owner-prov@example.com');
  const workspace = await createWorkspace('Workspace Prov', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);
  const { commission } = await createDealAndProvisionalCommission(tenant, 'rz-prov-1', 'Prov test', owner._id);

  await assert.rejects(
    paymentService.recordPayment(
      tenant,
      commission.id,
      { amount: '10000.00', paidAt: '2026-01-15T00:00:00.000Z' },
      REQUEST_ID,
    ),
    { statusCode: 409, code: 'COMMISSION_NOT_CONFIRMED' },
  );
});

test('service rejects payment exceeding outstanding', async () => {
  const owner = await createUser('owner-exceed@example.com');
  const workspace = await createWorkspace('Workspace Exceed', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);
  const { commission } = await createDealAndConfirmedCommission(tenant, 'rz-exceed-1', 'Exceed test', owner._id);

  await assert.rejects(
    paymentService.recordPayment(
      tenant,
      commission.id,
      { amount: '60000.00', paidAt: '2026-01-15T00:00:00.000Z' },
      REQUEST_ID,
    ),
    { statusCode: 409, code: 'PAYMENT_EXCEEDS_OUTSTANDING' },
  );
});

test('service accepts partial payment and updates outstanding', async () => {
  const owner = await createUser('owner-partial@example.com');
  const workspace = await createWorkspace('Workspace Partial', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);
  const { commission } = await createDealAndConfirmedCommission(tenant, 'rz-partial-1', 'Partial test', owner._id);

  const payment1 = await paymentService.recordPayment(
    tenant,
    commission.id,
    { amount: '20000.00', paidAt: '2026-01-15T00:00:00.000Z' },
    REQUEST_ID,
  );
  assert.equal(payment1.amount, '20000.00');

  const outstanding1 = await paymentService.getOutstanding(tenant, commission.id);
  assert.equal(outstanding1.outstanding, '30000.00');

  const payment2 = await paymentService.recordPayment(
    tenant,
    commission.id,
    { amount: '15000.00', paidAt: '2026-01-20T00:00:00.000Z' },
    REQUEST_ID,
  );
  assert.equal(payment2.amount, '15000.00');

  const outstanding2 = await paymentService.getOutstanding(tenant, commission.id);
  assert.equal(outstanding2.outstanding, '15000.00');
});

test('service returns existing payment on duplicate idempotency key with same payload', async () => {
  const owner = await createUser('owner-idem@example.com');
  const workspace = await createWorkspace('Workspace Idem', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);
  const { commission } = await createDealAndConfirmedCommission(tenant, 'rz-idem-1', 'Idem test', owner._id);

  const payment1 = await paymentService.recordPayment(
    tenant,
    commission.id,
    {
      amount: '10000.00',
      paidAt: '2026-01-15T00:00:00.000Z',
      idempotencyKey: 'idem-key-123',
    },
    REQUEST_ID,
  );

  const payment2 = await paymentService.recordPayment(
    tenant,
    commission.id,
    {
      amount: '10000.00',
      paidAt: '2026-01-15T00:00:00.000Z',
      idempotencyKey: 'idem-key-123',
    },
    REQUEST_ID,
  );

  // Idempotent retry: returns the same payment
  assert.equal(payment2.id, payment1.id);
  assert.equal(payment2.idempotencyKey, 'idem-key-123');
  assert.equal(payment2.amount, '10000.00');
});

test('service rejects duplicate idempotency key with different payload', async () => {
  const owner = await createUser('owner-idem-conflict@example.com');
  const workspace = await createWorkspace('Workspace Idem Conflict', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);
  const { commission } = await createDealAndConfirmedCommission(tenant, 'rz-idem-conflict-1', 'Idem conflict test', owner._id);

  await paymentService.recordPayment(
    tenant,
    commission.id,
    {
      amount: '10000.00',
      paidAt: '2026-01-15T00:00:00.000Z',
      idempotencyKey: 'idem-key-conflict',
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
        idempotencyKey: 'idem-key-conflict',
      },
      REQUEST_ID,
    ),
    { statusCode: 409, code: 'IDEMPOTENCY_KEY_CONFLICT' },
  );
});

test('service lists payments with pagination', async () => {
  const owner = await createUser('owner-list@example.com');
  const workspace = await createWorkspace('Workspace List', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);
  const { commission } = await createDealAndConfirmedCommission(tenant, 'rz-list-1', 'List test', owner._id);

  await paymentService.recordPayment(
    tenant,
    commission.id,
    { amount: '10000.00', paidAt: '2026-01-15T00:00:00.000Z' },
    REQUEST_ID,
  );
  await paymentService.recordPayment(
    tenant,
    commission.id,
    { amount: '15000.00', paidAt: '2026-01-20T00:00:00.000Z' },
    REQUEST_ID,
  );

  const result = await paymentService.listPayments(tenant, commission.id, { page: 1, limit: 20 });
  assert.equal(result.payments.length, 2);
  assert.equal(result.pagination.total, 2);
});

test('service rejects payment for another workspace commission', async () => {
  const ownerA = await createUser('owner-a-ws@example.com');
  const ownerB = await createUser('owner-b-ws@example.com');

  const workspaceA = await createWorkspace('Workspace A WS', ownerA._id);
  const workspaceB = await createWorkspace('Workspace B WS', ownerB._id);
  await createMembership(workspaceA._id, ownerA._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  await createMembership(workspaceB._id, ownerB._id, WORKSPACE_ROLES.BROKERAGE_OWNER);

  const tenantA = await makeTenant(ownerA._id, workspaceA._id);
  const tenantB = await makeTenant(ownerB._id, workspaceB._id);

  const { commission: commissionA } = await createDealAndConfirmedCommission(tenantA, 'rz-ws-a-1', 'A commission', ownerA._id);

  await assert.rejects(
    paymentService.recordPayment(
      tenantB,
      commissionA.id,
      { amount: '10000.00', paidAt: '2026-01-15T00:00:00.000Z' },
      REQUEST_ID,
    ),
    { statusCode: 404, code: 'COMMISSION_NOT_FOUND' },
  );
});

test('service rejects payment without amount', async () => {
  const owner = await createUser('owner-no-amt@example.com');
  const workspace = await createWorkspace('Workspace NoAmt', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);
  const { commission } = await createDealAndConfirmedCommission(tenant, 'rz-no-amt-1', 'No amt test', owner._id);

  await assert.rejects(
    paymentService.recordPayment(
      tenant,
      commission.id,
      { paidAt: '2026-01-15T00:00:00.000Z' },
      REQUEST_ID,
    ),
    { statusCode: 400, code: 'INVALID_PAYMENT_REQUEST' },
  );
});

test('service rejects payment without paidAt', async () => {
  const owner = await createUser('owner-no-date@example.com');
  const workspace = await createWorkspace('Workspace NoDate', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);
  const { commission } = await createDealAndConfirmedCommission(tenant, 'rz-no-date-1', 'No date test', owner._id);

  await assert.rejects(
    paymentService.recordPayment(
      tenant,
      commission.id,
      { amount: '10000.00' },
      REQUEST_ID,
    ),
    { statusCode: 400, code: 'INVALID_PAYMENT_REQUEST' },
  );
});

test('service rejects payment with invalid paidAt format', async () => {
  const owner = await createUser('owner-bad-date@example.com');
  const workspace = await createWorkspace('Workspace BadDate', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);
  const { commission } = await createDealAndConfirmedCommission(tenant, 'rz-bad-date-1', 'Bad date test', owner._id);

  await assert.rejects(
    paymentService.recordPayment(
      tenant,
      commission.id,
      { amount: '10000.00', paidAt: 'not-a-date' },
      REQUEST_ID,
    ),
    { statusCode: 400, code: 'INVALID_PAYMENT_REQUEST' },
  );
});

// Idempotency key: same key in different workspace should be allowed
test('idempotency key allowed in different workspace', async () => {
  const ownerA = await createUser('owner-idem-ws-a@example.com');
  const ownerB = await createUser('owner-idem-ws-b@example.com');

  const workspaceA = await createWorkspace('Workspace Idem WS A', ownerA._id);
  const workspaceB = await createWorkspace('Workspace Idem WS B', ownerB._id);
  await createMembership(workspaceA._id, ownerA._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  await createMembership(workspaceB._id, ownerB._id, WORKSPACE_ROLES.BROKERAGE_OWNER);

  const tenantA = await makeTenant(ownerA._id, workspaceA._id);
  const tenantB = await makeTenant(ownerB._id, workspaceB._id);

  const { commission: commissionA } = await createDealAndConfirmedCommission(tenantA, 'rz-idem-ws-a-1', 'A Commission', ownerA._id);
  const { commission: commissionB } = await createDealAndConfirmedCommission(tenantB, 'rz-idem-ws-b-1', 'B Commission', ownerB._id);

  const paymentA = await paymentService.recordPayment(
    tenantA,
    commissionA.id,
    { amount: '10000.00', paidAt: '2026-01-15T00:00:00.000Z', idempotencyKey: 'same-key' },
    REQUEST_ID,
  );
  assert.equal(paymentA.idempotencyKey, 'same-key');

  const paymentB = await paymentService.recordPayment(
    tenantB,
    commissionB.id,
    { amount: '20000.00', paidAt: '2026-01-15T00:00:00.000Z', idempotencyKey: 'same-key' },
    REQUEST_ID,
  );
  assert.equal(paymentB.idempotencyKey, 'same-key');
  assert.notEqual(paymentA.id, paymentB.id);
});

// Idempotency key: same key in different arrangement should be allowed
test('idempotency key allowed in different arrangement', async () => {
  const owner = await createUser('owner-idem-arr@example.com');
  const workspace = await createWorkspace('Workspace Idem Arr', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);

  const { commission: commission1 } = await createDealAndConfirmedCommission(tenant, 'rz-idem-arr-1', 'Commission 1', owner._id);
  const { commission: commission2 } = await createDealAndConfirmedCommission(tenant, 'rz-idem-arr-2', 'Commission 2', owner._id);

  const payment1 = await paymentService.recordPayment(
    tenant,
    commission1.id,
    { amount: '10000.00', paidAt: '2026-01-15T00:00:00.000Z', idempotencyKey: 'same-key-arr' },
    REQUEST_ID,
  );
  assert.equal(payment1.idempotencyKey, 'same-key-arr');

  const payment2 = await paymentService.recordPayment(
    tenant,
    commission2.id,
    { amount: '20000.00', paidAt: '2026-01-15T00:00:00.000Z', idempotencyKey: 'same-key-arr' },
    REQUEST_ID,
  );
  assert.equal(payment2.idempotencyKey, 'same-key-arr');
  assert.notEqual(payment1.id, payment2.id);
});

// Missing idempotency key should not cause unique index collision
test('payments without idempotency key are allowed', async () => {
  const owner = await createUser('owner-no-idem@example.com');
  const workspace = await createWorkspace('Workspace No Idem', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);

  const { commission } = await createDealAndConfirmedCommission(tenant, 'rz-no-idem-1', 'No Idem', owner._id);

  const payment1 = await paymentService.recordPayment(
    tenant,
    commission.id,
    { amount: '10000.00', paidAt: '2026-01-15T00:00:00.000Z' },
    REQUEST_ID,
  );
  assert.equal(payment1.idempotencyKey, null);

  const payment2 = await paymentService.recordPayment(
    tenant,
    commission.id,
    { amount: '15000.00', paidAt: '2026-01-20T00:00:00.000Z' },
    REQUEST_ID,
  );
  assert.equal(payment2.idempotencyKey, null);
  assert.notEqual(payment1.id, payment2.id);
});

// Empty/whitespace idempotency key should be rejected
test('empty idempotency key is rejected', async () => {
  const owner = await createUser('owner-empty-idem@example.com');
  const workspace = await createWorkspace('Workspace Empty Idem', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);

  const { commission } = await createDealAndConfirmedCommission(tenant, 'rz-empty-idem-1', 'Empty Idem', owner._id);

  await assert.rejects(
    paymentService.recordPayment(
      tenant,
      commission.id,
      { amount: '10000.00', paidAt: '2026-01-15T00:00:00.000Z', idempotencyKey: '' },
      REQUEST_ID,
    ),
    { statusCode: 400, code: 'INVALID_PAYMENT_REQUEST' },
  );

  await assert.rejects(
    paymentService.recordPayment(
      tenant,
      commission.id,
      { amount: '10000.00', paidAt: '2026-01-15T00:00:00.000Z', idempotencyKey: '   ' },
      REQUEST_ID,
    ),
    { statusCode: 400, code: 'INVALID_PAYMENT_REQUEST' },
  );
});

// User notes should remain unchanged and separate from idempotency key
test('user notes are preserved separately from idempotency key', async () => {
  const owner = await createUser('owner-notes@example.com');
  const workspace = await createWorkspace('Workspace Notes', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);

  const { commission } = await createDealAndConfirmedCommission(tenant, 'rz-notes-1', 'Notes Test', owner._id);

  const payment = await paymentService.recordPayment(
    tenant,
    commission.id,
    { amount: '10000.00', paidAt: '2026-01-15T00:00:00.000Z', idempotencyKey: 'idem-key-notes', notes: 'User provided note' },
    REQUEST_ID,
  );

  assert.equal(payment.idempotencyKey, 'idem-key-notes');
  assert.equal(payment.notes, 'User provided note');

  const payments = await paymentService.listPayments(tenant, commission.id, { page: 1, limit: 20 });
  assert.equal(payments.payments[0].idempotencyKey, 'idem-key-notes');
  assert.equal(payments.payments[0].notes, 'User provided note');
});

// PaymentEvent model: idempotencyKey field validation
test('PaymentEvent model validates idempotencyKey field', async () => {
  const owner = await createUser('owner-idem-model@example.com');
  const workspace = await createWorkspace('Workspace Idem Model', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);
  const { commission } = await createDealAndConfirmedCommission(tenant, 'rz-idem-model-1', 'Idem Model', owner._id);

  // Valid idempotencyKey
  const [payment1] = await PaymentEvent.create([{
    workspaceId: workspace._id,
    arrangementId: commission.id,
    amount: mongoose.Types.Decimal128.fromString('10000.00'),
    currency: 'INR',
    paidAt: new Date('2026-01-15T00:00:00.000Z'),
    idempotencyKey: 'valid-key',
    createdBy: owner._id,
  }]);
  assert.equal(payment1.idempotencyKey, 'valid-key');

  // Invalid idempotencyKey with control characters
  await assert.rejects(
    PaymentEvent.create([{
      workspaceId: workspace._id,
      arrangementId: commission.id,
      amount: mongoose.Types.Decimal128.fromString('10000.00'),
      currency: 'INR',
      paidAt: new Date('2026-01-15T00:00:00.000Z'),
      idempotencyKey: 'invalid\u0000key',
      createdBy: owner._id,
    }]),
    { name: 'ValidationError' },
  );
});

// Immutability: updateOne should be rejected
test('PaymentEvent updateOne is rejected', async () => {
  const owner = await createUser('owner-immut-update@example.com');
  const workspace = await createWorkspace('Workspace Immut Update', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);
  const { commission } = await createDealAndConfirmedCommission(tenant, 'rz-immut-update-1', 'Immut Update', owner._id);

  const [payment] = await PaymentEvent.create([{
    workspaceId: workspace._id,
    arrangementId: commission.id,
    amount: mongoose.Types.Decimal128.fromString('10000.00'),
    currency: 'INR',
    paidAt: new Date('2026-01-15T00:00:00.000Z'),
    createdBy: owner._id,
  }]);

  await assert.rejects(
    PaymentEvent.updateOne({ _id: payment._id }, { $set: { notes: 'hacked' } }),
    { message: 'Payment events are immutable after creation.' },
  );
});

// Immutability: updateMany should be rejected
test('PaymentEvent updateMany is rejected', async () => {
  const owner = await createUser('owner-immut-updatemany@example.com');
  const workspace = await createWorkspace('Workspace Immut UpdateMany', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);
  const { commission } = await createDealAndConfirmedCommission(tenant, 'rz-immut-updatemany-1', 'Immut UpdateMany', owner._id);

  await PaymentEvent.create([{
    workspaceId: workspace._id,
    arrangementId: commission.id,
    amount: mongoose.Types.Decimal128.fromString('10000.00'),
    currency: 'INR',
    paidAt: new Date('2026-01-15T00:00:00.000Z'),
    createdBy: owner._id,
  }]);

  await assert.rejects(
    PaymentEvent.updateMany({ workspaceId: workspace._id }, { $set: { notes: 'hacked' } }),
    { message: 'Payment events are immutable after creation.' },
  );
});

// Immutability: findOneAndUpdate should be rejected
test('PaymentEvent findOneAndUpdate is rejected', async () => {
  const owner = await createUser('owner-immut-fouau@example.com');
  const workspace = await createWorkspace('Workspace Immut FOUAU', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);
  const { commission } = await createDealAndConfirmedCommission(tenant, 'rz-immut-fouau-1', 'Immut FOUAU', owner._id);

  const [payment] = await PaymentEvent.create([{
    workspaceId: workspace._id,
    arrangementId: commission.id,
    amount: mongoose.Types.Decimal128.fromString('10000.00'),
    currency: 'INR',
    paidAt: new Date('2026-01-15T00:00:00.000Z'),
    createdBy: owner._id,
  }]);

  await assert.rejects(
    PaymentEvent.findOneAndUpdate({ _id: payment._id }, { $set: { notes: 'hacked' } }),
    { message: 'Payment events are immutable after creation.' },
  );
});

// Immutability: findOneAndReplace should be rejected
test('PaymentEvent findOneAndReplace is rejected', async () => {
  const owner = await createUser('owner-immut-fouar@example.com');
  const workspace = await createWorkspace('Workspace Immut FOUAR', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);
  const { commission } = await createDealAndConfirmedCommission(tenant, 'rz-immut-fouar-1', 'Immut FOUAR', owner._id);

  const [payment] = await PaymentEvent.create([{
    workspaceId: workspace._id,
    arrangementId: commission.id,
    amount: mongoose.Types.Decimal128.fromString('10000.00'),
    currency: 'INR',
    paidAt: new Date('2026-01-15T00:00:00.000Z'),
    createdBy: owner._id,
  }]);

  await assert.rejects(
    PaymentEvent.findOneAndReplace({ _id: payment._id }, { amount: mongoose.Types.Decimal128.fromString('99999.00') }),
    { message: 'Payment events are immutable after creation.' },
  );
});

// Immutability: replaceOne should be rejected
test('PaymentEvent replaceOne is rejected', async () => {
  const owner = await createUser('owner-immut-replace@example.com');
  const workspace = await createWorkspace('Workspace Immut Replace', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);
  const { commission } = await createDealAndConfirmedCommission(tenant, 'rz-immut-replace-1', 'Immut Replace', owner._id);

  const [payment] = await PaymentEvent.create([{
    workspaceId: workspace._id,
    arrangementId: commission.id,
    amount: mongoose.Types.Decimal128.fromString('10000.00'),
    currency: 'INR',
    paidAt: new Date('2026-01-15T00:00:00.000Z'),
    createdBy: owner._id,
  }]);

  await assert.rejects(
    PaymentEvent.replaceOne({ _id: payment._id }, { amount: mongoose.Types.Decimal128.fromString('99999.00') }),
    { message: 'Payment events are immutable after creation.' },
  );
});

// Immutability: document deleteOne should be rejected
test('PaymentEvent document deleteOne is rejected', async () => {
  const owner = await createUser('owner-immut-docdel@example.com');
  const workspace = await createWorkspace('Workspace Immut DocDel', owner._id);
  await createMembership(workspace._id, owner._id, WORKSPACE_ROLES.BROKERAGE_OWNER);
  const tenant = await makeTenant(owner._id, workspace._id);
  const { commission } = await createDealAndConfirmedCommission(tenant, 'rz-immut-docdel-1', 'Immut DocDel', owner._id);

  const [payment] = await PaymentEvent.create([{
    workspaceId: workspace._id,
    arrangementId: commission.id,
    amount: mongoose.Types.Decimal128.fromString('10000.00'),
    currency: 'INR',
    paidAt: new Date('2026-01-15T00:00:00.000Z'),
    createdBy: owner._id,
  }]);

  await assert.rejects(
    payment.deleteOne(),
    { message: 'Payment events are immutable after creation.' },
  );
});