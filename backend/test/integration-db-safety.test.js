const assert = require('node:assert/strict');
const { test } = require('node:test');

const {
  ALLOWED_TEST_DB_NAME,
  DEFAULT_TIMEOUT_MS,
  integrationTestConfig,
  assertSafeToDropDatabase,
  isLoopbackHost,
} = require('./helpers/integration-db');

function configWith(uri, extra = {}) {
  return integrationTestConfig({
    MONGODB_TEST_URI: uri,
    ...extra,
  });
}

test('accepts a local in-memory MongoDB URI', () => {
  const config = configWith(
    `mongodb://127.0.0.1:27017/${ALLOWED_TEST_DB_NAME}`,
  );
  assert.equal(config.databaseName, ALLOWED_TEST_DB_NAME);
  assert.ok(config.uri.includes(ALLOWED_TEST_DB_NAME));
  assert.equal(config.serverSelectionTimeoutMS, DEFAULT_TIMEOUT_MS);
});

test('accepts localhost and IPv6 loopback hosts', () => {
  assert.equal(isLoopbackHost('localhost'), true);
  assert.equal(isLoopbackHost('127.0.0.1'), true);
  assert.equal(isLoopbackHost('::1'), true);
  assert.equal(isLoopbackHost('[::1]'), true);
  assert.doesNotThrow(() =>
    configWith(`mongodb://localhost:27017/${ALLOWED_TEST_DB_NAME}`),
  );
  assert.doesNotThrow(() =>
    configWith(`mongodb://[::1]:27017/${ALLOWED_TEST_DB_NAME}`),
  );
});

test('rejects a remote hostname', () => {
  assert.throws(
    () => configWith(`mongodb://db.example.com:27017/${ALLOWED_TEST_DB_NAME}`),
    /loopback host/,
  );
});

test('rejects a remote IP address', () => {
  assert.throws(
    () => configWith(`mongodb://10.0.0.5:27017/${ALLOWED_TEST_DB_NAME}`),
    /loopback host/,
  );
});

test('rejects mongodb+srv:// URIs', () => {
  assert.throws(
    () =>
      configWith(
        `mongodb+srv://cluster0.example.net/${ALLOWED_TEST_DB_NAME}`,
      ),
    /mongodb:\/\/ scheme/,
  );
});

test('rejects a wrong database name', () => {
  assert.throws(
    () => configWith('mongodb://127.0.0.1:27017/other_db'),
    /dedicated/,
  );
});

test('rejects a missing URI', () => {
  assert.throws(() => integrationTestConfig({}), /must be set/);
});

test('rejects embedded credentials', () => {
  assert.throws(
    () =>
      configWith(
        `mongodb://user:pass@127.0.0.1:27017/${ALLOWED_TEST_DB_NAME}`,
      ),
    /credentials/,
  );
});

test('invalid timeout values fall back to the default', () => {
  for (const value of ['', '0', '-5', 'abc', '1.5', '  ']) {
    const config = configWith(
      `mongodb://127.0.0.1:27017/${ALLOWED_TEST_DB_NAME}`,
      { MONGODB_TEST_SERVER_SELECTION_TIMEOUT_MS: value },
    );
    assert.equal(config.serverSelectionTimeoutMS, DEFAULT_TIMEOUT_MS);
  }
  const valid = configWith(
    `mongodb://127.0.0.1:27017/${ALLOWED_TEST_DB_NAME}`,
    { MONGODB_TEST_SERVER_SELECTION_TIMEOUT_MS: '2500' },
  );
  assert.equal(valid.serverSelectionTimeoutMS, 2500);
});

test('drop guard rejects incorrect database names', () => {
  assert.throws(
    () => assertSafeToDropDatabase({ readyState: 1, name: 'other_db', host: '127.0.0.1' }),
    /only/,
  );
});

test('drop guard rejects non-loopback hosts', () => {
  assert.throws(
    () =>
      assertSafeToDropDatabase({
        readyState: 1,
        name: ALLOWED_TEST_DB_NAME,
        host: 'db.example.com',
      }),
    /non-loopback host/,
  );
});

test('drop guard rejects a connection outside the run replica set', () => {
  assert.throws(
    () =>
      assertSafeToDropDatabase(
        { readyState: 1, name: ALLOWED_TEST_DB_NAME, host: '127.0.0.1', port: 27018 },
        { expectedHost: '127.0.0.1', expectedPort: 27017 },
      ),
    /in-memory replica set/,
  );
});

test('drop guard accepts a loopback connection in the run replica set', () => {
  assert.doesNotThrow(() =>
    assertSafeToDropDatabase(
      { readyState: 1, name: ALLOWED_TEST_DB_NAME, host: '127.0.0.1', port: 27017 },
      { expectedHost: '127.0.0.1', expectedPort: 27017 },
    ),
  );
});