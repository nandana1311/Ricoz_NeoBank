const User = require('../models/user.model');
const AuthToken = require('../models/auth-token.model');
const Session = require('../models/session.model');
const ApiError = require('../utils/api-error');
const {
  generateSecureToken,
  hashToken,
  isExpired,
} = require('../utils/secure-token');
const { hashPassword } = require('./password.service');

const PASSWORD_RESET_PURPOSE = 'password_reset';
const PASSWORD_RESET_FAILURE = Object.freeze({
  statusCode: 400,
  code: 'PASSWORD_RESET_FAILED',
  message: 'Password reset could not be completed.',
});
const PASSWORD_RESET_ACCEPTED = Object.freeze({ accepted: true });
const PASSWORD_RESET_COMPLETED = Object.freeze({ reset: true });
const PASSWORD_TYPE_ERROR_MESSAGE = 'Password must be a string.';
const PASSWORD_RANGE_ERROR_MESSAGE =
  'Password must contain between 1 and 1024 UTF-8 bytes.';

function passwordResetFailure() {
  return new ApiError(
    PASSWORD_RESET_FAILURE.statusCode,
    PASSWORD_RESET_FAILURE.code,
    PASSWORD_RESET_FAILURE.message,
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

function createPasswordResetService({
  userModel = User,
  authTokenModel = AuthToken,
  sessionModel = Session,
  clock = () => new Date(),
  generateToken = generateSecureToken,
} = {}) {
  if (
    !userModel ||
    typeof userModel.findById !== 'function' ||
    typeof userModel.findOneAndUpdate !== 'function'
  ) {
    throw new TypeError(
      'A user model with lookup and update methods is required.',
    );
  }
  if (
    !authTokenModel ||
    typeof authTokenModel.create !== 'function' ||
    typeof authTokenModel.findOneAndUpdate !== 'function' ||
    !authTokenModel.db ||
    typeof authTokenModel.db.startSession !== 'function'
  ) {
    throw new TypeError(
      'An auth-token model with transactional create and update support is required.',
    );
  }
  if (
    !sessionModel ||
    typeof sessionModel.updateMany !== 'function'
  ) {
    throw new TypeError('A session model with an update method is required.');
  }
  if (typeof clock !== 'function') {
    throw new TypeError('A clock function is required.');
  }
  if (typeof generateToken !== 'function') {
    throw new TypeError('A secure token generator function is required.');
  }

  function getCurrentTime() {
    const currentTime = clock();
    if (!(currentTime instanceof Date) || Number.isNaN(currentTime.getTime())) {
      throw new TypeError('The password-reset clock must return a valid Date.');
    }

    return currentTime;
  }

  async function issuePasswordResetToken(userId, expiresAt) {
    const currentTime = getCurrentTime();
    if (isExpired(expiresAt, currentTime)) {
      throw new RangeError(
        'The supplied password-reset expiry must be in the future.',
      );
    }
    if (userId === null || userId === undefined) {
      return PASSWORD_RESET_ACCEPTED;
    }

    const token = generateToken();
    const tokenHash = hashToken(token);
    const user = await userModel.findById(userId).select('_id');
    if (!user) {
      return PASSWORD_RESET_ACCEPTED;
    }

    await authTokenModel.create({
      userId: user._id,
      purpose: PASSWORD_RESET_PURPOSE,
      tokenHash,
      expiresAt,
    });

    return PASSWORD_RESET_ACCEPTED;
  }

  async function resetPassword(token, newPassword) {
    let tokenHash;
    try {
      tokenHash = hashToken(token);
    } catch (error) {
      if (error instanceof TypeError) {
        throw passwordResetFailure();
      }

      throw error;
    }

    let passwordHash;
    try {
      passwordHash = await hashPassword(newPassword);
    } catch (error) {
      if (isPasswordInputError(error)) {
        throw passwordResetFailure();
      }

      throw error;
    }

    const currentTime = getCurrentTime();
    const transactionSession = await authTokenModel.db.startSession();
    let resetCompleted = false;

    try {
      await transactionSession.withTransaction(async () => {
        const consumedToken = await authTokenModel
          .findOneAndUpdate(
            {
              tokenHash,
              purpose: PASSWORD_RESET_PURPOSE,
              consumedAt: null,
              expiresAt: { $gt: currentTime },
            },
            { $set: { consumedAt: currentTime } },
            { new: true, session: transactionSession },
          )
          .select('userId');

        if (
          !consumedToken ||
          consumedToken.userId === null ||
          consumedToken.userId === undefined
        ) {
          throw passwordResetFailure();
        }

        const updatedUser = await userModel
          .findOneAndUpdate(
            { _id: consumedToken.userId },
            { $set: { passwordHash } },
            { new: true, session: transactionSession },
          )
          .select('_id');

        if (
          !updatedUser ||
          updatedUser._id === null ||
          updatedUser._id === undefined
        ) {
          throw passwordResetFailure();
        }

        await sessionModel.updateMany(
          {
            userId: consumedToken.userId,
            revokedAt: null,
            expiresAt: { $gt: currentTime },
          },
          { $set: { revokedAt: currentTime } },
          { session: transactionSession },
        );

        resetCompleted = true;
      });
    } finally {
      await transactionSession.endSession();
    }

    if (!resetCompleted) {
      throw passwordResetFailure();
    }

    return PASSWORD_RESET_COMPLETED;
  }

  return {
    issuePasswordResetToken,
    resetPassword,
  };
}

module.exports = {
  createPasswordResetService,
};
