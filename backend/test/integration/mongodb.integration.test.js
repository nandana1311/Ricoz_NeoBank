const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

const AuthRateLimit = require('../../src/models/auth-rate-limit.model');
const Deal = require('../../src/models/deal.model');
const CommissionArrangement = require('../../src/models/commission-arrangement.model');
const {
  ALLOWED_TEST_DB_NAME,
  integrationTestConfig,
  assertSafeToDropDatabase,
} = require('../helpers/integration-db');

let replicaSet;
let replicaSetHost;
let replicaSetPort;

before(async () => {
  replicaSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  process.env.MONGODB_TEST_URI = replicaSet.getUri(ALLOWED_TEST_DB_NAME);
  const parsed = new URL(process.env.MONGODB_TEST_URI);
  replicaSetHost = parsed.hostname;
  replicaSetPort = Number(parsed.port);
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

test('integration environment starts a replica set and connects to the test database', async () => {
  const config = integrationTestConfig();
  assert.equal(config.databaseName, ALLOWED_TEST_DB_NAME);
  assert.ok(config.uri.includes(ALLOWED_TEST_DB_NAME));

  await mongoose.connect(config.uri, {
    serverSelectionTimeoutMS: config.serverSelectionTimeoutMS,
  });

  assert.equal(mongoose.connection.readyState, 1);
  assert.equal(mongoose.connection.name, ALLOWED_TEST_DB_NAME);
});

test('required model indexes are created on the test database', async () => {
  await Promise.all([
    AuthRateLimit.createIndexes(),
    Deal.createIndexes(),
    CommissionArrangement.createIndexes(),
  ]);

  const authIndexes = await AuthRateLimit.collection.indexes();
  assert.ok(
    authIndexes.some((index) => index.name === 'uniq_auth_rate_limit_key_hash'),
  );
  assert.ok(authIndexes.some((index) => index.name === 'ttl_auth_rate_limit_expiry'));

  const dealIndexes = await Deal.collection.indexes();
  assert.ok(
    dealIndexes.some((index) => index.name === 'uniq_deal_workspace_code'),
  );

  const commissionIndexes = await CommissionArrangement.collection.indexes();
  assert.ok(
    commissionIndexes.some(
      (index) => index.name === 'uniq_commission_deal_version',
    ),
  );
  assert.ok(
    commissionIndexes.some(
      (index) => index.name === 'uniq_commission_current_per_deal',
    ),
  );
});

test('a test document can be inserted and retrieved from the test database', async () => {
  const userId = new mongoose.Types.ObjectId();
  const workspaceId = new mongoose.Types.ObjectId();

  const [created] = await Deal.create([
    {
      workspaceId,
      dealCode: 'RZ-INT-1',
      title: 'Integration smoke deal',
      createdBy: userId,
      updatedBy: userId,
    },
  ]);

  const fetched = await Deal.findById(created._id).lean();
  assert.ok(fetched);
  assert.equal(fetched.dealCode, 'RZ-INT-1');
  assert.equal(fetched.workspaceId.toHexString(), workspaceId.toHexString());
});