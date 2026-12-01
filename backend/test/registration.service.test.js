const assert = require('node:assert/strict');
const { test } = require('node:test');
const ApiError = require('../src/utils/api-error');
const { verifyPassword } = require('../src/services/password.service');
const {
  createRegistrationService,
} = require('../src/services/registration.service');

const PASSWORD = 'registration-password';
const INITIAL_STATUS_FIXTURE = 'test-status';

function makeService(createUser) {
  const calls = {
    createCount: 0,
    createdFields: null,
  };
  const userModel = {
    async create(fields) {
      calls.createCount += 1;
      calls.createdFields = fields;
      return createUser(fields);
    },
  };

  return {
    calls,
    service: createRegistrationService({
      userModel,
      initialStatus: INITIAL_STATUS_FIXTURE,
    }),
  };
}

function makeCreatedUser(fields) {
  return {
    _id: 'user-456',
    ...fields,
    emailVerifiedAt: null,
  };
}

async function assertGenericRegistrationFailure(promise) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.statusCode, 400);
    assert.equal(error.code, 'REGISTRATION_FAILED');
    assert.equal(
      error.message,
      'Unable to complete registration with the provided details.',
    );
    return true;
  });
}

test('creates a normalized user with a password hash and returns allowlisted fields', async () => {
  const { calls, service } = makeService(async (fields) =>
    makeCreatedUser(fields),
  );

  const result = await service.registerUser({
    email: '  Person@Example.COM ',
    password: PASSWORD,
  });

  assert.deepEqual(Object.keys(calls.createdFields).sort(), [
    'emailNormalized',
    'passwordHash',
    'status',
  ]);
  assert.equal(calls.createdFields.emailNormalized, 'person@example.com');
  assert.equal(calls.createdFields.status, INITIAL_STATUS_FIXTURE);
  assert.match(
    calls.createdFields.passwordHash,
    /^scrypt\$v1\$32768\$8\$1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{86}$/,
  );
  assert.notEqual(calls.createdFields.passwordHash, PASSWORD);
  assert.equal(
    await verifyPassword(PASSWORD, calls.createdFields.passwordHash),
    true,
  );
  assert.deepEqual(result, {
    user: {
      id: 'user-456',
      emailNormalized: 'person@example.com',
    },
  });
  assert.doesNotMatch(
    JSON.stringify(result),
    /password|token|registration-password|scrypt\$/,
  );
});

test('maps duplicate normalized emails to the same generic registration error', async () => {
  const duplicateError = Object.assign(new Error('duplicate key detail'), {
    code: 11000,
    keyValue: { emailNormalized: 'person@example.com' },
  });
  const { calls, service } = makeService(async () => {
    throw duplicateError;
  });

  await assertGenericRegistrationFailure(
    service.registerUser({
      email: ' PERSON@EXAMPLE.COM ',
      password: PASSWORD,
    }),
  );

  assert.equal(calls.createdFields.emailNormalized, 'person@example.com');
});

test('rejects invalid emails without attempting to create a user', async () => {
  const { calls, service } = makeService(async (fields) =>
    makeCreatedUser(fields),
  );

  await assertGenericRegistrationFailure(
    service.registerUser({
      email: 'not-an-email',
      password: PASSWORD,
    }),
  );
  assert.equal(calls.createCount, 0);
});

test('rejects missing and malformed inputs with a safe registration error', async () => {
  const malformedInputs = [
    undefined,
    null,
    [],
    {},
    { email: 'person@example.com' },
    { email: 'person@example.com', password: null },
    { email: 'person@example.com', password: '' },
    { email: 'person@example.com', password: 'x'.repeat(1025) },
  ];

  for (const input of malformedInputs) {
    const { calls, service } = makeService(async (fields) =>
      makeCreatedUser(fields),
    );
    await assertGenericRegistrationFailure(service.registerUser(input));
    assert.equal(calls.createCount, 0);
  }
});

test('requires an explicitly supplied status without choosing a lifecycle value', () => {
  const userModel = { create: async () => null };

  assert.throws(
    () => createRegistrationService({ userModel }),
    /approved initial account status/,
  );
  assert.throws(
    () =>
      createRegistrationService({
        userModel,
        initialStatus: ' '.repeat(33),
      }),
    /approved initial account status/,
  );
});
