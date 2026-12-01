const { promisify } = require('node:util');
const {
  randomBytes,
  scrypt: scryptCallback,
  timingSafeEqual,
} = require('node:crypto');

const scrypt = promisify(scryptCallback);

const SCRYPT_PARAMETERS = Object.freeze({
  N: 32768,
  r: 8,
  p: 1,
  keyLength: 64,
  maxmem: 64 * 1024 * 1024,
});
const SALT_LENGTH = 16;
const MAX_PASSWORD_BYTES = 1024;
const HASH_VERSION = 'v1';
const HASH_PREFIX = `scrypt$${HASH_VERSION}$${SCRYPT_PARAMETERS.N}$${SCRYPT_PARAMETERS.r}$${SCRYPT_PARAMETERS.p}`;

function validatePassword(password) {
  if (typeof password !== 'string') {
    throw new TypeError('Password must be a string.');
  }

  const passwordBytes = Buffer.from(password, 'utf8');
  if (
    passwordBytes.length === 0 ||
    passwordBytes.length > MAX_PASSWORD_BYTES
  ) {
    throw new RangeError(
      `Password must contain between 1 and ${MAX_PASSWORD_BYTES} UTF-8 bytes.`,
    );
  }

  return passwordBytes;
}

function decodeBase64Url(value, expectedLength, fieldName) {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new TypeError(`Password hash ${fieldName} is invalid.`);
  }

  const decoded = Buffer.from(value, 'base64url');
  if (
    decoded.length !== expectedLength ||
    decoded.toString('base64url') !== value
  ) {
    throw new TypeError(`Password hash ${fieldName} is invalid.`);
  }

  return decoded;
}

function parsePasswordHash(encodedHash) {
  if (typeof encodedHash !== 'string') {
    throw new TypeError('Encoded password hash must be a string.');
  }

  const parts = encodedHash.split('$');
  if (
    parts.length !== 7 ||
    parts.slice(0, 5).join('$') !== HASH_PREFIX
  ) {
    throw new TypeError('Encoded password hash format is unsupported.');
  }

  return {
    salt: decodeBase64Url(parts[5], SALT_LENGTH, 'salt'),
    derivedKey: decodeBase64Url(
      parts[6],
      SCRYPT_PARAMETERS.keyLength,
      'derived key',
    ),
  };
}

async function deriveKey(passwordBytes, salt) {
  return scrypt(passwordBytes, salt, SCRYPT_PARAMETERS.keyLength, {
    N: SCRYPT_PARAMETERS.N,
    r: SCRYPT_PARAMETERS.r,
    p: SCRYPT_PARAMETERS.p,
    maxmem: SCRYPT_PARAMETERS.maxmem,
  });
}

async function hashPassword(password) {
  const passwordBytes = validatePassword(password);
  const salt = randomBytes(SALT_LENGTH);
  const derivedKey = await deriveKey(passwordBytes, salt);

  return [
    HASH_PREFIX,
    salt.toString('base64url'),
    derivedKey.toString('base64url'),
  ].join('$');
}

async function verifyPassword(password, encodedHash) {
  const passwordBytes = validatePassword(password);
  const { salt, derivedKey: expectedKey } = parsePasswordHash(encodedHash);
  const actualKey = await deriveKey(passwordBytes, salt);

  return timingSafeEqual(actualKey, expectedKey);
}

module.exports = {
  hashPassword,
  verifyPassword,
};
