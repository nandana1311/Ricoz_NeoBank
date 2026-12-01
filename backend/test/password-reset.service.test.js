const assert = require('node:assert/strict');
const { test } = require('node:test');
const ApiError = require('../src/utils/api-error');
const {
  verifyPassword,
} = require('../src/services/password.service');
const {
  createPasswordResetService,
} = require('../src/services/password-reset.service');
const {
  generateSecureToken,
  hashToken,
} = require('../src/utils/secure-token');

const NOW = new Date('2026-11-29T12:00:00.000Z');
const FUTURE_EXPIRY = new Date('2026-11-30T12:00:00.000Z');
const TEST_TOKEN = generateSecureToken();
const TEST_TOKEN_HASH = hashToken(TEST_TOKEN);
const TEST_PASSWORD = 'new password for account';

function createQuery(value, onSelect) {
  return {
    select(fields) {
      if (onSelect) {
        onSelect(fields);
      }
      return Promise.resolve(value);
    },
  };
}

function createModels({
  user = { _id: 'user-123' },
  consumedToken = {
    userId: 'user-123',
    tokenHash: TEST_TOKEN_HASH,
    purpose: 'password_reset',
    consumedAt: null,
    expiresAt: FUTURE_EXPIRY,
  },
  updatedUser = { _id: 'user-123' },
  tokenGenerator = () => TEST_TOKEN,
} = {}) {
  const calls = {
    userLookups: [],
    tokenCreates: [],
    tokenFilter: null,
    tokenUpdate: null,
    tokenOptions: null,
    tokenSelectedFields: null,
    userFilter: null,
    userUpdate: null,
    userOptions: null,
    userSelectedFields: null,
    sessionFilter: null,
    sessionUpdate: null,
    sessionOptions: null,
    transactionCount: 0,
    endSessionCount: 0,
  };
  let tokenConsumed = false;
  const transactionSession = {
    async withTransaction(callback) {
      calls.transactionCount += 1;
      return callback();
    },
    async endSession() {
      calls.endSessionCount += 1;
    },
  };
  const userModel = {
    findById(id) {
      calls.userLookups.push(id);
      return createQuery(user);
    },
    findOneAndUpdate(filter, update, options) {
      calls.userFilter = filter;
      calls.userUpdate = update;
      calls.userOptions = options;
      return createQuery(updatedUser, (fields) => {
        calls.userSelectedFields = fields;
      });
    },
  };
  const authTokenModel = {
    db: {
      async startSession() {
        return transactionSession;
      },
    },
    async create(token) {
      calls.tokenCreates.push(token);
    },
    findOneAndUpdate(filter, update, options) {
      calls.tokenFilter = filter;
      calls.tokenUpdate = update;
      calls.tokenOptions = options;
      const expiryIsValid =
        consumedToken &&
        consumedToken.expiresAt instanceof Date &&
        consumedToken.expiresAt.getTime() > filter.expiresAt.$gt.getTime();
      const matches =
        !tokenConsumed &&
        consumedToken !== null &&
        consumedToken.tokenHash === filter.tokenHash &&
        consumedToken.purpose === filter.purpose &&
        (consumedToken.consumedAt === null ||
          consumedToken.consumedAt === undefined) &&
        expiryIsValid &&
        filter.expiresAt.$gt.getTime() === NOW.getTime();
      if (matches) {
        tokenConsumed = true;
      }

      return createQuery(matches ? consumedToken : null, (fields) => {
        calls.tokenSelectedFields = fields;
      });
    },
  };
  const sessionModel = {
    async updateMany(filter, update, options) {
      calls.sessionFilter = filter;
      calls.sessionUpdate = update;
      calls.sessionOptions = options;
    },
  };

  return {
    calls,
    userModel,
    authTokenModel,
    sessionModel,
    service: createPasswordResetService({
      userModel,
      authTokenModel,
      sessionModel,
      clock: () => new Date(NOW),
      generateToken: tokenGenerator,
    }),
  };
}

async function assertPasswordResetFailure(promise) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.statusCode, 400);
    assert.equal(error.code, 'PASSWORD_RESET_FAILED');
    assert.equal(
      error.message,
      'Password reset could not be completed.',
    );
    return true;
  });
}

test('issues a hashed reset token with caller-supplied expiry and generic result', async () => {
  const { calls, service } = createModels();

  const result = await service.issuePasswordResetToken(
    'user-123',
    FUTURE_EXPIRY,
  );

  assert.deepEqual(calls.userLookups, ['user-123']);
  assert.equal(calls.tokenCreates.length, 1);
  assert.deepEqual(calls.tokenCreates[0], {
    userId: 'user-123',
    purpose: 'password_reset',
    tokenHash: TEST_TOKEN_HASH,
    expiresAt: FUTURE_EXPIRY,
  });
  assert.notEqual(calls.tokenCreates[0].tokenHash, TEST_TOKEN);
  assert.deepEqual(result, { accepted: true });
  assert.doesNotMatch(JSON.stringify(result), /token|hash|password/i);
});

test('does not reveal a missing account and requires an explicit future expiry', async () => {
  const missingUser = createModels({ user: null });
  assert.deepEqual(
    await missingUser.service.issuePasswordResetToken(
      'missing-user',
      FUTURE_EXPIRY,
    ),
    { accepted: true },
  );
  assert.equal(missingUser.calls.tokenCreates.length, 0);

  const { calls, service } = createModels();
  await assert.rejects(
    service.issuePasswordResetToken('user-123'),
    TypeError,
  );
  await assert.rejects(
    service.issuePasswordResetToken(
      'user-123',
      new Date(NOW.getTime()),
    ),
    RangeError,
  );
  assert.equal(calls.tokenCreates.length, 0);
});

test('resets the password, consumes the token, and revokes active sessions transactionally', async () => {
  const { calls, service } = createModels();

  const result = await service.resetPassword(TEST_TOKEN, TEST_PASSWORD);

  assert.deepEqual(calls.tokenFilter, {
    tokenHash: TEST_TOKEN_HASH,
    purpose: 'password_reset',
    consumedAt: null,
    expiresAt: { $gt: NOW },
  });
  assert.deepEqual(calls.tokenUpdate, { $set: { consumedAt: NOW } });
  assert.equal(calls.tokenOptions.new, true);
  assert.equal(calls.tokenOptions.session !== undefined, true);
  assert.equal(calls.tokenSelectedFields, 'userId');
  assert.deepEqual(calls.userFilter, { _id: 'user-123' });
  assert.equal(
    await verifyPassword(TEST_PASSWORD, calls.userUpdate.$set.passwordHash),
    true,
  );
  assert.notEqual(calls.userUpdate.$set.passwordHash, TEST_PASSWORD);
  assert.equal(calls.userOptions.session, calls.tokenOptions.session);
  assert.equal(calls.userSelectedFields, '_id');
  assert.deepEqual(calls.sessionFilter, {
    userId: 'user-123',
    revokedAt: null,
    expiresAt: { $gt: NOW },
  });
  assert.deepEqual(calls.sessionUpdate, { $set: { revokedAt: NOW } });
  assert.equal(calls.sessionOptions.session, calls.tokenOptions.session);
  assert.equal(calls.transactionCount, 1);
  assert.equal(calls.endSessionCount, 1);
  assert.deepEqual(result, { reset: true });
  assert.doesNotMatch(JSON.stringify(result), /password|token|hash/i);
});

test('rejects malformed, expired, reused, and wrong-purpose reset tokens generically', async () => {
  await assertPasswordResetFailure(
    createModels().service.resetPassword('not-a-token', TEST_PASSWORD),
  );

  for (const tokenRecord of [
    null,
    {
      tokenHash: TEST_TOKEN_HASH,
      purpose: 'password_reset',
      consumedAt: null,
      expiresAt: new Date(NOW.getTime()),
    },
    {
      tokenHash: TEST_TOKEN_HASH,
      purpose: 'password_reset',
      consumedAt: new Date(NOW.getTime() - 1),
      expiresAt: FUTURE_EXPIRY,
    },
    {
      tokenHash: TEST_TOKEN_HASH,
      purpose: 'email_verification',
      consumedAt: null,
      expiresAt: FUTURE_EXPIRY,
    },
  ]) {
    const models = createModels({ consumedToken: tokenRecord });
    await assertPasswordResetFailure(
      models.service.resetPassword(TEST_TOKEN, TEST_PASSWORD),
    );
    assert.equal(models.calls.tokenFilter.purpose, 'password_reset');
    assert.deepEqual(models.calls.tokenFilter.expiresAt, { $gt: NOW });
    assert.equal(models.calls.tokenFilter.consumedAt, null);
    assert.equal(models.calls.sessionFilter, null);
  }
});

test('rejects invalid passwords without consuming a token', async () => {
  for (const password of ['', 'x'.repeat(1025), null]) {
    const models = createModels();
    await assertPasswordResetFailure(
      models.service.resetPassword(TEST_TOKEN, password),
    );
    assert.equal(models.calls.transactionCount, 0);
    assert.equal(models.calls.tokenFilter, null);
  }
});

test('does not commit a reset if the referenced user is missing', async () => {
  const models = createModels({ updatedUser: null });

  await assertPasswordResetFailure(
    models.service.resetPassword(TEST_TOKEN, TEST_PASSWORD),
  );

  assert.equal(models.calls.sessionFilter, null);
  assert.equal(models.calls.endSessionCount, 1);
});

test('only one repeated or concurrent reset attempt can consume the token', async () => {
  const models = createModels();

  const results = await Promise.allSettled([
    models.service.resetPassword(TEST_TOKEN, TEST_PASSWORD),
    models.service.resetPassword(TEST_TOKEN, 'another new password'),
  ]);

  assert.equal(
    results.filter((result) => result.status === 'fulfilled').length,
    1,
  );
  assert.equal(
    results.filter((result) => result.status === 'rejected').length,
    1,
  );
  assert.equal(models.calls.sessionFilter.userId, 'user-123');
  const failure = results.find((result) => result.status === 'rejected');
  await assertPasswordResetFailure(Promise.reject(failure.reason));
});

test('requires a transactional MongoDB session interface', () => {
  assert.throws(
    () =>
      createPasswordResetService({
        userModel: { findById() {}, findOneAndUpdate() {} },
        authTokenModel: {
          create() {},
          findOneAndUpdate() {},
          db: {},
        },
        sessionModel: { updateMany() {} },
      }),
    TypeError,
  );
});
