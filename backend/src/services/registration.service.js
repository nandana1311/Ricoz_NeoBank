const User = require('../models/user.model');
const ApiError = require('../utils/api-error');
const { normalizeEmail } = require('../utils/email-normalization');
const { hashPassword } = require('./password.service');

const REGISTRATION_FAILURE = Object.freeze({
  statusCode: 400,
  code: 'REGISTRATION_FAILED',
  message: 'Unable to complete registration with the provided details.',
});
const PASSWORD_TYPE_ERROR_MESSAGE = 'Password must be a string.';
const PASSWORD_RANGE_ERROR_MESSAGE =
  'Password must contain between 1 and 1024 UTF-8 bytes.';

function registrationFailure() {
  return new ApiError(
    REGISTRATION_FAILURE.statusCode,
    REGISTRATION_FAILURE.code,
    REGISTRATION_FAILURE.message,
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

function isDuplicateKeyError(error) {
  return error !== null && typeof error === 'object' && error.code === 11000;
}

function createRegistrationService({ userModel = User, initialStatus } = {}) {
  if (!userModel || typeof userModel.create !== 'function') {
    throw new TypeError('A user model with a create method is required.');
  }
  if (
    typeof initialStatus !== 'string' ||
    initialStatus.trim().length === 0 ||
    initialStatus.trim().length > 32
  ) {
    throw new TypeError(
      'An approved initial account status within the User model limit is required.',
    );
  }

  async function registerUser(input) {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) {
      throw registrationFailure();
    }

    let emailNormalized;
    try {
      emailNormalized = normalizeEmail(input.email);
    } catch (error) {
      if (error instanceof TypeError) {
        throw registrationFailure();
      }

      throw error;
    }

    let passwordHash;
    try {
      passwordHash = await hashPassword(input.password);
    } catch (error) {
      if (isPasswordInputError(error)) {
        throw registrationFailure();
      }

      throw error;
    }

    let user;
    try {
      user = await userModel.create({
        emailNormalized,
        passwordHash,
        status: initialStatus.trim(),
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw registrationFailure();
      }

      throw error;
    }

    if (
      user === null ||
      typeof user !== 'object' ||
      user._id === null ||
      user._id === undefined ||
      typeof user.emailNormalized !== 'string'
    ) {
      throw new TypeError('The created user record is invalid.');
    }

    return {
      user: {
        id: String(user._id),
        emailNormalized: user.emailNormalized,
      },
    };
  }

  return { registerUser };
}

module.exports = {
  createRegistrationService,
};
