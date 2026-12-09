const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { test } = require('node:test');
const { WORKSPACE_ROLES } = require('../src/config/authorization');
const { COMMISSION_STATUSES } = require('../src/config/commission-lifecycle');
const CommissionArrangement = require('../src/models/commission-arrangement.model');
const {
  createRequireWorkspaceMembership,
} = require('../src/middleware/tenant-context');
const { createCommissionService } = require('../src/services/commission.service');

const USER_ID = '507f1f77bcf86cd799439011';
const MEMBERSHIP_ID = '507f1f77bcf86cd799439012';
const AGENT_ID = '507f1f77bcf86cd799439013';
const AGENT_MEMBERSHIP_ID = '507f1f77bcf86cd799439015';
const WORKSPACE_ID = '507f191e810c19729de860ea';
const OTHER_WORKSPACE_ID = '507f191e810c19729de860eb';
const DEAL_ID = '507f1f77bcf86cd799439014';
const OTHER_DEAL_ID = '507f1f77bcf86cd799439016';
const REQUEST_ID = 'commission-service-test';
const FIXED_NOW = new Date('2026-12-01T10:00:00.000Z');

function idString(value) {
  return value && typeof value.toHexString === 'function'
    ? value.toHexString()
    : value;
}

function matches(record, filter) {
  for (const [field, expected] of Object.entries(filter)) {
    const actual = record[field];
    if (
      expected &&
      typeof expected === 'object' &&
      !Array.isArray(expected) &&
      !(typeof expected.toHexString === 'function')
    ) {
      if (Object.hasOwn(expected, '$ne')) {
        if (actual === expected.$ne) {
          return false;
        }
        continue;
      }
    }
    if (idString(actual) !== idString(expected)) {
      return false;
    }
  }
  return true;
}

function cloneRecord(record) {
  return {
    ...record,
    statusHistory: (record.statusHistory || []).map((entry) => ({ ...entry })),
    splits: (record.splits || []).map((split) => ({ ...split })),
  };
}

function query(value) {
  let result = value;
  let offset = 0;
  let limit = Number.POSITIVE_INFINITY;
  const chain = {
    session() {
      return chain;
    },
    sort(sortBy) {
      if (Array.isArray(result)) {
        const fields = Object.entries(sortBy);
        result = [...result].sort((left, right) => {
          for (const [field, direction] of fields) {
            const leftValue = left[field];
            const rightValue = right[field];
            const leftComparable =
              leftValue instanceof Date ? leftValue.getTime() : idString(leftValue);
            const rightComparable =
              rightValue instanceof Date
                ? rightValue.getTime()
                : idString(rightValue);
            if (leftComparable < rightComparable) {
              return -direction;
            }
            if (leftComparable > rightComparable) {
              return direction;
            }
          }
          return 0;
        });
      }
      return chain;
    },
    skip(count) {
      offset = count;
      return chain;
    },
    limit(count) {
      limit = count;
      return chain;
    },
    lean() {
      return Promise.resolve(
        Array.isArray(result) ? result.slice(offset, offset + limit) : result,
      );
    },
  };
  return chain;
}

function makeHarness({
  dealRecords,
  membershipRecords,
  auditFailure = false,
  auditFailureAfter = null,
  existingRecords = [],
} = {}) {
  const records = existingRecords.map(cloneRecord);
  const deals = dealRecords || [
    {
      _id: new mongoose.Types.ObjectId(DEAL_ID),
      workspaceId: new mongoose.Types.ObjectId(WORKSPACE_ID),
      status: 'prospecting',
    },
    {
      _id: new mongoose.Types.ObjectId(OTHER_DEAL_ID),
      workspaceId: new mongoose.Types.ObjectId(WORKSPACE_ID),
      status: 'closed',
    },
  ];
  const memberships = membershipRecords || [
    {
      _id: new mongoose.Types.ObjectId(MEMBERSHIP_ID),
      workspaceId: new mongoose.Types.ObjectId(WORKSPACE_ID),
      userId: new mongoose.Types.ObjectId(USER_ID),
      status: 'active',
    },
    {
      _id: new mongoose.Types.ObjectId(AGENT_MEMBERSHIP_ID),
      workspaceId: new mongoose.Types.ObjectId(WORKSPACE_ID),
      userId: new mongoose.Types.ObjectId(AGENT_ID),
      status: 'active',
    },
  ];
  const auditEvents = [];
  const filters = [];
  let transactionCount = 0;
  const session = {
    async withTransaction(operation) {
      transactionCount += 1;
      const recordSnapshot = records.map(cloneRecord);
      const auditLength = auditEvents.length;
      try {
        return await operation();
      } catch (error) {
        records.splice(0, records.length, ...recordSnapshot);
        auditEvents.splice(auditLength);
        throw error;
      }
    },
    async endSession() {},
  };

  const commissionModel = {
    db: {
      async startSession() {
        return session;
      },
    },
    async create(documents, options) {
      assert.equal(options.session, session);
      const document = documents[0];
      if (
        records.some(
          (record) =>
            record.workspaceId.toHexString() ===
              document.workspaceId.toHexString() &&
            record.dealId.toHexString() === document.dealId.toHexString() &&
            record.version === document.version,
        )
      ) {
        const error = new Error('duplicate key');
        error.code = 11000;
        throw error;
      }
      const record = {
        ...document,
        _id: document._id || new mongoose.Types.ObjectId(),
        statusHistory: [...document.statusHistory],
        splits: document.splits.map((split) => ({ ...split })),
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW,
      };
      records.push(record);
      return [record];
    },
    find(filter) {
      filters.push(filter);
      return query(records.filter((record) => matches(record, filter)));
    },
    findOne(filter) {
      filters.push(filter);
      return query(records.find((record) => matches(record, filter)) || null);
    },
    findOneAndUpdate(filter, update, options) {
      filters.push(filter);
      assert.equal(options.session, session);
      const record = records.find((item) => matches(item, filter));
      if (!record) {
        return query(null);
      }
      Object.assign(record, update.$set);
      if (update.$push && update.$push.statusHistory) {
        record.statusHistory.push(update.$push.statusHistory);
      }
      record.updatedAt = new Date(FIXED_NOW.getTime() + 1000);
      return query(record);
    },
    countDocuments(filter) {
      return Promise.resolve(
        records.filter((record) => matches(record, filter)).length,
      );
    },
  };
  const dealModel = {
    findOne(filter) {
      filters.push(filter);
      return query(deals.find((record) => matches(record, filter)) || null);
    },
  };
  const membershipModel = {
    findOne(filter) {
      filters.push(filter);
      return query(
        memberships.find((record) => matches(record, filter)) || null,
      );
    },
  };
  const service = createCommissionService({
    commissionModel,
    dealModel,
    membershipModel,
    audit: async (event, options) => {
      assert.equal(options.session, session);
      if (
        auditFailure ||
        (auditFailureAfter !== null &&
          auditEvents.length >= auditFailureAfter)
      ) {
        throw new Error('audit unavailable');
      }
      auditEvents.push({ event, options });
    },
    clock: () => FIXED_NOW,
  });

  return {
    auditEvents,
    filters,
    records,
    service,
    transactionCount: () => transactionCount,
  };
}

async function makeTenantContext({
  workspaceId = WORKSPACE_ID,
  userId = USER_ID,
  role = WORKSPACE_ROLES.BROKERAGE_OWNER,
} = {}) {
  const req = {
    auth: { user: { id: userId } },
    params: { workspaceId },
  };
  let middlewareError;
  await createRequireWorkspaceMembership({
    membershipService: {
      async validateWorkspaceMembership() {
        return {
          id: MEMBERSHIP_ID,
          userId,
          workspaceId,
          role,
          status: 'active',
        };
      },
    },
  })(req, {}, (error) => {
    middlewareError = error;
  });
  if (middlewareError) {
    throw middlewareError;
  }
  return req.tenantContext;
}

function fixedTerms(overrides = {}) {
  return {
    method: 'fixed',
    amount: '1250.00',
    currency: 'INR',
    ...overrides,
  };
}

function splitTerms(overrides = {}) {
  return fixedTerms({
    splitMethod: 'fixed_amount',
    splits: [
      { userId: AGENT_ID, amount: '1000.00' },
      { userId: USER_ID, amount: '250.00' },
    ],
    ...overrides,
  });
}

async function createCommission(service, tenant, dealId = DEAL_ID, input) {
  return service.createCommission(
    tenant,
    dealId,
    input || fixedTerms(),
    REQUEST_ID,
  );
}

test('Commission schema validates Decimal128 INR fields and tenant-first version indexes', async () => {
  const valid = new CommissionArrangement({
    workspaceId: WORKSPACE_ID,
    dealId: DEAL_ID,
    arrangementId: DEAL_ID,
    version: 1,
    isCurrent: true,
    method: 'fixed',
    amount: mongoose.Types.Decimal128.fromString('1250.00'),
    currency: 'INR',
    statusHistory: [
      {
        fromStatus: null,
        toStatus: COMMISSION_STATUSES.PROVISIONAL,
        changedBy: USER_ID,
        changedAt: FIXED_NOW,
      },
    ],
    createdBy: USER_ID,
    updatedBy: USER_ID,
  });
  await valid.validate();
  assert.equal(valid.amount.toString(), '1250.00');

  const percentage = new CommissionArrangement({
    workspaceId: WORKSPACE_ID,
    dealId: DEAL_ID,
    arrangementId: DEAL_ID,
    version: 1,
    isCurrent: true,
    method: 'percentage',
    amount: mongoose.Types.Decimal128.fromString('6250.00'),
    currency: 'INR',
    percentageBaseDescription: 'Transaction value',
    percentageBaseAmount: mongoose.Types.Decimal128.fromString('250000.00'),
    percentageRate: mongoose.Types.Decimal128.fromString('2.5'),
    createdBy: USER_ID,
    updatedBy: USER_ID,
  });
  await percentage.validate();

  const invalid = new CommissionArrangement({
    dealId: DEAL_ID,
    arrangementId: DEAL_ID,
    version: 1,
    method: 'fixed',
    amount: mongoose.Types.Decimal128.fromString('1250.001'),
    currency: 'USD',
    createdBy: USER_ID,
    updatedBy: USER_ID,
  });
  const validation = await invalid.validate().catch((error) => error);
  assert.ok(validation.errors.workspaceId);
  assert.ok(validation.errors.amount);
  assert.ok(validation.errors.currency);

  const invalidConfirmed = new CommissionArrangement({
    workspaceId: WORKSPACE_ID,
    dealId: DEAL_ID,
    arrangementId: DEAL_ID,
    version: 1,
    isCurrent: true,
    status: COMMISSION_STATUSES.CONFIRMED,
    method: 'fixed',
    amount: mongoose.Types.Decimal128.fromString('1250.00'),
    currency: 'INR',
    splitMethod: 'fixed_amount',
    splits: [
      {
        userId: AGENT_ID,
        membershipId: AGENT_MEMBERSHIP_ID,
        amount: mongoose.Types.Decimal128.fromString('1249.99'),
      },
    ],
    confirmedAt: FIXED_NOW,
    confirmedBy: USER_ID,
    createdBy: USER_ID,
    updatedBy: USER_ID,
  });
  const splitValidation = await invalidConfirmed
    .validate()
    .catch((error) => error);
  assert.ok(splitValidation.errors.splits);
  assert.ok(
    CommissionArrangement.schema.indexes().some(
      ([keys, options]) =>
        keys.workspaceId === 1 &&
        keys.dealId === 1 &&
        keys.version === 1 &&
        options.unique === true,
    ),
  );
});

test('creates a workspace-scoped fixed arrangement and audits it in the transaction', async () => {
  const { auditEvents, records, service } = makeHarness();
  const tenant = await makeTenantContext();
  const commission = await createCommission(
    service,
    tenant,
    DEAL_ID,
    splitTerms(),
  );

  assert.equal(commission.amount, '1250.00');
  assert.equal(commission.currency, 'INR');
  assert.equal(commission.method, 'fixed');
  assert.equal(commission.status, COMMISSION_STATUSES.PROVISIONAL);
  assert.equal(commission.version, 1);
  assert.equal(commission.splits.length, 2);
  assert.equal(records[0].amount.toString(), '1250.00');
  assert.equal(auditEvents[0].event.action, 'commission.created');
  assert.ok(auditEvents[0].options.session);
});

test('derives percentage commissions with explicit bases and decimal-safe arithmetic', async () => {
  const { service } = makeHarness();
  const tenant = await makeTenantContext();
  const commission = await createCommission(service, tenant, DEAL_ID, {
    method: 'percentage',
    currency: 'INR',
    baseDescription: 'Agreed transaction value',
    baseAmount: '250000.00',
    rate: '2.5',
  });

  assert.equal(commission.amount, '6250.00');
  assert.equal(commission.baseDescription, 'Agreed transaction value');
  assert.equal(commission.baseAmount, '250000.00');
  assert.equal(commission.rate, '2.5');
});

test('rejects unsupported currencies, binary numbers, unknown fields and inexact percentage paise', async () => {
  const tenant = await makeTenantContext();
  const cases = [
    [{ ...fixedTerms(), currency: 'USD' }, 'INVALID_COMMISSION_CURRENCY'],
    [{ ...fixedTerms(), amount: 1250.01 }, 'INVALID_COMMISSION_REQUEST'],
    [{ ...fixedTerms(), workspaceId: OTHER_WORKSPACE_ID }, 'INVALID_COMMISSION_REQUEST'],
    [
      {
        method: 'percentage',
        currency: 'INR',
        baseDescription: 'Small base',
        baseAmount: '10.00',
        rate: '0.03',
      },
      'COMMISSION_ROUNDING_REQUIRED',
    ],
  ];

  for (const [input, expectedCode] of cases) {
    const { service } = makeHarness();
    await assert.rejects(
      createCommission(service, tenant, DEAL_ID, input),
      { code: expectedCode },
    );
  }
});

test('rejects missing, cross-workspace and archived deals', async () => {
  const tenant = await makeTenantContext();
  const missing = makeHarness({ dealRecords: [] });
  await assert.rejects(
    createCommission(missing.service, tenant),
    { code: 'DEAL_NOT_FOUND' },
  );

  const crossWorkspace = makeHarness({
    dealRecords: [
      {
        _id: new mongoose.Types.ObjectId(DEAL_ID),
        workspaceId: new mongoose.Types.ObjectId(OTHER_WORKSPACE_ID),
        status: 'closed',
      },
    ],
  });
  await assert.rejects(
    createCommission(crossWorkspace.service, tenant),
    { code: 'DEAL_NOT_FOUND' },
  );

  const archived = makeHarness({
    dealRecords: [
      {
        _id: new mongoose.Types.ObjectId(DEAL_ID),
        workspaceId: new mongoose.Types.ObjectId(WORKSPACE_ID),
        status: 'archived',
      },
    ],
  });
  await assert.rejects(
    createCommission(archived.service, tenant),
    { code: 'COMMISSION_DEAL_NOT_ELIGIBLE' },
  );
});

test('validates unique active workspace membership for every split participant', async () => {
  const tenant = await makeTenantContext();
  const inactive = makeHarness({
    membershipRecords: [
      {
        _id: new mongoose.Types.ObjectId(AGENT_MEMBERSHIP_ID),
        workspaceId: new mongoose.Types.ObjectId(WORKSPACE_ID),
        userId: new mongoose.Types.ObjectId(AGENT_ID),
        status: 'suspended',
      },
    ],
  });
  await assert.rejects(
    createCommission(inactive.service, tenant, DEAL_ID, splitTerms({
      splits: [{ userId: AGENT_ID, amount: '1250.00' }],
    })),
    { code: 'INVALID_COMMISSION_PARTICIPANT' },
  );

  const duplicateParticipant = makeHarness();
  await assert.rejects(
    createCommission(duplicateParticipant.service, tenant, DEAL_ID, splitTerms({
      splits: [
        { userId: AGENT_ID, amount: '500.00' },
        { userId: AGENT_ID, amount: '750.00' },
      ],
    })),
    { code: 'INVALID_COMMISSION_REQUEST' },
  );
});

test('prevents a second arrangement for the same workspace deal', async () => {
  const { service } = makeHarness();
  const tenant = await makeTenantContext();
  await createCommission(service, tenant);
  await assert.rejects(createCommission(service, tenant), {
    code: 'COMMISSION_ALREADY_EXISTS',
  });
});

test('lists with workspace-scoped filters and stable pagination', async () => {
  const { filters, service } = makeHarness();
  const tenant = await makeTenantContext();
  await createCommission(service, tenant);
  await createCommission(service, tenant, OTHER_DEAL_ID, {
    method: 'percentage',
    currency: 'INR',
    baseDescription: 'Transaction value',
    baseAmount: '50000.00',
    rate: '2',
  });

  const result = await service.listCommissions(tenant, {
    page: 2,
    limit: 1,
  });
  assert.equal(result.commissions.length, 1);
  assert.deepEqual(result.pagination, {
    page: 2,
    limit: 1,
    total: 2,
    totalPages: 2,
  });
  const filtered = await service.listCommissions(tenant, {
    method: 'percentage',
  });
  assert.equal(filtered.commissions.length, 1);
  assert.equal(filtered.commissions[0].method, 'percentage');
  assert.equal(filters.some((filter) => filter.workspaceId), true);
  await assert.rejects(
    service.listCommissions(tenant, { limit: 101 }),
    { code: 'INVALID_PAGINATION' },
  );
});

test('hides current arrangements and versions from another workspace', async () => {
  const { service } = makeHarness();
  const tenant = await makeTenantContext();
  const commission = await createCommission(service, tenant);
  const otherTenant = await makeTenantContext({
    workspaceId: OTHER_WORKSPACE_ID,
  });

  await assert.rejects(
    service.getCommission(otherTenant, commission.id),
    { code: 'COMMISSION_NOT_FOUND' },
  );
  await assert.rejects(
    service.listCommissionVersions(otherTenant, commission.id),
    { code: 'COMMISSION_NOT_FOUND' },
  );
});

test('confirms only exact fixed and percentage split totals and audits the transition', async () => {
  const fixed = makeHarness();
  const tenant = await makeTenantContext();
  const fixedCommission = await createCommission(
    fixed.service,
    tenant,
    DEAL_ID,
    splitTerms(),
  );
  const confirmedFixed = await fixed.service.confirmCommission(
    tenant,
    fixedCommission.id,
    1,
    REQUEST_ID,
  );
  assert.equal(confirmedFixed.status, COMMISSION_STATUSES.CONFIRMED);
  assert.ok(confirmedFixed.confirmedAt instanceof Date);
  assert.equal(fixed.auditEvents[1].event.action, 'commission.confirmed');

  const percentage = makeHarness();
  const percentageCommission = await createCommission(
    percentage.service,
    tenant,
    DEAL_ID,
    {
      method: 'fixed',
      amount: '100.00',
      currency: 'INR',
      splitMethod: 'percentage',
      splits: [
        { userId: AGENT_ID, percentage: '33.333333333333333333' },
        { userId: USER_ID, percentage: '66.666666666666666667' },
      ],
    },
  );
  const confirmedPercentage = await percentage.service.confirmCommission(
    tenant,
    percentageCommission.id,
    1,
    REQUEST_ID,
  );
  assert.equal(confirmedPercentage.status, COMMISSION_STATUSES.CONFIRMED);
});

test('blocks mismatched splits and rolls back confirmation changes', async () => {
  const { auditEvents, records, service, transactionCount } = makeHarness();
  const tenant = await makeTenantContext();
  const commission = await createCommission(
    service,
    tenant,
    DEAL_ID,
    splitTerms({
      splits: [{ userId: AGENT_ID, amount: '1249.99' }],
    }),
  );

  await assert.rejects(
    service.confirmCommission(tenant, commission.id, 1, REQUEST_ID),
    { code: 'COMMISSION_SPLIT_TOTAL_MISMATCH' },
  );
  assert.equal(records[0].status, COMMISSION_STATUSES.PROVISIONAL);
  assert.equal(records[0].isCurrent, true);
  assert.equal(auditEvents.length, 1);
  assert.equal(transactionCount(), 2);
});

test('amendments create immutable new versions, retain reasons and supersede the prior version', async () => {
  const { auditEvents, records, service } = makeHarness();
  const tenant = await makeTenantContext();
  const commission = await createCommission(
    service,
    tenant,
    DEAL_ID,
    splitTerms(),
  );
  const amended = await service.amendCommission(
    tenant,
    commission.id,
    {
      ...fixedTerms({ amount: '1500.00' }),
      expectedVersion: 1,
      reason: 'Brokerage terms revised',
      splitMethod: 'fixed_amount',
      splits: [
        { userId: AGENT_ID, amount: '1200.00' },
        { userId: USER_ID, amount: '300.00' },
      ],
    },
    REQUEST_ID,
  );

  assert.equal(amended.version, 2);
  assert.equal(amended.amount, '1500.00');
  assert.equal(amended.amendmentReason, 'Brokerage terms revised');
  assert.equal(amended.previousVersionId, commission.versionId);
  assert.equal(records[0].status, COMMISSION_STATUSES.SUPERSEDED);
  assert.equal(records[0].isCurrent, false);
  assert.equal(records[0].amount.toString(), '1250.00');
  assert.equal(records[1].isCurrent, true);
  assert.equal(auditEvents[1].event.action, 'commission.amended');

  const versions = await service.listCommissionVersions(
    tenant,
    commission.id,
    { limit: 10 },
  );
  assert.deepEqual(
    versions.versions.map((version) => version.version),
    [2, 1],
  );
});

test('rejects stale amendment versions and invalid lifecycle transitions', async () => {
  const { service } = makeHarness();
  const tenant = await makeTenantContext();
  const commission = await createCommission(service, tenant);
  const amendment = {
    ...fixedTerms({ amount: '1300.00' }),
    expectedVersion: 2,
    reason: 'Stale terms',
  };
  await assert.rejects(
    service.amendCommission(tenant, commission.id, amendment, REQUEST_ID),
    { code: 'COMMISSION_VERSION_CONFLICT' },
  );

  const confirmed = await createCommission(
    service,
    tenant,
    OTHER_DEAL_ID,
    splitTerms(),
  );
  await service.confirmCommission(tenant, confirmed.id, 1, REQUEST_ID);
  await assert.rejects(
    service.confirmCommission(tenant, confirmed.id, 1, REQUEST_ID),
    { code: 'INVALID_COMMISSION_TRANSITION' },
  );
});

test('rolls back superseding, new version creation, and audit when audit fails', async () => {
  const { auditEvents, records, service } = makeHarness({
    auditFailureAfter: 1,
  });
  const tenant = await makeTenantContext();
  const commission = await createCommission(service, tenant);

  await assert.rejects(
    service.amendCommission(
      tenant,
      commission.id,
      {
        ...fixedTerms({ amount: '1400.00' }),
        expectedVersion: 1,
        reason: 'Audit failure rollback test',
      },
      REQUEST_ID,
    ),
    /audit unavailable/,
  );
  assert.equal(records.length, 1);
  assert.equal(records[0].status, COMMISSION_STATUSES.PROVISIONAL);
  assert.equal(records[0].isCurrent, true);
  assert.equal(records[0].amount.toString(), '1250.00');
  assert.equal(auditEvents.length, 1);
});
