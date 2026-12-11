const express = require('express');
const {
  AUTH_RATE_LIMITS,
  SESSION_ABSOLUTE_LIFETIME_MS,
  SESSION_IDLE_TIMEOUT_MS,
} = require('../../config/authentication');
const ApiError = require('../../utils/api-error');
const { sendSuccess } = require('../../utils/api-response');
const { normalizeEmail } = require('../../utils/email-normalization');
const {
  clearAuthenticationCookies,
  getAuthenticationCookieSettings,
  getAuthCookieNames,
  readCookie,
  setAuthenticationCookies,
} = require('../../utils/auth-cookie');
const { createRequireCsrf } = require('../../middleware/require-csrf');
const { createRequireSession } = require('../../middleware/require-session');
const {
  authenticateCredentials,
} = require('../../services/authentication.service');
const { createRegistrationService } = require('../../services/registration.service');
const { sendVerificationEmail } = require('../../services/verification-email-delivery.service');
const {
  createEmailVerificationService,
} = require('../../services/email-verification.service');
const {
  createPasswordResetService,
} = require('../../services/password-reset.service');
const {
  createSessionService,
} = require('../../services/session.service');
const {
  consumeAuthRateLimit,
} = require('../../services/auth-rate-limit.service');
const { recordAuditEvent } = require('../../services/audit.service');
const User = require('../../models/user.model');
const Membership = require('../../models/membership.model');

const INVALID_REQUEST = Object.freeze({
  statusCode: 400,
  code: 'INVALID_REQUEST',
  message: 'Request body is invalid.',
});
const AUTHENTICATION_FAILURE = Object.freeze({
  statusCode: 401,
  code: 'AUTHENTICATION_FAILED',
  message: 'Authentication failed.',
});
const RATE_LIMITED = Object.freeze({
  statusCode: 429,
  code: 'AUTH_RATE_LIMITED',
  message: 'Too many authentication attempts. Try again later.',
});

function invalidRequest() {
  return new ApiError(
    INVALID_REQUEST.statusCode,
    INVALID_REQUEST.code,
    INVALID_REQUEST.message,
  );
}

function apiError(definition) {
  return new ApiError(
    definition.statusCode,
    definition.code,
    definition.message,
  );
}

function clientIp(req) {
  return typeof req.ip === 'string' && req.ip.length > 0
    ? req.ip
    : 'unknown';
}

async function enforceRateLimit(
  res,
  req,
  auditService,
  rateLimitService,
  scope,
  identity,
  policy,
) {
  const result = await rateLimitService.consume(scope, identity, policy);
  if (
    !result ||
    typeof result.allowed !== 'boolean' ||
    !Number.isInteger(result.retryAfterSeconds) ||
    result.retryAfterSeconds < 1
  ) {
    throw new TypeError('The rate-limit service returned an invalid result.');
  }
  if (!result.allowed) {
    await auditService.recordAuditEvent({
      requestId: req.requestId,
      action: 'auth.rate_limited',
      reason: 'threshold_exceeded',
    });
    res.set('Retry-After', String(result.retryAfterSeconds));
    throw apiError(RATE_LIMITED);
  }
}

function recordAuthenticationEvent(
  auditService,
  req,
  action,
  { actorId, reason } = {},
) {
  return auditService.recordAuditEvent({
    requestId: req.requestId,
    action,
    ...(actorId === undefined ? {} : { actorId }),
    ...(reason === undefined ? {} : { reason }),
  });
}

function readRequestBody(body, expectedFields) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw invalidRequest();
  }

  const keys = Object.keys(body);
  if (
    keys.length !== expectedFields.length ||
    !expectedFields.every(
      (field) => Object.hasOwn(body, field) && typeof body[field] === 'string',
    )
  ) {
    throw invalidRequest();
  }

  return body;
}

function createAuthRouter({
  emailVerificationService = createEmailVerificationService(),
  registrationService = createRegistrationService({ initialStatus: 'active' }),
  verificationEmailSender = sendVerificationEmail,
  passwordResetService = createPasswordResetService(),
  authenticationService = { authenticateCredentials },
  sessionService = createSessionService(),
  rateLimitService = { consume: consumeAuthRateLimit },
  auditService = { recordAuditEvent },
  frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000',
  nodeEnv = process.env.NODE_ENV || 'development',
  demoModeEnabled = process.env.DEMO_MODE_ENABLED === 'true',
  demoUserEmail = process.env.DEMO_USER_EMAIL || '',
  userModel = User,
  membershipModel = Membership,
} = {}) {
  if (
    !emailVerificationService ||
    typeof emailVerificationService.verifyEmailToken !== 'function'
  ) {
    throw new TypeError(
      'An email-verification service with a token verifier is required.',
    );
  }
  if (
    !passwordResetService ||
    typeof passwordResetService.resetPassword !== 'function'
  ) {
    throw new TypeError(
      'A password-reset service with a reset method is required.',
    );
  }
  if (
    !authenticationService ||
    typeof authenticationService.authenticateCredentials !== 'function'
  ) {
    throw new TypeError(
      'An authentication service with credential verification is required.',
    );
  }
  if (
    !sessionService ||
    typeof sessionService.createSession !== 'function' ||
    typeof sessionService.findValidSession !== 'function' ||
    typeof sessionService.revokeSession !== 'function' ||
    typeof sessionService.verifySessionCsrf !== 'function'
  ) {
    throw new TypeError('A complete session service is required.');
  }
  if (!rateLimitService || typeof rateLimitService.consume !== 'function') {
    throw new TypeError('A shared authentication rate-limit service is required.');
  }
  if (!auditService || typeof auditService.recordAuditEvent !== 'function') {
    throw new TypeError('An authentication audit service is required.');
  }

  const { frontendOrigin, secureMode } = getAuthenticationCookieSettings(
    frontendUrl,
    nodeEnv,
  );
  const cookieNames = getAuthCookieNames(secureMode);
  const requireSession = createRequireSession({
    sessionService,
    idleTimeoutMs: SESSION_IDLE_TIMEOUT_MS,
    secureMode,
    touchOnSuccess: true,
  });
  const requireLogoutCsrf = createRequireCsrf({
    sessionService,
    idleTimeoutMs: SESSION_IDLE_TIMEOUT_MS,
    secureMode,
    frontendOrigin,
    allowAnonymous: true,
  });

  const router = express.Router();

  // Public demo access is opt-in and only issues sessions for a dedicated
  // account whose only active workspace membership grants demo workspace administration.
  router.post('/demo', async (req, res) => {
    if (!demoModeEnabled || nodeEnv !== 'production') {
      throw new ApiError(404, 'NOT_FOUND', 'This endpoint is not available.');
    }
    if (req.get('Origin') !== frontendOrigin) {
      throw new ApiError(403, 'ORIGIN_NOT_ALLOWED', 'Request origin is not allowed.');
    }
    res.set('Cache-Control', 'no-store');
    await enforceRateLimit(
      res,
      req,
      auditService,
      rateLimitService,
      'demo-session-ip',
      clientIp(req),
      AUTH_RATE_LIMITS.loginIp,
    );

    let normalizedDemoEmail;
    try {
      normalizedDemoEmail = normalizeEmail(demoUserEmail);
    } catch {
      throw new ApiError(503, 'DEMO_NOT_CONFIGURED', 'The demo is not configured.');
    }

    const demoUser = await userModel
      .findOne({ emailNormalized: normalizedDemoEmail })
      .select('_id emailNormalized status emailVerifiedAt');
    if (
      !demoUser ||
      demoUser.status !== 'active' ||
      !(demoUser.emailVerifiedAt instanceof Date) ||
      Number.isNaN(demoUser.emailVerifiedAt.getTime())
    ) {
      throw new ApiError(503, 'DEMO_NOT_CONFIGURED', 'The demo is not configured.');
    }

    const demoAdminMembership = await membershipModel.findOne({
      userId: demoUser._id,
      status: 'active',
      role: 'brokerage_admin',
    }).select('_id');
    const otherActiveMembership = await membershipModel.findOne({
      userId: demoUser._id,
      status: 'active',
      role: { $ne: 'brokerage_admin' },
    }).select('_id');
    const activeMembershipCount = await membershipModel.countDocuments({
      userId: demoUser._id,
      status: 'active',
    });
    if (!demoAdminMembership || otherActiveMembership || activeMembershipCount !== 1) {
      throw new ApiError(503, 'DEMO_NOT_CONFIGURED', 'The demo is not configured.');
    }

    const expiresAt = new Date(Date.now() + SESSION_ABSOLUTE_LIFETIME_MS);
    const createdSession = await sessionService.createSession(demoUser._id, expiresAt);
    if (
      !createdSession ||
      typeof createdSession.sessionSecret !== 'string' ||
      !/^[A-Za-z0-9_-]{43}$/.test(createdSession.sessionSecret) ||
      typeof createdSession.csrfToken !== 'string' ||
      !/^[A-Za-z0-9_-]{43}$/.test(createdSession.csrfToken)
    ) {
      throw new TypeError('The session service returned an invalid secret.');
    }

    setAuthenticationCookies(res, {
      sessionSecret: createdSession.sessionSecret,
      csrfToken: createdSession.csrfToken,
      secureMode,
      maxAgeSeconds: Math.floor(SESSION_ABSOLUTE_LIFETIME_MS / 1000),
    });
    await recordAuthenticationEvent(auditService, req, 'auth.demo_session_created', {
      actorId: String(demoUser._id),
    });
    return sendSuccess(res, {
      user: { id: String(demoUser._id), email: demoUser.emailNormalized },
    });
  });

  router.post('/register', async (req, res) => {
    if (req.get('Origin') !== frontendOrigin) {
      throw new ApiError(403, 'ORIGIN_NOT_ALLOWED', 'Request origin is not allowed.');
    }
    res.set('Cache-Control', 'no-store');
    const { email, password } = readRequestBody(req.body, ['email', 'password']);
    await enforceRateLimit(res, req, auditService, rateLimitService, 'registration-ip', clientIp(req), AUTH_RATE_LIMITS.registrationIp);
    let normalizedEmail;
    try { normalizedEmail = normalizeEmail(email); } catch (error) {
      if (error instanceof TypeError) throw invalidRequest();
      throw error;
    }
    try {
      const created = await registrationService.registerUser({ email: normalizedEmail, password });
      const verification = await emailVerificationService.issueEmailVerificationToken(
        created.user.id, new Date(Date.now() + 24 * 60 * 60 * 1000),
      );
      await verificationEmailSender({
        to: normalizedEmail,
        verificationUrl: new URL(`/verify-email?token=${encodeURIComponent(verification.token)}`, frontendUrl).toString(),
      });
      await recordAuthenticationEvent(auditService, req, 'auth.registration_requested', { actorId: created.user.id });
    } catch (error) {
      if (!(error && error.code === 'REGISTRATION_FAILED')) throw error;
      await recordAuthenticationEvent(auditService, req, 'auth.registration_duplicate_or_invalid', { reason: 'registration_rejected' });
    }
    return sendSuccess(res, { message: 'If the details can be registered, a verification email will be sent. Check your inbox to continue.' }, { statusCode: 202 });
  });

  router.post('/login', async (req, res) => {
    if (req.get('Origin') !== frontendOrigin) {
      throw new ApiError(
        403,
        'ORIGIN_NOT_ALLOWED',
        'Request origin is not allowed.',
      );
    }
    res.set('Cache-Control', 'no-store');
    const { email, password } = readRequestBody(req.body, [
      'email',
      'password',
    ]);

    await enforceRateLimit(
      res,
      req,
      auditService,
      rateLimitService,
      'login-ip',
      clientIp(req),
      AUTH_RATE_LIMITS.loginIp,
    );

    let normalizedEmail;
    try {
      normalizedEmail = normalizeEmail(email);
    } catch (error) {
      if (!(error instanceof TypeError)) {
        throw error;
      }
    }

    if (normalizedEmail) {
      await enforceRateLimit(
        res,
        req,
        auditService,
        rateLimitService,
        'login-account',
        normalizedEmail,
        AUTH_RATE_LIMITS.loginAccount,
      );
    }

    let result;
    try {
      result = await authenticationService.authenticateCredentials({
        email,
        password,
      });
    } catch (error) {
      if (error && error.code === 'AUTHENTICATION_FAILED') {
        await recordAuthenticationEvent(
          auditService,
          req,
          'auth.login_failed',
          { reason: 'credentials_rejected' },
        );
      }

      throw error;
    }

    await recordAuthenticationEvent(
      auditService,
      req,
      'auth.login_credentials_verified',
      { actorId: result.user.id },
    );

    const expiresAt = new Date(
      Date.now() + SESSION_ABSOLUTE_LIFETIME_MS,
    );
    let createdSession;
    try {
      createdSession = await sessionService.createSession(
        result.user.id,
        expiresAt,
      );
    } catch (error) {
      if (error && error.code === 'SESSION_CREATION_FAILED') {
        throw apiError(AUTHENTICATION_FAILURE);
      }

      throw error;
    }
    if (
      !createdSession ||
      typeof createdSession.sessionSecret !== 'string' ||
      !/^[A-Za-z0-9_-]{43}$/.test(createdSession.sessionSecret) ||
      typeof createdSession.csrfToken !== 'string' ||
      !/^[A-Za-z0-9_-]{43}$/.test(createdSession.csrfToken)
    ) {
      throw new TypeError('The session service returned an invalid secret.');
    }

    setAuthenticationCookies(res, {
      sessionSecret: createdSession.sessionSecret,
      csrfToken: createdSession.csrfToken,
      secureMode,
      maxAgeSeconds: Math.floor(
        SESSION_ABSOLUTE_LIFETIME_MS / 1000,
      ),
    });

    return sendSuccess(res, {
      user: {
        id: result.user.id,
        email: result.user.emailNormalized,
      },
    });
  });

  router.get('/me', requireSession, (req, res) => {
    res.set('Cache-Control', 'no-store');
    return sendSuccess(res, { user: req.auth.user });
  });

  router.post('/logout', requireLogoutCsrf, async (req, res) => {
    if (req.auth) {
      const sessionSecret = readCookie(req, cookieNames.session);
      if (sessionSecret) {
        await sessionService.revokeSession(sessionSecret);
      }
      await recordAuthenticationEvent(
        auditService,
        req,
        'auth.logout',
        { actorId: req.auth.user.id },
      );
    }

    clearAuthenticationCookies(res, secureMode);
    res.set('Cache-Control', 'no-store');
    return sendSuccess(res, { loggedOut: true });
  });

  router.post('/verify-email', async (req, res) => {
    const { token } = readRequestBody(req.body, ['token']);
    const result = await emailVerificationService.verifyEmailToken(token);
    return sendSuccess(res, result);
  });

  router.post('/reset-password', async (req, res) => {
    const { token, newPassword } = readRequestBody(req.body, [
      'token',
      'newPassword',
    ]);
    await enforceRateLimit(
      res,
      req,
      auditService,
      rateLimitService,
      'password-reset-ip',
      clientIp(req),
      AUTH_RATE_LIMITS.passwordResetIp,
    );
    await enforceRateLimit(
      res,
      req,
      auditService,
      rateLimitService,
      'password-reset-token',
      token,
      AUTH_RATE_LIMITS.passwordResetToken,
    );
    const result = await passwordResetService.resetPassword(
      token,
      newPassword,
    );
    return sendSuccess(res, result);
  });

  return router;
}

module.exports = {
  createAuthRouter,
};
