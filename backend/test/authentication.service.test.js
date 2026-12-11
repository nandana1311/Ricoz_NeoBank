const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const ApiError = require('../src/utils/api-error');
const { hashPassword } = require('../src/services/password.service');
const {
  createAuthenticationService,
} = require('../src/services/authentication.service');

const PASSWORD = 'correct horse battery staple';
let passwordHash;

before(async () => {
  passwordHash = await hashPassword(PASSWORD);
});

function makeUser(overrides = {}) {
  return {
    _id: 'user-123',
    emailNormalized: 'person@example.com',
    passwordHash,
    status: 'active',
    emailVerifiedAt: new Date('2026-11-28T12:00:00.000Z'),
    ...overrides,
  };
}

function makeService(user) {
  const calls = {
    filter: null,
    selectedFields: null,
    lookupCount: 0,
  };
  const userModel = {
    findOne(filter) {
      calls.lookupCount += 1;
      calls.filter = filter;
      return {
        select(fields) {
          calls.selectedFields = fields;
          return Promise.resolve(user);
        },
      };
    },
  };

  return {
    calls,
    service: createAuthenticationService({ userModel }),
  };
}

async function captureAuthenticationFailure(promise) {
  let capturedError;
  await assert.rejects(promise, (error) => {
    capturedError = error;
    assert.ok(error instanceof ApiError);
    assert.equal(error.statusCode, 401);
    assert.equal(error.code, 'AUTHENTICATION_FAILED');
    assert.equal(error.message, 'Authentication failed.');
    return true;
  });

  return {
    statusCode: capturedError.statusCode,
    code: capturedError.code,
    message: capturedError.message,
  };
}

test('normalizes email before lookup and returns only safe user fields', async () => {
  const { calls, service } = makeService(makeUser());

  const result = await service.authenticateCredentials({
    email: '  Person@Example.COM ',
    password: PASSWORD,
  });

  assert.deepEqual(calls.filter, { emailNormalized: 'person@example.com' });
  assert.equal(calls.selectedFields, '+passwordHash');
  assert.deepEqual(result, {
    user: {
      id: 'user-123',
      emailNormalized: 'person@example.com',
    },
  });
  assert.doesNotMatch(
    JSON.stringify(result),
    /passwordHash|tokenHash|csrfTokenHash|correct horse battery staple/,
  );
});

test('unknown email and incorrect password produce the same safe failure', async () => {
  const knownUser = makeService(makeUser());
  const unknownUser = makeService(null);

  const wrongPasswordFailure = await captureAuthenticationFailure(
    knownUser.service.authenticateCredentials({
      email: 'person@example.com',
      password: 'incorrect password',
    }),
  );
  const unknownEmailFailure = await captureAuthenticationFailure(
    unknownUser.service.authenticateCredentials({
      email: 'missing@example.com',
      password: PASSWORD,
    }),
  );

  assert.deepEqual(unknownEmailFailure, wrongPasswordFailure);
});

test('rejects unverified accounts in production with the generic authentication failure', async () => {
  const { service } = makeService(makeUser({ emailVerifiedAt: null }));

  const originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    await captureAuthenticationFailure(
      service.authenticateCredentials({
        email: 'person@example.com',
        password: PASSWORD,
      }),
    );
  } finally {
    process.env.NODE_ENV = originalNodeEnv;
  }
});

test('allows unverified active accounts to sign in in development', async () => {
  const { service } = makeService(makeUser({ emailVerifiedAt: null }));

  const originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'development';
  try {
    const result = await service.authenticateCredentials({
      email: 'person@example.com',
      password: PASSWORD,
    });

    assert.deepEqual(result, {
      user: {
        id: 'user-123',
        emailNormalized: 'person@example.com',
      },
    });
  } finally {
    process.env.NODE_ENV = originalNodeEnv;
  }
});

test('enforces email verification in production even with valid credentials', async () => {
  const { service } = makeService(makeUser({ emailVerifiedAt: null }));

  const originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    await captureAuthenticationFailure(
      service.authenticateCredentials({
        email: 'person@example.com',
        password: PASSWORD,
      }),
    );
  } finally {
    process.env.NODE_ENV = originalNodeEnv;
  }
});

test('rejects suspended and otherwise non-active accounts', async () => {
  for (const status of ['suspended', 'pending', '']) {
    const { service } = makeService(makeUser({ status }));
    await captureAuthenticationFailure(
      service.authenticateCredentials({
        email: 'person@example.com',
        password: PASSWORD,
      }),
    );
  }
});

test('rejects malformed credentials without exposing validation details', async () => {
  const malformedEmail = makeService(makeUser());
  const malformedPassword = makeService(makeUser());
  const missingCredentials = makeService(makeUser());

  await captureAuthenticationFailure(
    malformedEmail.service.authenticateCredentials({
      email: 'not-an-email',
      password: PASSWORD,
    }),
  );
  await captureAuthenticationFailure(
    malformedPassword.service.authenticateCredentials({
      email: 'person@example.com',
      password: null,
    }),
  );
  await captureAuthenticationFailure(
    missingCredentials.service.authenticateCredentials(undefined),
  );

  assert.equal(malformedEmail.calls.lookupCount, 0);
});

test('maps malformed stored hashes to a generic failure without leaking them', async () => {
  const malformedHash = 'plaintext-password-hash';
  const { service } = makeService(makeUser({ passwordHash: malformedHash }));

  const failure = await captureAuthenticationFailure(
    service.authenticateCredentials({
      email: 'person@example.com',
      password: PASSWORD,
    }),
  );

  assert.doesNotMatch(
    JSON.stringify(failure),
    /plaintext-password-hash|person@example.com|correct horse battery staple/,
  );
});
