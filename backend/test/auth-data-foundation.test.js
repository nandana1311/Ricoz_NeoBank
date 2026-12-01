const assert = require('node:assert/strict');
const { test } = require('node:test');
const AuthRateLimit = require('../src/models/auth-rate-limit.model');
const AuthToken = require('../src/models/auth-token.model');
const Session = require('../src/models/session.model');
const User = require('../src/models/user.model');
const { sendSuccess } = require('../src/utils/api-response');
const {
  isAuthTokenUsable,
  isSessionUsable,
} = require('../src/utils/auth-record-state');
const { hashPassword, verifyPassword } = require('../src/services/password.service');
const { normalizeEmail } = require('../src/utils/email-normalization');
const {
  generateSecureToken,
  hashToken,
  isExpired,
} = require('../src/utils/secure-token');

test('normalizes email by trimming and lowercasing without provider-specific rewrites', () => {
  assert.equal(
    normalizeEmail('  Person+tag@Example.COM  '),
    'person+tag@example.com',
  );
});

test('rejects invalid email normalization inputs', () => {
  for (const value of [
    undefined,
    null,
    '',
    '   ',
    'not-an-email',
    'person@@example.com',
    'person @example.com',
    `${'a'.repeat(250)}@example.com`,
  ]) {
    assert.throws(() => normalizeEmail(value), TypeError);
  }
});

test('normalizes User email on assignment and requires a versioned password hash', async () => {
  const passwordHash = await hashPassword('example-password');
  const user = new User({
    emailNormalized: ' Agent@Example.com ',
    passwordHash,
    status: 'active',
  });

  await user.validate();
  assert.equal(user.emailNormalized, 'agent@example.com');
  assert.equal(User.schema.path('passwordHash').options.select, false);

  const invalidUser = new User({
    emailNormalized: 'agent@example.com',
    passwordHash: 'plaintext-password',
    status: 'active',
  });
  await assert.rejects(invalidUser.validate(), /passwordHash/);
});

test('defines named unique indexes for normalized emails and token hashes', () => {
  const userIndexes = User.schema.indexes();
  const sessionIndexes = Session.schema.indexes();
  const authTokenIndexes = AuthToken.schema.indexes();
  const rateLimitIndexes = AuthRateLimit.schema.indexes();

  assert.ok(
    userIndexes.some(
      ([keys, options]) =>
        keys.emailNormalized === 1 &&
        options.unique === true &&
        options.name === 'uniq_user_email_normalized',
    ),
  );
  assert.ok(
    sessionIndexes.some(
      ([keys, options]) =>
        keys.tokenHash === 1 &&
        options.unique === true &&
        options.name === 'uniq_session_token_hash',
    ),
  );
  assert.ok(
    sessionIndexes.some(
      ([keys, options]) =>
        keys.expiresAt === 1 && options.expireAfterSeconds === 0,
    ),
  );
  assert.ok(
    authTokenIndexes.some(
      ([keys, options]) =>
        keys.tokenHash === 1 &&
        options.unique === true &&
        options.name === 'uniq_auth_token_hash',
    ),
  );
  assert.ok(
    rateLimitIndexes.some(
      ([keys, options]) =>
        keys.keyHash === 1 &&
        options.unique === true &&
        options.name === 'uniq_auth_rate_limit_key_hash',
    ),
  );
  assert.ok(
    rateLimitIndexes.some(
      ([keys, options]) =>
        keys.expiresAt === 1 &&
        options.expireAfterSeconds === 0 &&
        options.name === 'ttl_auth_rate_limit_expiry',
    ),
  );
  assert.ok(
    authTokenIndexes.some(
      ([keys, options]) =>
        keys.expiresAt === 1 && options.expireAfterSeconds === 0,
    ),
  );
  assert.equal(Session.schema.path('expiresAt').options.default, undefined);
  assert.equal(AuthToken.schema.path('expiresAt').options.default, undefined);
});

test('excludes password and token hashes from model and API serialization', async () => {
  assert.equal(User.schema.path('passwordHash').options.select, false);
  assert.equal(Session.schema.path('tokenHash').options.select, false);
  assert.equal(Session.schema.path('csrfTokenHash').options.select, false);
  assert.equal(AuthToken.schema.path('tokenHash').options.select, false);

  const hash = 'a'.repeat(64);
  const user = new User({
    emailNormalized: 'agent@example.com',
    passwordHash: await hashPassword('example-password'),
    status: 'active',
  });
  const session = new Session({
    userId: user._id,
    tokenHash: hash,
    csrfTokenHash: 'b'.repeat(64),
    expiresAt: new Date('2026-11-28T12:00:00.000Z'),
  });
  const authToken = new AuthToken({
    userId: user._id,
    purpose: 'email_verification',
    tokenHash: hash,
    expiresAt: new Date('2026-11-28T12:00:00.000Z'),
  });
  const rateLimit = new AuthRateLimit({
    keyHash: hash,
    count: 1,
    expiresAt: new Date('2026-11-28T12:00:00.000Z'),
  });

  for (const document of [user, session, authToken, rateLimit]) {
    const serialized = JSON.stringify(document);
    const plainObject = document.toObject();

    assert.doesNotMatch(
      serialized,
      /passwordHash|tokenHash|csrfTokenHash|keyHash/,
    );
    assert.equal(Object.hasOwn(plainObject, 'passwordHash'), false);
    assert.equal(Object.hasOwn(plainObject, 'tokenHash'), false);
    assert.equal(Object.hasOwn(plainObject, 'csrfTokenHash'), false);
    assert.equal(Object.hasOwn(plainObject, 'keyHash'), false);
  }

  let responseBody;
  const response = {
    locals: { requestId: 'test-request-id' },
    status() {
      return this;
    },
    json(body) {
      responseBody = body;
      return this;
    },
  };
  sendSuccess(response, user);
  assert.doesNotMatch(
    JSON.stringify(responseBody),
    /passwordHash|tokenHash|csrfTokenHash/,
  );
});

test('scrypt password hashes are versioned, salted, and verifiable', async () => {
  const password = 'correct horse battery staple';
  const firstHash = await hashPassword(password);
  const secondHash = await hashPassword(password);

  assert.match(firstHash, /^scrypt\$v1\$32768\$8\$1\$/);
  assert.notEqual(firstHash, secondHash);
  assert.equal(await verifyPassword(password, firstHash), true);
  assert.equal(await verifyPassword('incorrect password', firstHash), false);
  assert.doesNotMatch(firstHash, /correct horse battery staple/);
});

test('rejects invalid passwords and malformed or unsupported hashes', async () => {
  await assert.rejects(hashPassword(''), RangeError);
  await assert.rejects(hashPassword('x'.repeat(1025)), RangeError);
  await assert.rejects(hashPassword(123), TypeError);
  await assert.rejects(verifyPassword('password', 'plaintext'), /unsupported/);
  await assert.rejects(
    verifyPassword('password', 'scrypt$v2$32768$8$1$invalid$invalid'),
    /unsupported/,
  );
  await assert.rejects(verifyPassword(null, 'malformed'), TypeError);
});

test('rejects tampered password hashes and non-canonical hash encodings', async () => {
  const validHash = await hashPassword('correct horse battery staple');
  const parts = validHash.split('$');
  const replacement = parts[6][0] === 'A' ? 'B' : 'A';
  parts[6] = `${replacement}${parts[6].slice(1)}`;
  const alphabet =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const saltLastIndex = alphabet.indexOf(parts[5].slice(-1));
  const nonCanonicalSaltLastIndex =
    (saltLastIndex & 60) | ((saltLastIndex & 3) === 0 ? 1 : 0);
  const malformedParts = validHash.split('$');
  malformedParts[5] =
    `${malformedParts[5].slice(0, -1)}${alphabet[nonCanonicalSaltLastIndex]}`;

  assert.equal(
    await verifyPassword('correct horse battery staple', parts.join('$')),
    false,
  );
  await assert.rejects(
    verifyPassword('correct horse battery staple', malformedParts.join('$')),
    TypeError,
  );
});

test('generates unique 256-bit tokens and stores only a deterministic hash', () => {
  const token = generateSecureToken();
  const anotherToken = generateSecureToken();
  const tokenHash = hashToken(token);

  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(token, anotherToken);
  assert.match(tokenHash, /^[a-f0-9]{64}$/);
  assert.equal(hashToken(token), tokenHash);
  assert.notEqual(hashToken(anotherToken), tokenHash);
});

test('rejects invalid raw token inputs', () => {
  for (const value of [
    undefined,
    null,
    '',
    'short-token',
    'a'.repeat(43),
    `${'a'.repeat(42)}!`,
    ` ${'a'.repeat(43)}`,
    123,
    {},
  ]) {
    assert.throws(() => hashToken(value), TypeError);
  }
});

test('validates token expiry at the exact expiration boundary', () => {
  const now = new Date('2026-11-27T12:00:00.000Z');
  const future = new Date('2026-11-27T12:00:01.000Z');
  const atBoundary = new Date(now);
  const past = new Date('2026-11-27T11:59:59.000Z');

  assert.equal(isExpired(future, now), false);
  assert.equal(isExpired(atBoundary, now), true);
  assert.equal(isExpired(past, now), true);
});

test('rejects invalid expiry dates and clock values', () => {
  assert.throws(() => isExpired('2026-11-27T12:00:00.000Z'), TypeError);
  assert.throws(() => isExpired(new Date(Number.NaN)), TypeError);
  assert.throws(() => isExpired(new Date(), 'now'), TypeError);
});

test('rejects expired or consumed auth tokens', () => {
  const now = new Date('2026-11-27T12:00:00.000Z');

  assert.equal(
    isAuthTokenUsable(
      { expiresAt: new Date('2026-11-27T12:00:01.000Z'), consumedAt: null },
      now,
    ),
    true,
  );
  assert.equal(
    isAuthTokenUsable(
      { expiresAt: new Date('2026-11-27T12:00:00.000Z'), consumedAt: null },
      now,
    ),
    false,
  );
  assert.equal(
    isAuthTokenUsable(
      {
        expiresAt: new Date('2026-11-27T12:00:01.000Z'),
        consumedAt: new Date('2026-11-27T11:00:00.000Z'),
      },
      now,
    ),
    false,
  );
});

test('rejects expired or revoked sessions', () => {
  const now = new Date('2026-11-27T12:00:00.000Z');

  assert.equal(
    isSessionUsable(
      { expiresAt: new Date('2026-11-27T12:00:01.000Z'), revokedAt: null },
      now,
    ),
    true,
  );
  assert.equal(
    isSessionUsable(
      { expiresAt: new Date('2026-11-27T12:00:00.000Z'), revokedAt: null },
      now,
    ),
    false,
  );
  assert.equal(
    isSessionUsable(
      {
        expiresAt: new Date('2026-11-27T12:00:01.000Z'),
        revokedAt: new Date('2026-11-27T11:00:00.000Z'),
      },
      now,
    ),
    false,
  );
});

test('rejects malformed auth-token and session state inputs', () => {
  for (const value of [undefined, null, [], 'record']) {
    assert.throws(() => isAuthTokenUsable(value), TypeError);
    assert.throws(() => isSessionUsable(value), TypeError);
  }

  assert.throws(
    () => isAuthTokenUsable({ expiresAt: 'not-a-date', consumedAt: null }),
    TypeError,
  );
  assert.throws(
    () => isSessionUsable({ expiresAt: new Date(Number.NaN), revokedAt: null }),
    TypeError,
  );
});
