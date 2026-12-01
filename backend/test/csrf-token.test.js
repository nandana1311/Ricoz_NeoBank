const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  generateCsrfToken,
  hashCsrfToken,
  verifyCsrfToken,
} = require('../src/utils/csrf-token');

test('generates CSRF tokens and verifies their SHA-256 hashes', () => {
  const token = generateCsrfToken();
  const anotherToken = generateCsrfToken();
  const tokenHash = hashCsrfToken(token);

  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(token, anotherToken);
  assert.match(tokenHash, /^[a-f0-9]{64}$/);
  assert.equal(verifyCsrfToken(token, tokenHash), true);
});

test('rejects tampered tokens and hashes', () => {
  const token = generateCsrfToken();
  const tokenHash = hashCsrfToken(token);
  const replacement = token[0] === 'A' ? 'B' : 'A';
  const tamperedToken = `${replacement}${token.slice(1)}`;
  const replacementHashChar = tokenHash[0] === 'a' ? 'b' : 'a';
  const tamperedHash = `${replacementHashChar}${tokenHash.slice(1)}`;

  assert.equal(verifyCsrfToken(tamperedToken, tokenHash), false);
  assert.equal(verifyCsrfToken(token, tamperedHash), false);
});

test('rejects malformed, missing, and non-canonical inputs safely', () => {
  const validToken = generateCsrfToken();
  const validHash = hashCsrfToken(validToken);

  for (const token of [
    undefined,
    null,
    '',
    'short-token',
    'a'.repeat(43),
    `${'a'.repeat(42)}!`,
    ` ${validToken}`,
    123,
    {},
  ]) {
    assert.equal(verifyCsrfToken(token, validHash), false);
  }

  for (const hash of [
    undefined,
    null,
    '',
    'a'.repeat(63),
    'A'.repeat(64),
    `${'a'.repeat(63)}!`,
    123,
    {},
  ]) {
    assert.equal(verifyCsrfToken(validToken, hash), false);
  }

  assert.throws(() => hashCsrfToken(undefined), TypeError);
});
