const assert = require('node:assert/strict');
const { test } = require('node:test');
const Session = require('../src/models/session.model');
const {
  createSessionService,
} = require('../src/services/session.service');
const {
  generateSecureToken,
  hashToken,
} = require('../src/utils/secure-token');
const {
  hashCsrfToken,
} = require('../src/utils/csrf-token');

const NOW = new Date('2026-11-27T12:00:00.000Z');
const USER_ID = '674ad5e2a554d8b27f5d1471';
const OTHER_USER_ID = '674ad5e2a554d8b27f5d1472';
const EXPIRY = new Date('2026-11-27T13:00:00.000Z');

function makeEligibleUser(overrides = {}) {
  return {
    _id: USER_ID,
    emailNormalized: 'agent@example.com',
    status: 'active',
    emailVerifiedAt: new Date('2026-11-20T12:00:00.000Z'),
    ...overrides,
  };
}

function makeSession({
  userId = USER_ID,
  createdAt = NOW,
  lastActivityAt = createdAt,
  expiresAt = EXPIRY,
  revokedAt = null,
  token = generateSecureToken(),
  csrfToken = generateSecureToken(),
} = {}) {
  return {
    document: new Session({
      userId,
      tokenHash: hashToken(token),
      csrfTokenHash: hashCsrfToken(csrfToken),
      createdAt,
      lastActivityAt,
      expiresAt,
      revokedAt,
    }),
    token,
    csrfToken,
  };
}

function createQuery(value, onSelect) {
  return {
    select(fields) {
      onSelect(fields);
      return Promise.resolve(value);
    },
  };
}

function createMockUserModel(user) {
  const calls = {
    findById: [],
    selectedFields: [],
  };

  return {
    calls,
    findById(userId) {
      calls.findById.push(userId);
      return createQuery(user, (fields) => {
        calls.selectedFields.push(fields);
      });
    },
  };
}

function createMockSessionModel({
  session = null,
  activeSessions = session ? [session] : [],
} = {}) {
  const calls = {
    createFields: null,
    findOneFilter: null,
    selectedFields: [],
    updateFilter: null,
    update: null,
    updateOptions: null,
    updateCalls: 0,
    updateManyFilter: null,
    updateManyUpdate: null,
    updateManyCalls: 0,
  };

  return {
    calls,
    create(fields) {
      calls.createFields = fields;
      return Promise.resolve(new Session(fields));
    },
    findOne(filter) {
      calls.findOneFilter = filter;
      return createQuery(
        session && session.tokenHash === filter.tokenHash ? session : null,
        (fields) => calls.selectedFields.push(fields),
      );
    },
    findOneAndUpdate(filter, update, options) {
      calls.updateCalls += 1;
      calls.updateFilter = filter;
      calls.update = update;
      calls.updateOptions = options;

      const currentTime = filter.expiresAt.$gt;
      if (
        !session ||
        String(session._id) !== String(filter._id) ||
        session.tokenHash !== filter.tokenHash ||
        session.revokedAt !== null ||
        session.expiresAt.getTime() <= currentTime.getTime()
      ) {
        return Promise.resolve(null);
      }

      if (update.$max) {
        const activityClause = filter.$or
          ? filter.$or.find(
              (clause) =>
                clause.lastActivityAt && clause.lastActivityAt.$gt,
            )
          : filter;
        const activityFilter = activityClause.lastActivityAt
          ? activityClause.lastActivityAt.$gt
          : filter.$or.find((clause) => clause.createdAt).createdAt.$gt;
        const lastActivityAt =
          session.lastActivityAt === undefined ||
          session.lastActivityAt === null
            ? session.createdAt
            : session.lastActivityAt;
        if (
          !(lastActivityAt instanceof Date) ||
          Number.isNaN(lastActivityAt.getTime()) ||
          lastActivityAt.getTime() <= activityFilter.getTime()
        ) {
          return Promise.resolve(null);
        }

        if (
          !session.lastActivityAt ||
          session.lastActivityAt.getTime() <
            update.$max.lastActivityAt.getTime()
        ) {
          session.lastActivityAt = update.$max.lastActivityAt;
        }
      } else {
        session.revokedAt = update.$set.revokedAt;
      }
      return Promise.resolve(session);
    },
    updateMany(filter, update) {
      calls.updateManyCalls += 1;
      calls.updateManyFilter = filter;
      calls.updateManyUpdate = update;

      let modifiedCount = 0;
      for (const activeSession of activeSessions) {
        if (
          String(activeSession.userId) === String(filter.userId) &&
          activeSession.revokedAt === null &&
          activeSession.expiresAt.getTime() > filter.expiresAt.$gt.getTime()
        ) {
          activeSession.revokedAt = update.$set.revokedAt;
          modifiedCount += 1;
        }
      }

      return Promise.resolve({ modifiedCount });
    },
  };
}

function createService(sessionModel, userModel = createMockUserModel(makeEligibleUser())) {
  return createSessionService({
    sessionModel,
    userModel,
    clock: () => new Date(NOW),
  });
}

test('creates a session with explicit expiry and persists only secret hashes', async () => {
  const userModel = createMockUserModel(makeEligibleUser());
  const model = createMockSessionModel();
  const service = createService(model, userModel);

  const result = await service.createSession(USER_ID, EXPIRY);

  assert.equal(typeof result.sessionSecret, 'string');
  assert.equal(typeof result.csrfToken, 'string');
  assert.equal(model.calls.createFields.userId, USER_ID);
  assert.equal(
    model.calls.createFields.tokenHash,
    hashToken(result.sessionSecret),
  );
  assert.equal(
    model.calls.createFields.csrfTokenHash,
    hashCsrfToken(result.csrfToken),
  );
  assert.equal(
    model.calls.createFields.lastActivityAt.getTime(),
    NOW.getTime(),
  );
  assert.notEqual(model.calls.createFields.tokenHash, result.sessionSecret);
  assert.notEqual(model.calls.createFields.csrfTokenHash, result.csrfToken);
  assert.equal(model.calls.createFields.expiresAt, EXPIRY);
  assert.deepEqual(userModel.calls.selectedFields, [
    '_id emailNormalized status emailVerifiedAt',
  ]);
  assert.deepEqual(Object.keys(result).sort(), [
    'csrfToken',
    'session',
    'sessionSecret',
  ]);
  assert.equal(result.session.tokenHash, undefined);
  assert.equal(result.session.csrfTokenHash, undefined);
  assert.equal(JSON.stringify(result.session).includes(result.sessionSecret), false);
  assert.equal(JSON.stringify(result.session).includes(result.csrfToken), false);
  assert.equal(JSON.stringify(result).includes(model.calls.createFields.tokenHash), false);
  assert.equal(JSON.stringify(result).includes(model.calls.createFields.csrfTokenHash), false);
});

test('requires a valid future expiry and an eligible existing user', async () => {
  const originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const model = createMockSessionModel();
    const service = createService(model);

    await assert.rejects(service.createSession(USER_ID), TypeError);
    await assert.rejects(
      service.createSession(USER_ID, new Date('invalid')),
      TypeError,
    );
    await assert.rejects(
      service.createSession(USER_ID, new Date(NOW.getTime())),
      RangeError,
    );
    assert.equal(model.calls.createFields, null);

    for (const user of [
      null,
      makeEligibleUser({ status: 'suspended' }),
      makeEligibleUser({ emailVerifiedAt: null }),
    ]) {
      const userModel = createMockUserModel(user);
      const failingModel = createMockSessionModel();
      const failingService = createService(failingModel, userModel);

      await assert.rejects(
        failingService.createSession(USER_ID, EXPIRY),
        (error) =>
          error.code === 'SESSION_CREATION_FAILED' &&
          error.message === 'Session could not be created.',
      );
      assert.equal(failingModel.calls.createFields, null);
    }
  } finally {
    process.env.NODE_ENV = originalNodeEnv;
  }
});

test('looks up by session-secret hash and returns only safe session and user data', async () => {
  const { document, token, csrfToken } = makeSession();
  const model = createMockSessionModel({ session: document });
  const userModel = createMockUserModel(makeEligibleUser());
  const service = createService(model, userModel);

  const session = await service.findValidSession(token);

  assert.deepEqual(model.calls.findOneFilter, { tokenHash: hashToken(token) });
  assert.notEqual(model.calls.findOneFilter.tokenHash, token);
  assert.deepEqual(model.calls.selectedFields, ['+tokenHash']);
  assert.equal(session.tokenHash, undefined);
  assert.equal(session.csrfTokenHash, undefined);
  assert.deepEqual(session.user, {
    id: USER_ID,
    emailNormalized: 'agent@example.com',
  });
  assert.equal(JSON.stringify(session).includes(token), false);
  assert.equal(JSON.stringify(session).includes(csrfToken), false);
  assert.equal(JSON.stringify(session).includes(hashToken(token)), false);
  assert.equal(JSON.stringify(session).includes(hashCsrfToken(csrfToken)), false);
});

test('fails closed for missing, expired, revoked, orphaned, and ineligible sessions', async () => {
  const expiredSession = makeSession({
    expiresAt: new Date(NOW.getTime()),
  });
  const revokedSession = makeSession({
    revokedAt: new Date('2026-11-27T11:00:00.000Z'),
  });
  const orphanedSession = makeSession();
  const ineligibleSession = makeSession();
  const cases = [
    { session: null, token: generateSecureToken(), user: makeEligibleUser() },
    {
      session: expiredSession.document,
      token: expiredSession.token,
      user: makeEligibleUser(),
    },
    {
      session: revokedSession.document,
      token: revokedSession.token,
      user: makeEligibleUser(),
    },
    {
      session: orphanedSession.document,
      token: orphanedSession.token,
      user: null,
    },
    {
      session: ineligibleSession.document,
      token: ineligibleSession.token,
      user: makeEligibleUser({ status: 'suspended' }),
    },
    {
      session: ineligibleSession.document,
      token: ineligibleSession.token,
      user: makeEligibleUser({ _id: OTHER_USER_ID }),
    },
  ];

  for (const scenario of cases) {
    const model = createMockSessionModel({ session: scenario.session });
    const service = createService(
      model,
      createMockUserModel(scenario.user),
    );
    assert.equal(await service.findValidSession(scenario.token), null);
  }
});

test('fails closed for malformed stored expiry values without throwing', async () => {
  for (const expiresAt of [
    undefined,
    null,
    'not-a-date',
    new Date(Number.NaN),
  ]) {
    const token = generateSecureToken();
    const csrfToken = generateSecureToken();
    const session = {
      _id: '674ad5e2a554d8b27f5d1473',
      userId: USER_ID,
      tokenHash: hashToken(token),
      csrfTokenHash: hashCsrfToken(csrfToken),
      expiresAt,
      revokedAt: null,
    };
    const model = createMockSessionModel({ session });
    const service = createService(model);

    assert.equal(await service.findValidSession(token), null);
    assert.equal(await service.revokeSession(token), false);
    assert.equal(await service.verifySessionCsrf(token, csrfToken), false);
    assert.equal(model.calls.updateCalls, 0);
  }
});

test('rejects missing and malformed secrets before querying the session model', async () => {
  const model = createMockSessionModel();
  const service = createService(model);

  for (const secret of [undefined, null, '', 'not-a-token']) {
    assert.equal(await service.findValidSession(secret), null);
    assert.equal(await service.revokeSession(secret), false);
  }
  assert.equal(model.calls.findOneFilter, null);
});

test('enforces the idle timeout and atomically refreshes active sessions', async () => {
  const active = makeSession({
    lastActivityAt: new Date(NOW.getTime() - 29 * 60 * 1000),
  });
  const model = createMockSessionModel({ session: active.document });
  const service = createService(model);

  const session = await service.findValidSession(active.token, {
    idleTimeoutMs: 30 * 60 * 1000,
    touch: true,
  });

  assert.deepEqual(session.user, {
    id: USER_ID,
    emailNormalized: 'agent@example.com',
  });
  assert.equal(active.document.lastActivityAt.getTime(), NOW.getTime());
  assert.equal(model.calls.update.$max.lastActivityAt.getTime(), NOW.getTime());
  assert.equal(model.calls.updateFilter.revokedAt, null);
  assert.deepEqual(model.calls.updateFilter.expiresAt, { $gt: NOW });

  const idle = makeSession({
    lastActivityAt: new Date(NOW.getTime() - 30 * 60 * 1000),
  });
  const idleModel = createMockSessionModel({ session: idle.document });
  const idleService = createService(idleModel);
  assert.equal(
    await idleService.findValidSession(idle.token, {
      idleTimeoutMs: 30 * 60 * 1000,
      touch: true,
    }),
    null,
  );
  assert.equal(idleModel.calls.updateCalls, 0);
});

test('uses creation time for legacy sessions without an activity timestamp', async () => {
  const recent = makeSession({ lastActivityAt: undefined });
  const model = createMockSessionModel({ session: recent.document });
  const service = createService(model);

  assert.ok(
    await service.findValidSession(recent.token, {
      idleTimeoutMs: 30 * 60 * 1000,
      touch: true,
    }),
  );
  assert.equal(recent.document.lastActivityAt.getTime(), NOW.getTime());

  const old = makeSession({
    createdAt: new Date(NOW.getTime() - 30 * 60 * 1000),
    lastActivityAt: undefined,
  });
  const oldModel = createMockSessionModel({ session: old.document });
  const oldService = createService(oldModel);
  assert.equal(
    await oldService.findValidSession(old.token, {
      idleTimeoutMs: 30 * 60 * 1000,
      touch: true,
    }),
    null,
  );
});

test('revokes an active session atomically and repeated revocation is safe', async () => {
  const { document, token } = makeSession();
  const model = createMockSessionModel({ session: document });
  const service = createService(model);

  assert.equal(await service.revokeSession(token), true);
  assert.deepEqual(model.calls.updateFilter, {
    _id: document._id,
    tokenHash: hashToken(token),
    revokedAt: null,
    expiresAt: { $gt: NOW },
  });
  assert.deepEqual(model.calls.update, { $set: { revokedAt: NOW } });
  assert.deepEqual(model.calls.updateOptions, { new: true });
  assert.equal(await service.revokeSession(token), false);
  assert.equal(model.calls.updateCalls, 1);
});

test('concurrent individual revocation can consume an active session only once', async () => {
  const { document, token } = makeSession();
  const model = createMockSessionModel({ session: document });
  const service = createService(model);

  const results = await Promise.all([
    service.revokeSession(token),
    service.revokeSession(token),
  ]);

  assert.deepEqual(results.sort(), [false, true]);
  assert.equal(model.calls.updateCalls, 2);
});

test('revokes all active sessions for a user and is safe when repeated', async () => {
  const { document: ownSession } = makeSession();
  const { document: otherUserSession } = makeSession({ userId: OTHER_USER_ID });
  const { document: expiredSession } = makeSession({
    expiresAt: new Date(NOW.getTime()),
  });
  const { document: alreadyRevokedSession } = makeSession({
    revokedAt: new Date('2026-11-27T11:00:00.000Z'),
  });
  const model = createMockSessionModel({
    activeSessions: [
      ownSession,
      otherUserSession,
      expiredSession,
      alreadyRevokedSession,
    ],
  });
  const service = createService(model);

  assert.equal(await service.revokeAllSessionsForUser(USER_ID), true);
  assert.deepEqual(model.calls.updateManyFilter, {
    userId: USER_ID,
    revokedAt: null,
    expiresAt: { $gt: NOW },
  });
  assert.deepEqual(model.calls.updateManyUpdate, {
    $set: { revokedAt: NOW },
  });
  assert.equal(ownSession.revokedAt.getTime(), NOW.getTime());
  assert.equal(otherUserSession.revokedAt, null);
  assert.equal(expiredSession.revokedAt, null);
  assert.equal(await service.revokeAllSessionsForUser(USER_ID), false);
  assert.equal(model.calls.updateManyCalls, 2);
});

test('concurrent all-session revocation has an idempotent final state', async () => {
  const { document } = makeSession();
  const model = createMockSessionModel({ activeSessions: [document] });
  const service = createService(model);

  const results = await Promise.all([
    service.revokeAllSessionsForUser(USER_ID),
    service.revokeAllSessionsForUser(USER_ID),
  ]);

  assert.deepEqual(results.sort(), [false, true]);
  assert.equal(document.revokedAt.getTime(), NOW.getTime());
});

test('verifies CSRF only for an active session and eligible associated user', async () => {
  const { document, token, csrfToken } = makeSession();
  const model = createMockSessionModel({ session: document });
  const service = createService(model);

  assert.equal(await service.verifySessionCsrf(token, csrfToken), true);
  assert.deepEqual(model.calls.selectedFields, [
    '+tokenHash +csrfTokenHash',
  ]);
  assert.equal(await service.verifySessionCsrf(token, generateSecureToken()), false);
  assert.equal(await service.verifySessionCsrf(token, null), false);
  assert.equal(await service.verifySessionCsrf('malformed', csrfToken), false);

  const ineligibleService = createService(
    createMockSessionModel({ session: document }),
    createMockUserModel(makeEligibleUser({ status: 'suspended' })),
  );
  assert.equal(
    await ineligibleService.verifySessionCsrf(token, csrfToken),
    false,
  );

  const expiredSession = makeSession({
    expiresAt: new Date(NOW.getTime()),
  });
  const expiredService = createService(
    createMockSessionModel({ session: expiredSession.document }),
  );
  assert.equal(
    await expiredService.verifySessionCsrf(
      expiredSession.token,
      expiredSession.csrfToken,
    ),
    false,
  );
});

test('surfaces persistence failures instead of returning success-shaped results', async () => {
  const expectedError = new Error('persistence unavailable');
  const model = createMockSessionModel();
  model.create = async () => {
    throw expectedError;
  };
  const service = createService(model);

  await assert.rejects(service.createSession(USER_ID, EXPIRY), (error) => {
    assert.equal(error, expectedError);
    return true;
  });
});

test('surfaces lookup and revocation failures to the caller', async () => {
  const { document, token } = makeSession();
  const lookupError = new Error('lookup unavailable');
  const lookupModel = createMockSessionModel({ session: document });
  lookupModel.findOne = () => ({
    select: async () => {
      throw lookupError;
    },
  });
  const lookupService = createService(lookupModel);
  await assert.rejects(lookupService.findValidSession(token), (error) => {
    assert.equal(error, lookupError);
    return true;
  });

  const revokeError = new Error('revocation unavailable');
  const revokeModel = createMockSessionModel({ session: document });
  revokeModel.findOneAndUpdate = async () => {
    throw revokeError;
  };
  const revokeService = createService(revokeModel);
  await assert.rejects(revokeService.revokeSession(token), (error) => {
    assert.equal(error, revokeError);
    return true;
  });

  const revokeAllModel = createMockSessionModel();
  revokeAllModel.updateMany = async () => {
    throw revokeError;
  };
  const revokeAllService = createService(revokeAllModel);
  await assert.rejects(
    revokeAllService.revokeAllSessionsForUser(USER_ID),
    (error) => {
      assert.equal(error, revokeError);
      return true;
    },
  );
});

test('requires the complete model interface and a valid clock', async () => {
  assert.throws(
    () => createSessionService({ sessionModel: {}, clock: () => NOW }),
    TypeError,
  );
  assert.throws(
    () =>
      createSessionService({
        sessionModel: createMockSessionModel(),
        userModel: {},
        clock: () => NOW,
      }),
    TypeError,
  );
  assert.throws(
    () =>
      createSessionService({
        sessionModel: createMockSessionModel(),
        clock: 1,
      }),
    TypeError,
  );

  const { document, token } = makeSession();
  const service = createSessionService({
    sessionModel: createMockSessionModel({ session: document }),
    userModel: createMockUserModel(makeEligibleUser()),
    clock: () => new Date(Number.NaN),
  });

  await assert.rejects(service.findValidSession(token), TypeError);
});
