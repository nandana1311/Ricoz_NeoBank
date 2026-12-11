const User = require('../models/user.model');
const ApiError = require('../utils/api-error');
const { normalizeEmail } = require('../utils/email-normalization');
const { hashPassword, verifyPassword } = require('./password.service');

const AUTHENTICATION_FAILURE = Object.freeze({
  statusCode: 401,
  code: 'AUTHENTICATION_FAILED',
  message: 'Authentication failed.',
});
const PASSWORD_TYPE_ERROR_MESSAGE = 'Password must be a string.';
const PASSWORD_RANGE_ERROR_MESSAGE =
  'Password must contain between 1 and 1024 UTF-8 bytes.';

function authenticationFailure() {
  return new ApiError(
    AUTHENTICATION_FAILURE.statusCode,
    AUTHENTICATION_FAILURE.code,
    AUTHENTICATION_FAILURE.message,
  );
}

function isPasswordInputError(error) {
  return (
    (error instanceof TypeError &&
      error.message === PASSWORD_TYPE_ERROR_MESSAGE) ||
    (error instanceof RangeError &&
      error.message === PASSWORD_RANGE_ERROR_MESSAGE)
  );
}

async function performDummyPasswordHash(password) {
  try {
    await hashPassword(password);
  } catch (error) {
    if (isPasswordInputError(error)) {
      return;
    }

    throw error;
  }
}

function isEligibleAccount(user) {
  const isDevelopment =
    (process.env.NODE_ENV || 'development') === 'development';
  return (
    user.status === 'active' &&
    (isDevelopment ||
      (user.emailVerifiedAt instanceof Date &&
        !Number.isNaN(user.emailVerifiedAt.getTime())))
  );
}

function createAuthenticationService({ userModel = User } = {}) {
  if (!userModel || typeof userModel.findOne !== 'function') {
    throw new TypeError('A user model with a lookup method is required.');
  }

  async function authenticateCredentials(credentials) {
    if (
      credentials === null ||
      typeof credentials !== 'object' ||
      Array.isArray(credentials)
    ) {
      throw authenticationFailure();
    }

    let emailNormalized;
    try {
      emailNormalized = normalizeEmail(credentials.email);
    } catch (error) {
      if (error instanceof TypeError) {
        throw authenticationFailure();
      }

      throw error;
    }

    const user = await userModel
      .findOne({ emailNormalized })
      .select('+passwordHash');

    if (!user) {
      await performDummyPasswordHash(credentials.password);
      throw authenticationFailure();
    }

    let passwordMatches;
    try {
      passwordMatches = await verifyPassword(
        credentials.password,
        user.passwordHash,
      );
    } catch (error) {
      if (error instanceof TypeError || error instanceof RangeError) {
        await performDummyPasswordHash(credentials.password);
        throw authenticationFailure();
      }

      throw error;
    }

    if (
      !passwordMatches ||
      !isEligibleAccount(user) ||
      user._id === null ||
      user._id === undefined ||
      typeof user.emailNormalized !== 'string'
    ) {
      throw authenticationFailure();
    }

    return {
      user: {
        id: String(user._id),
        emailNormalized: user.emailNormalized,
      },
    };
  }

  return { authenticateCredentials };
}

const authenticationService = createAuthenticationService();

module.exports = {
  createAuthenticationService,
  isEligibleAccount,
  authenticateCredentials:
    authenticationService.authenticateCredentials,
};
