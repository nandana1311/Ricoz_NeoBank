const ApiError = require('../utils/api-error');
const { getAuthCookieNames, readCookie } = require('../utils/auth-cookie');

function authenticationRequired() {
  return new ApiError(
    401,
    'AUTHENTICATION_REQUIRED',
    'Authentication is required.',
  );
}

function createRequireSession({
  sessionService,
  idleTimeoutMs,
  secureMode,
  touchOnSuccess = false,
} = {}) {
  if (
    !sessionService ||
    typeof sessionService.findValidSession !== 'function'
  ) {
    throw new TypeError('A session service with session lookup is required.');
  }
  if (!Number.isInteger(idleTimeoutMs) || idleTimeoutMs < 1) {
    throw new TypeError('A positive session idle timeout is required.');
  }
  if (typeof secureMode !== 'boolean') {
    throw new TypeError('The secure-cookie mode must be explicit.');
  }

  const cookieName = getAuthCookieNames(secureMode).session;

  return async function requireSession(req, res, next) {
    res.set('Cache-Control', 'no-store');
    const sessionSecret = readCookie(req, cookieName);
    if (!sessionSecret) {
      return next(authenticationRequired());
    }

    const session = await sessionService.findValidSession(sessionSecret, {
      idleTimeoutMs,
      touch: touchOnSuccess,
    });
    if (!session) {
      return next(authenticationRequired());
    }

    req.auth = Object.freeze({
      user: Object.freeze({
        id: session.user.id,
        email: session.user.emailNormalized,
      }),
    });

    return next();
  };
}

module.exports = {
  createRequireSession,
};
