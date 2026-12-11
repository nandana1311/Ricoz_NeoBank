const SESSION_ABSOLUTE_LIFETIME_MS = 12 * 60 * 60 * 1000;
const SESSION_IDLE_TIMEOUT_MS = 30 * 60 * 1000;

const AUTH_RATE_LIMITS = Object.freeze({
  loginAccount: Object.freeze({ limit: 5, windowMs: 15 * 60 * 1000 }),
  loginIp: Object.freeze({ limit: 20, windowMs: 15 * 60 * 1000 }),
  registrationIp: Object.freeze({ limit: 5, windowMs: 60 * 60 * 1000 }),
  passwordResetToken: Object.freeze({ limit: 3, windowMs: 60 * 60 * 1000 }),
  passwordResetIp: Object.freeze({ limit: 10, windowMs: 60 * 60 * 1000 }),
});

module.exports = {
  AUTH_RATE_LIMITS,
  SESSION_ABSOLUTE_LIFETIME_MS,
  SESSION_IDLE_TIMEOUT_MS,
};
