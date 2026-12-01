const assert = require('node:assert/strict');
const { test } = require('node:test');
const ApiError = require('../src/utils/api-error');
const {
  generateSecureToken,
  hashToken,
} = require('../src/utils/secure-token');
const {
  createEmailVerificationService,
} = require('../src/services/email-verification.service');

const NOW = new Date('2026-11-29T12:00:00.000Z');
const FUTURE_EXPIRY = new Date('2026-11-30T12:00:00.000Z');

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

function createModels({ user, createResult, updateToken, updateUser } = {}) {
  const calls = {
    userLookups: [],
    tokenCreates: [],
    tokenUpdateFilter: null,
    tokenUpdate: null,
    tokenUpdateOptions: null,
    tokenSelectedFields: null,
    userUpdateFilter: null,
    userUpdate: null,
    userUpdateOptions: null,
    userSelectedFields: null,
  };

  const userModel = {
    findById(id) {
      calls.userLookups.push(id);
      return createQuery(user);
    },
    findOneAndUpdate(filter, update, options) {
      calls.userUpdateFilter = filter;
      calls.userUpdate = update;
      calls.userUpdateOptions = options;
      return createQuery(updateUser, (fields) => {
        calls.userSelectedFields = fields;
      });
    },
  };
  const authTokenModel = {
    async create(token) {
      calls.tokenCreates.push(token);
      return createResult;
    },
    findOneAndUpdate(filter, update, options) {
      calls.tokenUpdateFilter = filter;
      calls.tokenUpdate = update;
      calls.tokenUpdateOptions = options;
      return createQuery(updateToken, (fields) => {
        calls.tokenSelectedFields = fields;
      });
    },
  };

  return {
    calls,
    userModel,
    authTokenModel,
  };
}

function createService(models, clock = () => new Date(NOW)) {
  return createEmailVerificationService({
    userModel: models.userModel,
    authTokenModel: models.authTokenModel,
    clock,
  });
}

async function assertVerificationFailure(promise) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.statusCode, 400);
    assert.equal(error.code, 'EMAIL_VERIFICATION_FAILED');
    assert.equal(error.message, 'Email verification could not be completed.');
    return true;
  });
}

test('issues a verification token for an existing user with only its hash stored', async () => {
  const models = createModels({ user: { _id: 'user-123' } });
  const service = createService(models);

  const result = await service.issueEmailVerificationToken(
    'user-123',
    FUTURE_EXPIRY,
  );

  assert.deepEqual(models.calls.userLookups, ['user-123']);
  assert.equal(models.calls.tokenCreates.length, 1);
  const storedToken = models.calls.tokenCreates[0];
  assert.equal(storedToken.userId, 'user-123');
  assert.equal(storedToken.purpose, 'email_verification');
  assert.equal(storedToken.expiresAt, FUTURE_EXPIRY);
  assert.equal(storedToken.tokenHash, hashToken(result.token));
  assert.notEqual(storedToken.tokenHash, result.token);
  assert.match(result.token, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(result, { token: result.token, expiresAt: FUTURE_EXPIRY });
  assert.equal(Object.hasOwn(result, 'tokenHash'), false);
});

test('requires a valid explicit future expiry and an existing user', async () => {
  const models = createModels({ user: { _id: 'user-123' } });
  const service = createService(models);

  await assert.rejects(
    service.issueEmailVerificationToken('user-123'),
    TypeError,
  );
  await assert.rejects(
    service.issueEmailVerificationToken(
      'user-123',
      new Date('2026-11-29T12:00:00.000Z'),
    ),
    RangeError,
  );
  assert.equal(models.calls.tokenCreates.length, 0);

  const missingUserModels = createModels({ user: null });
  await assertVerificationFailure(
    createService(missingUserModels).issueEmailVerificationToken(
      'missing-user',
      FUTURE_EXPIRY,
    ),
  );
  assert.equal(missingUserModels.calls.tokenCreates.length, 0);
});

test('consumes an eligible token atomically and marks the email verified', async () => {
  const token = generateSecureToken();
  const tokenHash = hashToken(token);
  const verifiedAt = new Date(NOW);
  const models = createModels({
    updateToken: { userId: 'user-123' },
    updateUser: { _id: 'user-123', emailVerifiedAt: verifiedAt },
  });
  const result = await createService(models).verifyEmailToken(token);

  assert.deepEqual(models.calls.tokenUpdateFilter, {
    tokenHash,
    purpose: 'email_verification',
    consumedAt: null,
    expiresAt: { $gt: NOW },
  });
  assert.deepEqual(models.calls.tokenUpdate, {
    $set: { consumedAt: NOW },
  });
  assert.deepEqual(models.calls.tokenUpdateOptions, { new: true });
  assert.equal(models.calls.tokenSelectedFields, 'userId');
  assert.deepEqual(models.calls.userUpdateFilter, {
    _id: 'user-123',
    emailVerifiedAt: null,
  });
  assert.deepEqual(models.calls.userUpdate, {
    $set: { emailVerifiedAt: NOW },
  });
  assert.deepEqual(models.calls.userUpdateOptions, { new: true });
  assert.equal(models.calls.userSelectedFields, '_id emailVerifiedAt');
  assert.deepEqual(result, {
    user: { id: 'user-123', emailVerifiedAt: verifiedAt },
  });
  assert.doesNotMatch(JSON.stringify(result), /tokenHash|csrfTokenHash/);
});

test('rejects malformed, expired, reused, and wrong-purpose tokens safely', async () => {
  const token = generateSecureToken();

  await assertVerificationFailure(
    createService(createModels()).verifyEmailToken('bad-token'),
  );
  await assertVerificationFailure(
    createService(createModels()).verifyEmailToken(undefined),
  );

  const tokenHash = hashToken(token);
  const invalidRecords = [
    null,
    {
      tokenHash,
      purpose: 'email_verification',
      consumedAt: null,
      expiresAt: new Date(NOW.getTime() - 1),
    },
    {
      tokenHash,
      purpose: 'email_verification',
      consumedAt: new Date(NOW.getTime() - 1),
      expiresAt: FUTURE_EXPIRY,
    },
    {
      tokenHash,
      purpose: 'password_reset',
      consumedAt: null,
      expiresAt: FUTURE_EXPIRY,
    },
  ];

  for (const tokenRecord of invalidRecords) {
    const models = createModels({ updateToken: tokenRecord });
    models.authTokenModel.findOneAndUpdate = (filter, update, options) => {
      models.calls.tokenUpdateFilter = filter;
      models.calls.tokenUpdate = update;
      models.calls.tokenUpdateOptions = options;
      const recordMatches =
        tokenRecord !== null &&
        tokenRecord.tokenHash === filter.tokenHash &&
        tokenRecord.purpose === filter.purpose &&
        tokenRecord.consumedAt === filter.consumedAt &&
        tokenRecord.expiresAt.getTime() > filter.expiresAt.$gt.getTime();

      return createQuery(
        recordMatches ? { userId: 'user-123' } : null,
        (fields) => {
          models.calls.tokenSelectedFields = fields;
        },
      );
    };
    await assertVerificationFailure(
      createService(models).verifyEmailToken(token),
    );
    assert.equal(
      models.calls.tokenUpdateFilter.purpose,
      'email_verification',
    );
    assert.deepEqual(models.calls.tokenUpdateFilter.expiresAt, { $gt: NOW });
    assert.equal(models.calls.tokenUpdateFilter.consumedAt, null);
  }
});

test('rejects a valid token when its referenced user no longer exists', async () => {
  const token = generateSecureToken();
  const models = createModels({
    updateToken: { userId: 'deleted-user' },
    updateUser: null,
  });

  await assertVerificationFailure(
    createService(models).verifyEmailToken(token),
  );
  assert.deepEqual(models.calls.userUpdateFilter, {
    _id: 'deleted-user',
    emailVerifiedAt: null,
  });
});

test('only one concurrent or repeated attempt can consume the token', async () => {
  const token = generateSecureToken();
  let tokenConsumed = false;
  let userVerified = false;
  const models = createModels();
  models.authTokenModel.findOneAndUpdate = (filter, update, options) => {
    models.calls.tokenUpdateFilter = filter;
    models.calls.tokenUpdate = update;
    models.calls.tokenUpdateOptions = options;
    if (
      tokenConsumed ||
      filter.purpose !== 'email_verification' ||
      filter.consumedAt !== null ||
      filter.expiresAt.$gt.getTime() !== NOW.getTime()
    ) {
      return createQuery(null);
    }

    tokenConsumed = true;
    return createQuery({ userId: 'user-123' });
  };
  models.userModel.findOneAndUpdate = (filter, update, options) => {
    models.calls.userUpdateFilter = filter;
    models.calls.userUpdate = update;
    models.calls.userUpdateOptions = options;
    if (userVerified) {
      return createQuery(null);
    }

    userVerified = true;
    return createQuery({
      _id: 'user-123',
      emailVerifiedAt: new Date(NOW),
    });
  };
  const service = createService(models);

  const results = await Promise.allSettled([
    service.verifyEmailToken(token),
    service.verifyEmailToken(token),
  ]);

  assert.equal(
    results.filter((result) => result.status === 'fulfilled').length,
    1,
  );
  assert.equal(
    results.filter((result) => result.status === 'rejected').length,
    1,
  );
  const rejected = results.find((result) => result.status === 'rejected');
  await assertVerificationFailure(Promise.reject(rejected.reason));
});
