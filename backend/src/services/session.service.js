const Session = require('../models/session.model');
const User = require('../models/user.model');
const ApiError = require('../utils/api-error');
const { isSessionUsable } = require('../utils/auth-record-state');
const {
  generateSecureToken,
  hashToken,
} = require('../utils/secure-token');
const {
  generateCsrfToken,
  hashCsrfToken,
  verifyCsrfToken,
} = require('../utils/csrf-token');
const { isEligibleAccount } = require('./authentication.service');

const SESSION_CREATION_FAILURE = Object.freeze({
  statusCode: 400,
  code: 'SESSION_CREATION_FAILED',
  message: 'Session could not be created.',
});

function sessionCreationFailure() {
  return new ApiError(
    SESSION_CREATION_FAILURE.statusCode,
    SESSION_CREATION_FAILURE.code,
    SESSION_CREATION_FAILURE.message,
  );
}

function createSessionService({
  sessionModel = Session,
  userModel = User,
  clock = () => new Date(),
} = {}) {
  if (
    !sessionModel ||
    typeof sessionModel.create !== 'function' ||
    typeof sessionModel.findOne !== 'function' ||
    typeof sessionModel.findOneAndUpdate !== 'function' ||
    typeof sessionModel.updateMany !== 'function'
  ) {
    throw new TypeError(
      'A session model with create, lookup, and update methods is required.',
    );
  }
  if (!userModel || typeof userModel.findById !== 'function') {
    throw new TypeError('A user model with a lookup method is required.');
  }
  if (typeof clock !== 'function') {
    throw new TypeError('A clock function is required.');
  }

  function getCurrentTime() {
    const currentTime = clock();
    if (!(currentTime instanceof Date) || Number.isNaN(currentTime.getTime())) {
      throw new TypeError('The session service clock must return a valid Date.');
    }

    return currentTime;
  }

  async function loadUsableSessionByHash(tokenHash, includeCsrfHash = false) {
    const session = await sessionModel
      .findOne({ tokenHash })
      .select(
        includeCsrfHash ? '+tokenHash +csrfTokenHash' : '+tokenHash',
      );

    if (!session) {
      return null;
    }

    if (
      !(session.expiresAt instanceof Date) ||
      Number.isNaN(session.expiresAt.getTime())
    ) {
      return null;
    }

    const currentTime = getCurrentTime();
    if (!isSessionUsable(session, currentTime)) {
      return null;
    }

    if (session.userId === null || session.userId === undefined) {
      return null;
    }

    return { currentTime, session, tokenHash };
  }

  function loadUsableSession(sessionSecret, includeCsrfHash = false) {
    let tokenHash;
    try {
      tokenHash = hashToken(sessionSecret);
    } catch (error) {
      if (error instanceof TypeError) {
        return null;
      }

      throw error;
    }

    return loadUsableSessionByHash(tokenHash, includeCsrfHash);
  }

  async function loadEligibleUser(userId) {
    if (userId === null || userId === undefined) {
      return null;
    }

    const user = await userModel
      .findById(userId)
      .select('_id emailNormalized status emailVerifiedAt');

    if (
      !user ||
      user._id === null ||
      user._id === undefined ||
      String(user._id) !== String(userId) ||
      typeof user.emailNormalized !== 'string' ||
      !isEligibleAccount(user)
    ) {
      return null;
    }

    return {
      id: String(user._id),
      emailNormalized: user.emailNormalized,
    };
  }

  async function createSession(userId, expiresAt) {
    if (userId === null || userId === undefined) {
      throw new TypeError('A user ID is required to create a session.');
    }

    const currentTime = getCurrentTime();
    if (expiresAt === undefined) {
      throw new TypeError('An explicit session expiry is required.');
    }
    if (
      !(expiresAt instanceof Date) ||
      Number.isNaN(expiresAt.getTime())
    ) {
      throw new TypeError('expiresAt must be a valid Date.');
    }
    if (expiresAt.getTime() <= currentTime.getTime()) {
      throw new RangeError('The supplied session expiry must be in the future.');
    }

    const user = await loadEligibleUser(userId);
    if (!user) {
      throw sessionCreationFailure();
    }

    const sessionSecret = generateSecureToken();
    const csrfToken = generateCsrfToken();
    const createdSession = await sessionModel.create({
      userId,
      tokenHash: hashToken(sessionSecret),
      csrfTokenHash: hashCsrfToken(csrfToken),
      lastActivityAt: currentTime,
      expiresAt,
    });

    if (
      !createdSession ||
      createdSession._id === null ||
      createdSession._id === undefined
    ) {
      throw new TypeError('The created session record is invalid.');
    }

    return {
      sessionSecret,
      csrfToken,
      session: {
        id: String(createdSession._id),
        userId: user.id,
        createdAt: createdSession.createdAt,
        expiresAt: createdSession.expiresAt,
      },
    };
  }

  function getIdleTimeout(options) {
    if (options === undefined) {
      return null;
    }
    if (
      options === null ||
      typeof options !== 'object' ||
      Array.isArray(options)
    ) {
      throw new TypeError('Session lookup options must be an object.');
    }
    if (options.idleTimeoutMs === undefined) {
      return null;
    }
    if (
      !Number.isInteger(options.idleTimeoutMs) ||
      options.idleTimeoutMs < 1
    ) {
      throw new TypeError('A positive session idle timeout is required.');
    }

    return options.idleTimeoutMs;
  }

  function getLastActivityAt(session) {
    const activityTime =
      session.lastActivityAt === undefined ||
      session.lastActivityAt === null
        ? session.createdAt
        : session.lastActivityAt;

    return activityTime instanceof Date &&
      !Number.isNaN(activityTime.getTime())
      ? activityTime
      : null;
  }

  async function findValidSession(sessionSecret, options) {
    const idleTimeoutMs = getIdleTimeout(options);
    const result = await loadUsableSession(sessionSecret);
    if (!result) {
      return null;
    }

    if (idleTimeoutMs !== null) {
      const lastActivityAt = getLastActivityAt(result.session);
      if (
        !lastActivityAt ||
        lastActivityAt.getTime() > result.currentTime.getTime() ||
        result.currentTime.getTime() - lastActivityAt.getTime() >=
          idleTimeoutMs
      ) {
        return null;
      }
    }

    const user = await loadEligibleUser(result.session.userId);
    if (!user) {
      return null;
    }

    let sessionRecord = result.session;
    if (options && options.touch === true) {
      if (idleTimeoutMs === null) {
        throw new TypeError(
          'An idle timeout is required when touching a session.',
        );
      }

      const idleCutoff = new Date(
        result.currentTime.getTime() - idleTimeoutMs,
      );
      const lastActivityAt = getLastActivityAt(result.session);
      if (!lastActivityAt) {
        return null;
      }

      const activityFilter =
        result.session.lastActivityAt === undefined ||
        result.session.lastActivityAt === null
          ? {
              $or: [
                { lastActivityAt: { $gt: idleCutoff } },
                {
                  lastActivityAt: { $exists: false },
                  createdAt: { $gt: idleCutoff },
                },
              ],
            }
          : { lastActivityAt: { $gt: idleCutoff } };
      sessionRecord = await sessionModel.findOneAndUpdate(
        {
          _id: result.session._id,
          tokenHash: result.tokenHash,
          revokedAt: null,
          expiresAt: { $gt: result.currentTime },
          ...activityFilter,
        },
        { $max: { lastActivityAt: result.currentTime } },
        { new: true },
      );

      if (!sessionRecord) {
        return null;
      }
    }

    const sessionData = sessionRecord.toObject();
    delete sessionData.tokenHash;
    delete sessionData.csrfTokenHash;

    return {
      ...sessionData,
      user,
    };
  }

  async function verifySessionCsrf(sessionSecret, csrfToken) {
    let tokenHash;
    try {
      tokenHash = hashToken(sessionSecret);
    } catch (error) {
      if (error instanceof TypeError) {
        return false;
      }

      throw error;
    }

    const result = await loadUsableSessionByHash(tokenHash, true);
    if (!result || !(await loadEligibleUser(result.session.userId))) {
      return false;
    }

    return verifyCsrfToken(csrfToken, result.session.csrfTokenHash);
  }

  async function revokeSession(sessionSecret) {
    const result = await loadUsableSession(sessionSecret);
    if (!result) {
      return false;
    }

    const revokedSession = await sessionModel.findOneAndUpdate(
      {
        _id: result.session._id,
        tokenHash: result.tokenHash,
        revokedAt: null,
        expiresAt: { $gt: result.currentTime },
      },
      { $set: { revokedAt: result.currentTime } },
      { new: true },
    );

    return Boolean(revokedSession);
  }

  async function revokeAllSessionsForUser(userId) {
    if (userId === null || userId === undefined) {
      throw new TypeError('A user ID is required to revoke sessions.');
    }

    const currentTime = getCurrentTime();
    const result = await sessionModel.updateMany(
      {
        userId,
        revokedAt: null,
        expiresAt: { $gt: currentTime },
      },
      { $set: { revokedAt: currentTime } },
    );

    if (
      !result ||
      !Number.isInteger(result.modifiedCount) ||
      result.modifiedCount < 0
    ) {
      throw new TypeError('The session revocation result is invalid.');
    }

    return result.modifiedCount > 0;
  }

  return {
    createSession,
    findValidSession,
    revokeSession,
    revokeAllSessionsForUser,
    verifySessionCsrf,
  };
}

const sessionService = createSessionService();

module.exports = {
  createSessionService,
  createSession: sessionService.createSession,
  findValidSession: sessionService.findValidSession,
  revokeSession: sessionService.revokeSession,
  revokeAllSessionsForUser: sessionService.revokeAllSessionsForUser,
  verifySessionCsrf: sessionService.verifySessionCsrf,
};
