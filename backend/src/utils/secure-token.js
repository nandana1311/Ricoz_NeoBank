const { createHash, randomBytes } = require('node:crypto');

const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

function generateSecureToken() {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

function hashToken(token) {
  if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) {
    throw new TypeError('Token must be a generated 256-bit base64url value.');
  }

  const decodedToken = Buffer.from(token, 'base64url');
  if (
    decodedToken.length !== TOKEN_BYTES ||
    decodedToken.toString('base64url') !== token
  ) {
    throw new TypeError('Token encoding is invalid.');
  }

  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function isExpired(expiresAt, now = new Date()) {
  if (!(expiresAt instanceof Date) || Number.isNaN(expiresAt.getTime())) {
    throw new TypeError('expiresAt must be a valid Date.');
  }

  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new TypeError('now must be a valid Date.');
  }

  return expiresAt.getTime() <= now.getTime();
}

module.exports = {
  generateSecureToken,
  hashToken,
  isExpired,
};
