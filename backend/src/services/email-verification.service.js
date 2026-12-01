const User = require('../models/user.model');
const AuthToken = require('../models/auth-token.model');
const ApiError = require('../utils/api-error');
const {
  generateSecureToken,
  hashToken,
  isExpired,
} = require('../utils/secure-token');

const EMAIL_VERIFICATION_FAILURE = Object.freeze({
  statusCode: 400,
  code: 'EMAIL_VERIFICATION_FAILED',
  message: 'Email verification could not be completed.',
});
const EMAIL_VERIFICATION_PURPOSE = 'email_verification';

function verificationFailure() {
  return new ApiError(
    EMAIL_VERIFICATION_FAILURE.statusCode,
    EMAIL_VERIFICATION_FAILURE.code,
    EMAIL_VERIFICATION_FAILURE.message,
  );
}

function createEmailVerificationService({
  userModel = User,
  authTokenModel = AuthToken,
  clock = () => new Date(),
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
    typeof authTokenModel.findOneAndUpdate !== 'function'
  ) {
    throw new TypeError(
      'An auth-token model with create and update methods is required.',
    );
  }
  if (typeof clock !== 'function') {
    throw new TypeError('A clock function is required.');
  }

  function getCurrentTime() {
    const currentTime = clock();
    if (!(currentTime instanceof Date) || Number.isNaN(currentTime.getTime())) {
      throw new TypeError(
        'The email verification clock must return a valid Date.',
      );
    }

    return currentTime;
  }

  async function issueEmailVerificationToken(userId, expiresAt) {
    if (userId === null || userId === undefined) {
      throw verificationFailure();
    }

    const currentTime = getCurrentTime();
    if (isExpired(expiresAt, currentTime)) {
      throw new RangeError(
        'The supplied email verification expiry must be in the future.',
      );
    }

    const user = await userModel.findById(userId).select('_id');
    if (!user) {
      throw verificationFailure();
    }

    const token = generateSecureToken();
    const tokenHash = hashToken(token);
    await authTokenModel.create({
      userId: user._id,
      purpose: EMAIL_VERIFICATION_PURPOSE,
      tokenHash,
      expiresAt,
    });

    return { token, expiresAt };
  }

  async function verifyEmailToken(token) {
    let tokenHash;
    try {
      tokenHash = hashToken(token);
    } catch (error) {
      if (error instanceof TypeError) {
        throw verificationFailure();
      }

      throw error;
    }

    const currentTime = getCurrentTime();
    const consumedToken = await authTokenModel
      .findOneAndUpdate(
        {
          tokenHash,
          purpose: EMAIL_VERIFICATION_PURPOSE,
          consumedAt: null,
          expiresAt: { $gt: currentTime },
        },
        { $set: { consumedAt: currentTime } },
        { new: true },
      )
      .select('userId');

    if (
      !consumedToken ||
      consumedToken.userId === null ||
      consumedToken.userId === undefined
    ) {
      throw verificationFailure();
    }

    const verifiedUser = await userModel
      .findOneAndUpdate(
        {
          _id: consumedToken.userId,
          emailVerifiedAt: null,
        },
        { $set: { emailVerifiedAt: currentTime } },
        { new: true },
      )
      .select('_id emailVerifiedAt');

    if (
      !verifiedUser ||
      verifiedUser._id === null ||
      verifiedUser._id === undefined ||
      !(verifiedUser.emailVerifiedAt instanceof Date) ||
      Number.isNaN(verifiedUser.emailVerifiedAt.getTime())
    ) {
      throw verificationFailure();
    }

    return {
      user: {
        id: String(verifiedUser._id),
        emailVerifiedAt: verifiedUser.emailVerifiedAt,
      },
    };
  }

  return {
    issueEmailVerificationToken,
    verifyEmailToken,
  };
}

module.exports = {
  createEmailVerificationService,
};
