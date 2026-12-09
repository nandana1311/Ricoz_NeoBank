const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { test } = require('node:test');
const { WORKSPACE_ROLES } = require('../src/config/authorization');
const { DEAL_STATUSES } = require('../src/config/deal-lifecycle');
const Deal = require('../src/models/deal.model');
const {
  createRequireWorkspaceMembership,
} = require('../src/middleware/tenant-context');
const { createDealService } = require('../src/services/deal.service');

const USER_ID = '507f1f77bcf86cd799439011';
const WORKSPACE_ID = '507f191e810c19729de860ea';
const OTHER_WORKSPACE_ID = '507f191e810c19729de860eb';
const AGENT_ID = '507f1f77bcf86cd799439013';
const DEAL_ID = '507f1f77bcf86cd799439014';
const REQUEST_ID = 'request-deal-test';
const FIXED_NOW = new Date('2026-02-01T10:00:00.000Z');

function matches(record, filter) {
  if (
    filter.workspaceId &&
    record.workspaceId.toHexString() !== filter.workspaceId.toHexString()
  ) {
    return false;
  }
  if (filter._id && record._id.toHexString() !== filter._id.toHexString()) {
    return false;
  }
  if (
    filter.status &&
    typeof filter.status === 'string' &&
    record.status !== filter.status
  ) {
    return false;
  }
  if (filter.status && filter.status.$ne === record.status) {
    return false;
  }
  if (filter.updatedAt && filter.updatedAt.$eq) {
    if (record.updatedAt.getTime() !== filter.updatedAt.$eq.getTime()) {
      return false;
    }
  }
  if (filter.assignedAgentId && filter.assignedAgentId.$in) {
    const assignedAgentId = record.assignedAgentId
      ? record.assignedAgentId.toHexString()
      : null;
    const allowedAgentIds = filter.assignedAgentId.$in.map((value) =>
      value === null ? null : value.toHexString(),
    );
    if (!allowedAgentIds.includes(assignedAgentId)) {
      return false;
    }
  } else if (
    filter.assignedAgentId &&
    typeof filter.assignedAgentId.toHexString === 'function'
  ) {
    const assignedAgentId = record.assignedAgentId
      ? record.assignedAgentId.toHexString()
      : null;
    if (assignedAgentId !== filter.assignedAgentId.toHexString()) {
      return false;
    }
  }
  if (filter.$or) {
    const searchable = [
      record.dealCode,
      record.title,
      record.propertyAddress,
      record.clientName,
    ];
    if (
      !filter.$or.some((candidate) =>
        searchable.some(
          (value) => value && candidate[Object.keys(candidate)[0]].test(value),
        ),
      )
    ) {
      return false;
    }
  }
  return true;
}

function query(value) {
  let result = value;
  const chain = {
    sort() {
      return chain;
    },
    skip(count) {
      if (Array.isArray(result)) {
        result = result.slice(count);
      }
      return chain;
    },
    limit(count) {
      if (Array.isArray(result)) {
        result = result.slice(0, count);
      }
      return chain;
    },
    session() {
      return chain;
    },
    lean() {
      return Promise.resolve(result);
    },
  };
  return chain;
}

function makeHarness({
  existingDeals = [],
  membershipStatus = 'active',
  duplicateOnCreate = false,
} = {}) {
  const records = existingDeals.map((deal) => ({
    ...deal,
    _id: new mongoose.Types.ObjectId(deal._id || DEAL_ID),
    workspaceId: new mongoose.Types.ObjectId(deal.workspaceId || WORKSPACE_ID),
    createdBy: new mongoose.Types.ObjectId(deal.createdBy || USER_ID),
    updatedBy: new mongoose.Types.ObjectId(deal.updatedBy || USER_ID),
    statusHistory: deal.statusHistory || [],
    createdAt: deal.createdAt || FIXED_NOW,
    updatedAt: deal.updatedAt || FIXED_NOW,
  }));
  const auditEvents = [];
  const filters = [];
  const session = {
    async withTransaction(operation) {
      return operation();
    },
    async endSession() {},
  };

  const dealModel = {
    db: {
      async startSession() {
        return session;
      },
    },
    async create(documents, options) {
      assert.equal(options.session, session);
      if (duplicateOnCreate || records.some(
        (record) =>
          record.workspaceId.toHexString() ===
            documents[0].workspaceId.toHexString() &&
          record.dealCode === documents[0].dealCode,
      )) {
        const error = new Error('duplicate key');
        error.code = 11000;
        throw error;
      }
      const record = {
        ...documents[0],
        _id: new mongoose.Types.ObjectId(),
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
      record.updatedAt = new Date(FIXED_NOW.getTime() + 1);
      return query(record);
    },
    countDocuments(filter) {
      return Promise.resolve(
        records.filter((record) => matches(record, filter)).length,
      );
    },
  };
  const membershipModel = {
    findOne(filter) {
      assert.equal(filter.workspaceId.toHexString(), WORKSPACE_ID);
      assert.equal(filter.status, 'active');
      return query(
        membershipStatus === 'active'
          ? {
              workspaceId: filter.workspaceId,
              userId: filter.userId,
              status: 'active',
            }
          : null,
      );
    },
  };
  const service = createDealService({
    dealModel,
    membershipModel,
    audit: async (event, options) => {
      auditEvents.push({ event, options });
    },
    clock: () => FIXED_NOW,
  });

  return { auditEvents, filters, records, service };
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
          id: '507f1f77bcf86cd799439012',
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

function dealRecord(overrides = {}) {
  return {
    _id: DEAL_ID,
    workspaceId: WORKSPACE_ID,
    dealCode: 'RZ-100',
    title: 'Central apartment sale',
    status: DEAL_STATUSES.PROSPECTING,
    ...overrides,
  };
}

test('Deal schema requires workspace ownership and indexes references per workspace', async () => {
  const valid = new Deal({
    workspaceId: WORKSPACE_ID,
    dealCode: 'RZ-100',
    title: 'Central apartment sale',
    createdBy: USER_ID,
    updatedBy: USER_ID,
  });
  await valid.validate();

  const invalid = new Deal({
    dealCode: 'RZ-100',
    title: '   ',
    createdBy: USER_ID,
    updatedBy: USER_ID,
  });
  const validation = await invalid.validate().catch((error) => error);
  assert.ok(validation.errors.workspaceId);
  assert.ok(validation.errors.title);

  const legacyHistory = new Deal({
    workspaceId: WORKSPACE_ID,
    dealCode: 'RZ-101',
    title: 'Legacy history deal',
    createdBy: USER_ID,
    updatedBy: USER_ID,
    statusHistory: [
      {
        fromStatus: DEAL_STATUSES.PROSPECTING,
        toStatus: DEAL_STATUSES.QUALIFIED,
        changedBy: USER_ID,
        changedAt: FIXED_NOW,
      },
    ],
  });
  await legacyHistory.validate();

  const reasonHistory = new Deal({
    workspaceId: WORKSPACE_ID,
    dealCode: 'RZ-102',
    title: 'Reason history deal',
    createdBy: USER_ID,
    updatedBy: USER_ID,
    statusHistory: [
      {
        fromStatus: DEAL_STATUSES.PROSPECTING,
        toStatus: DEAL_STATUSES.LOST,
        changedBy: USER_ID,
        changedAt: FIXED_NOW,
        reason: 'Client selected another property',
      },
    ],
  });
  await reasonHistory.validate();

  const invalidReasonHistory = new Deal({
    workspaceId: WORKSPACE_ID,
    dealCode: 'RZ-103',
    title: 'Invalid reason deal',
    createdBy: USER_ID,
    updatedBy: USER_ID,
    statusHistory: [
      {
        fromStatus: DEAL_STATUSES.PROSPECTING,
        toStatus: DEAL_STATUSES.LOST,
        changedBy: USER_ID,
        changedAt: FIXED_NOW,
        reason: '   ',
      },
    ],
  });
  const reasonValidation = await invalidReasonHistory
    .validate()
    .catch((error) => error);
  assert.ok(reasonValidation.errors['statusHistory.0.reason']);

  assert.ok(
    Deal.schema.indexes().some(
      ([keys, options]) =>
        keys.workspaceId === 1 &&
        keys.dealCode === 1 &&
        options.unique === true,
    ),
  );
});

test('Deal status history allows a null initial fromStatus but still validates other fields', async () => {
  const baseDeal = {
    workspaceId: WORKSPACE_ID,
    dealCode: 'RZ-104',
    title: 'Initial history deal',
    createdBy: USER_ID,
    updatedBy: USER_ID,
  };

  const initialNull = new Deal({
    ...baseDeal,
    statusHistory: [
      {
        fromStatus: null,
        toStatus: DEAL_STATUSES.PROSPECTING,
        changedBy: USER_ID,
        changedAt: FIXED_NOW,
      },
    ],
  });
  await initialNull.validate();
  assert.equal(initialNull.statusHistory[0].fromStatus, null);

  const omittedFromStatus = new Deal({
    ...baseDeal,
    dealCode: 'RZ-105',
    statusHistory: [
      {
        toStatus: DEAL_STATUSES.PROSPECTING,
        changedBy: USER_ID,
        changedAt: FIXED_NOW,
      },
    ],
  });
  await omittedFromStatus.validate();
  assert.equal(omittedFromStatus.statusHistory[0].fromStatus, null);

  const validPrevious = new Deal({
    ...baseDeal,
    dealCode: 'RZ-106',
    statusHistory: [
      {
        fromStatus: DEAL_STATUSES.PROSPECTING,
        toStatus: DEAL_STATUSES.QUALIFIED,
        changedBy: USER_ID,
        changedAt: FIXED_NOW,
      },
    ],
  });
  await validPrevious.validate();

  const invalidPrevious = new Deal({
    ...baseDeal,
    dealCode: 'RZ-107',
    statusHistory: [
      {
        fromStatus: 'not-a-status',
        toStatus: DEAL_STATUSES.QUALIFIED,
        changedBy: USER_ID,
        changedAt: FIXED_NOW,
      },
    ],
  });
  const invalidPreviousValidation = await invalidPrevious
    .validate()
    .catch((error) => error);
  assert.ok(invalidPreviousValidation.errors['statusHistory.0.fromStatus']);

  const missingRequired = new Deal({
    ...baseDeal,
    dealCode: 'RZ-108',
    statusHistory: [
      {
        fromStatus: null,
        toStatus: DEAL_STATUSES.PROSPECTING,
        changedAt: FIXED_NOW,
      },
    ],
  });
  const missingRequiredValidation = await missingRequired
    .validate()
    .catch((error) => error);
  assert.ok(missingRequiredValidation.errors['statusHistory.0.changedBy']);

  const missingToStatus = new Deal({
    ...baseDeal,
    dealCode: 'RZ-109',
    statusHistory: [
      {
        fromStatus: null,
        changedBy: USER_ID,
        changedAt: FIXED_NOW,
      },
    ],
  });
  const missingToStatusValidation = await missingToStatus
    .validate()
    .catch((error) => error);
  assert.ok(missingToStatusValidation.errors['statusHistory.0.toStatus']);

  const missingChangedAt = new Deal({
    ...baseDeal,
    dealCode: 'RZ-110',
    statusHistory: [
      {
        fromStatus: null,
        toStatus: DEAL_STATUSES.PROSPECTING,
        changedBy: USER_ID,
      },
    ],
  });
  const missingChangedAtValidation = await missingChangedAt
    .validate()
    .catch((error) => error);
  assert.ok(missingChangedAtValidation.errors['statusHistory.0.changedAt']);
});

test('creates a normalized workspace-scoped deal and audits it transactionally', async () => {
  const { auditEvents, service } = makeHarness();
  const tenant = await makeTenantContext();
  const result = await service.createDeal(
    tenant,
    {
      dealCode: 'rz-100',
      title: ' Central apartment sale ',
      clientName: 'Example Client',
      notes: 'Private negotiation notes',
    },
    REQUEST_ID,
  );

  assert.equal(result.dealCode, 'RZ-100');
  assert.equal(result.workspaceId, WORKSPACE_ID);
  assert.equal(result.status, DEAL_STATUSES.PROSPECTING);
  assert.equal(result.statusHistory.length, 1);
  assert.equal(auditEvents.length, 1);
  assert.equal(auditEvents[0].event.action, 'deal.created');
  assert.deepEqual(auditEvents[0].event.after, {
    dealCode: 'RZ-100',
    status: DEAL_STATUSES.PROSPECTING,
  });
  assert.ok(auditEvents[0].options.session);
});

test('rejects invalid fields and assigned agents without active membership', async () => {
  const { service } = makeHarness({ membershipStatus: 'revoked' });
  const tenant = await makeTenantContext();

  await assert.rejects(
    service.createDeal(
      tenant,
      {
        dealCode: 'RZ-101',
        title: 'A deal',
        workspaceId: OTHER_WORKSPACE_ID,
      },
      REQUEST_ID,
    ),
    { code: 'INVALID_DEAL_REQUEST' },
  );
  await assert.rejects(
    service.createDeal(
      tenant,
      {
        dealCode: 'RZ-101',
        title: 'A deal',
        assignedAgentId: AGENT_ID,
      },
      REQUEST_ID,
    ),
    { code: 'INVALID_DEAL_REQUEST' },
  );
});

test('agents cannot create deals assigned to another member', async () => {
  const { service } = makeHarness();
  const tenant = await makeTenantContext({ role: WORKSPACE_ROLES.AGENT });

  await assert.rejects(
    service.createDeal(
      tenant,
      {
        dealCode: 'RZ-101',
        title: 'A deal',
        assignedAgentId: AGENT_ID,
      },
      REQUEST_ID,
    ),
    { statusCode: 403, code: 'DEAL_RECORD_SCOPE_DENIED' },
  );
});

test('maps duplicate references to a conflict', async () => {
  const { service } = makeHarness({ duplicateOnCreate: true });
  const tenant = await makeTenantContext();
  await assert.rejects(
    service.createDeal(
      tenant,
      { dealCode: 'RZ-100', title: 'Another deal' },
      REQUEST_ID,
    ),
    { statusCode: 409, code: 'DEAL_REFERENCE_CONFLICT' },
  );
});

test('lists with workspace-scoped filters, search and bounded pagination', async () => {
  const { filters, service } = makeHarness({
    existingDeals: [
      dealRecord({ title: 'Central apartment sale' }),
      dealRecord({
        _id: '507f1f77bcf86cd799439015',
        dealCode: 'RZ-200',
        title: 'West office lease',
        status: DEAL_STATUSES.QUALIFIED,
      }),
    ],
  });
  const tenant = await makeTenantContext();
  const result = await service.listDeals(tenant, {
    page: 1,
    limit: 1,
    status: DEAL_STATUSES.PROSPECTING,
    q: 'central',
  });

  assert.equal(result.deals.length, 1);
  assert.equal(result.deals[0].dealCode, 'RZ-100');
  assert.deepEqual(result.pagination, {
    page: 1,
    limit: 1,
    total: 1,
    totalPages: 1,
  });
  assert.equal(filters[0].workspaceId.toHexString(), WORKSPACE_ID);
  assert.equal(filters[0].status, DEAL_STATUSES.PROSPECTING);
  assert.ok(filters[0].$or);
  await assert.rejects(
    service.listDeals(tenant, { page: 1, limit: 101 }),
    { code: 'INVALID_DEAL_REQUEST' },
  );
});

test('gets and updates only a deal belonging to the active workspace', async () => {
  const { auditEvents, filters, service } = makeHarness({
    existingDeals: [dealRecord()],
  });
  const tenant = await makeTenantContext();
  const found = await service.getDeal(tenant, DEAL_ID);
  assert.equal(found.id, DEAL_ID);

  const updated = await service.updateDeal(
    tenant,
    DEAL_ID,
    { title: 'Updated property sale' },
    REQUEST_ID,
  );
  assert.equal(updated.title, 'Updated property sale');
  assert.equal(auditEvents[0].event.action, 'deal.updated');
  assert.ok(
    filters.every((filter) => filter.workspaceId.toHexString() === WORKSPACE_ID),
  );

  const otherTenant = await makeTenantContext({
    workspaceId: OTHER_WORKSPACE_ID,
  });
  await assert.rejects(
    service.getDeal(otherTenant, DEAL_ID),
    { statusCode: 404, code: 'DEAL_NOT_FOUND' },
  );
  await assert.rejects(
    service.updateDeal(
      tenant,
      DEAL_ID,
      { workspaceId: OTHER_WORKSPACE_ID },
      REQUEST_ID,
    ),
    { code: 'INVALID_DEAL_REQUEST' },
  );
});

test('agents cannot update another member assigned deal', async () => {
  const { auditEvents, filters, service } = makeHarness({
    existingDeals: [
      dealRecord({ assignedAgentId: new mongoose.Types.ObjectId(AGENT_ID) }),
    ],
  });
  const tenant = await makeTenantContext({ role: WORKSPACE_ROLES.AGENT });

  await assert.rejects(
    service.updateDeal(
      tenant,
      DEAL_ID,
      { title: 'Unauthorized update' },
      REQUEST_ID,
    ),
    { statusCode: 404, code: 'DEAL_NOT_FOUND' },
  );
  assert.equal(auditEvents.length, 0);
  assert.ok(filters[0].assignedAgentId.$in);
  assert.ok(
    filters[0].assignedAgentId.$in.some(
      (value) => value === null || value.toHexString() === USER_ID,
    ),
  );
});

test('agents can update their own deal and cannot reassign it', async () => {
  const { filters, records, service } = makeHarness({
    existingDeals: [
      dealRecord({ assignedAgentId: new mongoose.Types.ObjectId(USER_ID) }),
    ],
  });
  const tenant = await makeTenantContext({ role: WORKSPACE_ROLES.AGENT });
  const updated = await service.updateDeal(
    tenant,
    DEAL_ID,
    { title: 'Updated own deal' },
    REQUEST_ID,
  );

  assert.equal(updated.title, 'Updated own deal');
  assert.ok(filters[1].assignedAgentId.$in);
  await assert.rejects(
    service.updateDeal(
      tenant,
      DEAL_ID,
      { assignedAgentId: AGENT_ID },
      REQUEST_ID,
    ),
    { statusCode: 403, code: 'DEAL_RECORD_SCOPE_DENIED' },
  );
  await assert.rejects(
    service.updateDeal(
      tenant,
      DEAL_ID,
      { assignedAgentId: null },
      REQUEST_ID,
    ),
    { statusCode: 403, code: 'DEAL_RECORD_SCOPE_DENIED' },
  );
  assert.equal(records[0].assignedAgentId.toHexString(), USER_ID);
});

test('validates IDs and reports missing records distinctly', async () => {
  const { service } = makeHarness();
  const tenant = await makeTenantContext();
  await assert.rejects(service.getDeal(tenant, 'bad-id'), {
    statusCode: 400,
    code: 'INVALID_DEAL_ID',
  });
  await assert.rejects(service.getDeal(tenant, DEAL_ID), {
    statusCode: 404,
    code: 'DEAL_NOT_FOUND',
  });
});

test('allows valid status transitions, records history and rejects invalid transitions', async () => {
  const { auditEvents, service } = makeHarness({
    existingDeals: [dealRecord()],
  });
  const tenant = await makeTenantContext();
  const updated = await service.changeDealStatus(
    tenant,
    DEAL_ID,
    DEAL_STATUSES.QUALIFIED,
    REQUEST_ID,
  );
  assert.equal(updated.status, DEAL_STATUSES.QUALIFIED);
  assert.equal(updated.statusHistory.length, 1);
  assert.equal(updated.statusHistory[0].reason, null);
  assert.equal(auditEvents[0].event.action, 'deal.status_changed');

  await assert.rejects(
    service.changeDealStatus(
      tenant,
      DEAL_ID,
      DEAL_STATUSES.CLOSED,
      REQUEST_ID,
    ),
    { statusCode: 409, code: 'INVALID_DEAL_STATUS_TRANSITION' },
  );
});

test('requires a valid reason for Lost transitions and persists it in history and audit', async () => {
  const { auditEvents, service } = makeHarness({
    existingDeals: [dealRecord()],
  });
  const tenant = await makeTenantContext();
  const updated = await service.changeDealStatus(
    tenant,
    DEAL_ID,
    DEAL_STATUSES.LOST,
    REQUEST_ID,
    '  Client selected another property  ',
  );

  assert.equal(updated.status, DEAL_STATUSES.LOST);
  assert.equal(
    updated.statusHistory[0].reason,
    'Client selected another property',
  );
  assert.equal(
    auditEvents[0].event.reason,
    'Client selected another property',
  );
});

test('rejects missing, blank and invalid-type reasons for Lost transitions', async () => {
  const tenant = await makeTenantContext();
  for (const reason of [undefined, '   ', 42, null]) {
    const { auditEvents, service, records } = makeHarness({
      existingDeals: [dealRecord()],
    });

    await assert.rejects(
      service.changeDealStatus(
        tenant,
        DEAL_ID,
        DEAL_STATUSES.LOST,
        REQUEST_ID,
        reason,
      ),
      { statusCode: 400, code: 'INVALID_DEAL_LOSS_REASON' },
    );
    assert.equal(auditEvents.length, 0);
    assert.equal(records[0].status, DEAL_STATUSES.PROSPECTING);
  }
});

test('agents can change status on their deals but not another members deals', async () => {
  const ownDealHarness = makeHarness({
    existingDeals: [
      dealRecord({ assignedAgentId: new mongoose.Types.ObjectId(USER_ID) }),
    ],
  });
  const tenant = await makeTenantContext({ role: WORKSPACE_ROLES.AGENT });
  const ownDeal = await ownDealHarness.service.changeDealStatus(
    tenant,
    DEAL_ID,
    DEAL_STATUSES.QUALIFIED,
    REQUEST_ID,
  );
  assert.equal(ownDeal.status, DEAL_STATUSES.QUALIFIED);
  assert.ok(
    ownDealHarness.filters[1].assignedAgentId.$in.some(
      (value) => value !== null && value.toHexString() === USER_ID,
    ),
  );

  const otherDealHarness = makeHarness({
    existingDeals: [
      dealRecord({ assignedAgentId: new mongoose.Types.ObjectId(AGENT_ID) }),
    ],
  });
  await assert.rejects(
    otherDealHarness.service.changeDealStatus(
      tenant,
      DEAL_ID,
      DEAL_STATUSES.LOST,
      REQUEST_ID,
      'Client selected another property',
    ),
    { statusCode: 404, code: 'DEAL_NOT_FOUND' },
  );
  assert.equal(otherDealHarness.auditEvents.length, 0);
});

test('agents cannot archive another members deal through the service', async () => {
  const { service, auditEvents } = makeHarness({
    existingDeals: [
      dealRecord({
        assignedAgentId: new mongoose.Types.ObjectId(AGENT_ID),
        status: DEAL_STATUSES.NEGOTIATION,
      }),
    ],
  });
  const tenant = await makeTenantContext({ role: WORKSPACE_ROLES.AGENT });

  await assert.rejects(
    service.changeDealStatus(
      tenant,
      DEAL_ID,
      DEAL_STATUSES.ARCHIVED,
      REQUEST_ID,
    ),
    { statusCode: 404, code: 'DEAL_NOT_FOUND' },
  );
  assert.equal(auditEvents.length, 0);
});

test('records close and archive metadata through permitted transitions', async () => {
  const { service } = makeHarness({
    existingDeals: [
      dealRecord({ status: DEAL_STATUSES.NEGOTIATION }),
    ],
  });
  const tenant = await makeTenantContext();
  const closed = await service.changeDealStatus(
    tenant,
    DEAL_ID,
    DEAL_STATUSES.CLOSED,
    REQUEST_ID,
  );
  assert.equal(closed.closedAt.toISOString(), FIXED_NOW.toISOString());

  const archived = await service.changeDealStatus(
    tenant,
    DEAL_ID,
    DEAL_STATUSES.ARCHIVED,
    REQUEST_ID,
  );
  assert.equal(archived.archivedAt.toISOString(), FIXED_NOW.toISOString());
  assert.equal(archived.archivedBy, USER_ID);
});

test('lists deals filtered by assignedAgentId', async () => {
  const { service, filters } = makeHarness({
    existingDeals: [
      dealRecord({
        _id: '507f1f77bcf86cd799439021',
        assignedAgentId: new mongoose.Types.ObjectId(AGENT_ID),
      }),
      dealRecord({
        _id: '507f1f77bcf86cd799439022',
        assignedAgentId: new mongoose.Types.ObjectId(USER_ID),
      }),
      dealRecord({
        _id: '507f1f77bcf86cd799439023',
        assignedAgentId: null,
      }),
    ],
  });
  const tenant = await makeTenantContext();

  const result = await service.listDeals(tenant, {
    page: 1,
    limit: 20,
    assignedAgentId: AGENT_ID,
  });

  assert.equal(result.deals.length, 1);
  assert.equal(result.deals[0].id, '507f1f77bcf86cd799439021');
  const listFilter = filters.find(
    (filter) => filter.assignedAgentId !== undefined,
  );
  assert.ok(listFilter);
  assert.equal(
    listFilter.assignedAgentId.toHexString(),
    new mongoose.Types.ObjectId(AGENT_ID).toHexString(),
  );
});

test('rejects invalid assignedAgentId in list options', async () => {
  const { service } = makeHarness();
  const tenant = await makeTenantContext();

  await assert.rejects(
    service.listDeals(tenant, {
      page: 1,
      limit: 20,
      assignedAgentId: 'not-an-id',
    }),
    { statusCode: 400, code: 'INVALID_DEAL_REQUEST' },
  );
});

test('rejects unvalidated tenant context', async () => {
  const { service } = makeHarness();
  await assert.rejects(
    service.listDeals({ workspaceId: WORKSPACE_ID, userId: USER_ID }),
    { statusCode: 403, code: 'TENANT_CONTEXT_REQUIRED' },
  );
});
