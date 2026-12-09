const path = require('node:path');

const TEST_URI_PATTERN = /^mongodb:\/\/[^\s]+$/i;
const ALLOWED_TEST_DB_NAME = 'ricoz_integration_test';
const DEFAULT_TIMEOUT_MS = 10000;
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

function normalizeHost(hostname) {
  if (typeof hostname !== 'string') {
    return null;
  }
  let host = hostname.trim().toLowerCase();
  if (host.startsWith('[') && host.endsWith(']')) {
    host = host.slice(1, -1);
  }
  return host;
}

function isLoopbackHost(hostname) {
  const host = normalizeHost(hostname);
  return host !== null && LOOPBACK_HOSTS.has(host);
}

function readTimeout(env) {
  const raw = env.MONGODB_TEST_SERVER_SELECTION_TIMEOUT_MS;
  if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw.trim())) {
    return DEFAULT_TIMEOUT_MS;
  }
  const value = Number(raw.trim());
  return Number.isSafeInteger(value) && value > 0 ? value : DEFAULT_TIMEOUT_MS;
}

function integrationTestConfig(env = process.env) {
  const uri = env.MONGODB_TEST_URI;

  if (typeof uri !== 'string' || uri.trim().length === 0) {
    throw new Error(
      'MONGODB_TEST_URI must be set to a dedicated in-memory test database.',
    );
  }

  if (!TEST_URI_PATTERN.test(uri.trim())) {
    throw new Error(
      'MONGODB_TEST_URI must use the mongodb:// scheme; mongodb+srv:// is not allowed.',
    );
  }

  let parsed;
  try {
    parsed = new URL(uri.trim());
  } catch {
    throw new Error('MONGODB_TEST_URI could not be parsed as a URL.');
  }

  if (parsed.protocol !== 'mongodb:') {
    throw new Error(
      'MONGODB_TEST_URI must use the mongodb:// scheme; mongodb+srv:// is not allowed.',
    );
  }

  if (!isLoopbackHost(parsed.hostname)) {
    throw new Error(
      'MONGODB_TEST_URI must target a loopback host (localhost, 127.0.0.1, or ::1).',
    );
  }

  const databaseName = parsed.pathname.replace(/^\//, '');
  if (databaseName !== ALLOWED_TEST_DB_NAME) {
    throw new Error(
      `MONGODB_TEST_URI must target the dedicated "${ALLOWED_TEST_DB_NAME}" database.`,
    );
  }

  if (parsed.username || parsed.password) {
    throw new Error(
      'MONGODB_TEST_URI must not embed credentials; use an isolated local test instance.',
    );
  }

  return {
    uri: uri.trim(),
    databaseName: ALLOWED_TEST_DB_NAME,
    serverSelectionTimeoutMS: readTimeout(env),
  };
}

function assertSafeToDropDatabase(
  connection,
  { expectedHost = null, expectedPort = null } = {},
) {
  if (!connection || connection.readyState !== 1) {
    throw new Error('A connected Mongoose connection is required before cleanup.');
  }

  const name = connection.name;
  if (name !== ALLOWED_TEST_DB_NAME) {
    throw new Error(
      `Refusing to drop database "${name}"; only "${ALLOWED_TEST_DB_NAME}" may be dropped.`,
    );
  }

  if (!isLoopbackHost(connection.host)) {
    throw new Error(
      `Refusing to drop database on non-loopback host "${connection.host}".`,
    );
  }

  if (expectedHost !== null && expectedPort !== null) {
    const actualHost = normalizeHost(connection.host);
    const wantedHost = normalizeHost(expectedHost);
    if (actualHost !== wantedHost || connection.port !== expectedPort) {
      throw new Error(
        'Refusing to drop database: connection does not belong to this test run\'s in-memory replica set.',
      );
    }
  }
}

function integrationTestRoot() {
  return path.resolve(__dirname, '..', '..');
}

module.exports = {
  ALLOWED_TEST_DB_NAME,
  DEFAULT_TIMEOUT_MS,
  integrationTestConfig,
  integrationTestRoot,
  assertSafeToDropDatabase,
  isLoopbackHost,
  normalizeHost,
};