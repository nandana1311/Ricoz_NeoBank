const { timingSafeEqual } = require('node:crypto');
const ApiError = require('../utils/api-error');
const { getAuthCookieNames, readCookie } = require('../utils/auth-cookie');

const AUTHENTICATION_REQUIRED = Object.freeze({
  statusCode: 401,
  code: 'AUTHENTICATION_REQUIRED',
  message: 'Authentication is required.',
});
const CSRF_FAILURE = Object.freeze({
  statusCode: 403,
  code: 'CSRF_VALIDATION_FAILED',
  message: 'Request could not be validated.',
});
const ORIGIN_FAILURE = Object.freeze({
  statusCode: 403,
  code: 'ORIGIN_NOT_ALLOWED',
  message: 'Request origin is not allowed.',
});

function apiError(definition) {
  return new ApiError(
    definition.statusCode,
    definition.code,
    definition.message,
  );
}

function csrfValuesMatch(cookieValue, headerValue) {
  if (
    typeof cookieValue !== 'string' ||
    typeof headerValue !== 'string' ||
    !/^[A-Za-z0-9_-]{43}$/.test(cookieValue) ||
    !/^[A-Za-z0-9_-]{43}$/.test(headerValue)
  ) {
    return false;
  }

  return timingSafeEqual(
    Buffer.from(cookieValue, 'utf8'),
    Buffer.from(headerValue, 'utf8'),
  );
}

function createRequireCsrf({
  sessionService,
  idleTimeoutMs,
  secureMode,
  frontendOrigin,
  allowAnonymous = false,
} = {}) {
  if (
    !sessionService ||
    typeof sessionService.findValidSession !== 'function' ||
    typeof sessionService.verifySessionCsrf !== 'function'
  ) {
    throw new TypeError('A session service with CSRF verification is required.');
  }
  if (!Number.isInteger(idleTimeoutMs) || idleTimeoutMs < 1) {
    throw new TypeError('A positive session idle timeout is required.');
  }
  if (typeof secureMode !== 'boolean') {
    throw new TypeError('The secure-cookie mode must be explicit.');
  }
  if (typeof frontendOrigin !== 'string' || frontendOrigin.length === 0) {
    throw new TypeError('A trusted frontend origin is required.');
  }

  const cookieNames = getAuthCookieNames(secureMode);

  return async function requireCsrf(req, res, next) {
    res.set('Cache-Control', 'no-store');
    if (req.get('Origin') !== frontendOrigin) {
      return next(apiError(ORIGIN_FAILURE));
    }

    const sessionSecret = readCookie(req, cookieNames.session);
    const session = sessionSecret
      ? await sessionService.findValidSession(sessionSecret, {
          idleTimeoutMs,
        })
      : null;

    if (!session) {
      return allowAnonymous
        ? next()
        : next(apiError(AUTHENTICATION_REQUIRED));
    }

    const csrfCookie = readCookie(req, cookieNames.csrf);
    const csrfHeader = req.get('X-CSRF-Token');
    if (
      !csrfValuesMatch(csrfCookie, csrfHeader) ||
      !(await sessionService.verifySessionCsrf(
        sessionSecret,
        csrfHeader,
      ))
    ) {
      return next(apiError(CSRF_FAILURE));
    }

    const activeSession = await sessionService.findValidSession(
      sessionSecret,
      {
        idleTimeoutMs,
        touch: true,
      },
    );
    if (!activeSession) {
      return allowAnonymous
        ? next()
        : next(apiError(AUTHENTICATION_REQUIRED));
    }

    req.auth = Object.freeze({
      user: Object.freeze({
        id: activeSession.user.id,
        email: activeSession.user.emailNormalized,
      }),
    });

    return next();
  };
}

module.exports = {
  createRequireCsrf,
};
