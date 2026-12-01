const { createHmac } = require('node:crypto');
const AuthRateLimit = require('../models/auth-rate-limit.model');
const ApiError = require('../utils/api-error');

const RATE_LIMIT_CONFIGURATION_ERROR = Object.freeze({
  statusCode: 503,
  code: 'AUTH_RATE_LIMIT_UNAVAILABLE',
  message: 'Authentication is temporarily unavailable.',
});

function unavailableError() {
  return new ApiError(
    RATE_LIMIT_CONFIGURATION_ERROR.statusCode,
    RATE_LIMIT_CONFIGURATION_ERROR.code,
    RATE_LIMIT_CONFIGURATION_ERROR.message,
  );
}

function createAuthRateLimitService({
  rateLimitModel = AuthRateLimit,
  keySecret,
  clock = () => new Date(),
} = {}) {
  if (
    !rateLimitModel ||
    typeof rateLimitModel.findOneAndUpdate !== 'function'
  ) {
    throw new TypeError(
      'A rate-limit model with atomic findOneAndUpdate support is required.',
    );
  }
  if (typeof clock !== 'function') {
    throw new TypeError('A clock function is required.');
  }

  function getCurrentTime() {
    const currentTime = clock();
    if (!(currentTime instanceof Date) || Number.isNaN(currentTime.getTime())) {
      throw new TypeError('The rate-limit clock must return a valid Date.');
    }

    return currentTime;
  }

  async function consume(scope, identity, { limit, windowMs }) {
    if (
      typeof scope !== 'string' ||
      scope.length === 0 ||
      typeof identity !== 'string' ||
      identity.length === 0 ||
      identity.length > 1024 ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      !Number.isInteger(windowMs) ||
      windowMs < 1
    ) {
      throw new TypeError('A valid rate-limit scope, identity, and policy are required.');
    }
    if (
      typeof keySecret !== 'string' ||
      Buffer.byteLength(keySecret, 'utf8') < 32
    ) {
      throw unavailableError();
    }

    const currentTime = getCurrentTime();
    const windowStartMs =
      Math.floor(currentTime.getTime() / windowMs) * windowMs;
    const windowEnd = new Date(windowStartMs + windowMs);
    const keyHash = createHmac('sha256', keySecret)
      .update(`${scope}\u0000${identity}\u0000${windowStartMs}`, 'utf8')
      .digest('hex');
    let counter;

    try {
      counter = await rateLimitModel
        .findOneAndUpdate(
          { keyHash },
          {
            $inc: { count: 1 },
            $setOnInsert: { expiresAt: windowEnd },
          },
          { upsert: true, new: true },
        )
        .select('count');
    } catch (error) {
      if (error && error.code === 11000) {
        counter = await rateLimitModel
          .findOneAndUpdate(
            { keyHash },
            { $inc: { count: 1 } },
            { new: true },
          )
          .select('count');
      } else {
        throw error;
      }
    }

    if (!counter || !Number.isInteger(counter.count) || counter.count < 1) {
      throw new TypeError('The rate-limit store returned an invalid counter.');
    }

    return {
      allowed: counter.count <= limit,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((windowEnd.getTime() - currentTime.getTime()) / 1000),
      ),
    };
  }

  return { consume };
}

const authRateLimitService = createAuthRateLimitService({
  keySecret: process.env.AUTH_RATE_LIMIT_HMAC_KEY,
});

module.exports = {
  createAuthRateLimitService,
  consumeAuthRateLimit: authRateLimitService.consume,
};
