const { isExpired } = require('./secure-token');

function assertRecord(record, name) {
  if (record === null || typeof record !== 'object' || Array.isArray(record)) {
    throw new TypeError(`${name} must be an object.`);
  }
}

function isAuthTokenUsable(authToken, now = new Date()) {
  assertRecord(authToken, 'Auth token');
  if (authToken.consumedAt !== null && authToken.consumedAt !== undefined) {
    return false;
  }

  return !isExpired(authToken.expiresAt, now);
}

function isSessionUsable(session, now = new Date()) {
  assertRecord(session, 'Session');
  if (session.revokedAt !== null && session.revokedAt !== undefined) {
    return false;
  }

  return !isExpired(session.expiresAt, now);
}

module.exports = {
  isAuthTokenUsable,
  isSessionUsable,
};
