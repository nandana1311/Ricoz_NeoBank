const { timingSafeEqual } = require('node:crypto');
const { generateSecureToken, hashToken } = require('./secure-token');

const SHA256_HASH_PATTERN = /^[a-f0-9]{64}$/;

function generateCsrfToken() {
  return generateSecureToken();
}

function hashCsrfToken(token) {
  return hashToken(token);
}

function verifyCsrfToken(token, expectedHash) {
  if (
    typeof expectedHash !== 'string' ||
    !SHA256_HASH_PATTERN.test(expectedHash)
  ) {
    return false;
  }

  let actualHash;
  try {
    actualHash = hashCsrfToken(token);
  } catch (error) {
    if (error instanceof TypeError) {
      return false;
    }

    throw error;
  }

  return timingSafeEqual(
    Buffer.from(actualHash, 'hex'),
    Buffer.from(expectedHash, 'hex'),
  );
}

module.exports = {
  generateCsrfToken,
  hashCsrfToken,
  verifyCsrfToken,
};
