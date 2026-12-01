const assert = require('node:assert/strict');
const { once } = require('node:events');
const { after, before, test } = require('node:test');
const app = require('../src/app');

let server;
let baseUrl;

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) {
    server.close();
    await once(server, 'close');
  }
});

test('preserves the health endpoint body and adds a request correlation header', async () => {
  const response = await fetch(`${baseUrl}/api/health`);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok' });
  assert.match(
    response.headers.get('x-request-id'),
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
  );
});

test('validates and propagates an incoming request ID', async () => {
  const requestId = 'c0a80123-4567-489a-8abc-0123456789ab';
  const response = await fetch(`${baseUrl}/api/v1/not-implemented`, {
    headers: { 'X-Request-Id': requestId },
  });
  const body = await response.json();

  assert.equal(response.headers.get('x-request-id'), requestId);
  assert.equal(body.meta.requestId, requestId);
});

test('replaces an invalid incoming request ID', async () => {
  const invalidRequestId = 'not-a-uuid';
  const response = await fetch(`${baseUrl}/api/v1/not-implemented`, {
    headers: { 'X-Request-Id': invalidRequestId },
  });
  const requestId = response.headers.get('x-request-id');

  assert.notEqual(requestId, invalidRequestId);
  assert.match(
    requestId,
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
  );
});

test('uses the standard error envelope for unknown versioned routes', async () => {
  const response = await fetch(`${baseUrl}/api/v1/not-implemented`);
  const body = await response.json();

  assert.equal(response.status, 404);
  assert.equal(body.data, null);
  assert.equal(body.error.code, 'NOT_FOUND');
  assert.equal(body.error.message, 'Route not found.');
  assert.equal(body.meta.requestId, response.headers.get('x-request-id'));
});

test('returns a safe validation error for malformed JSON', async () => {
  const response = await fetch(`${baseUrl}/api/v1/example`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{',
  });
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.equal(body.error.code, 'INVALID_JSON');
  assert.equal(body.error.message, 'Request body contains invalid JSON.');
  assert.equal(body.meta.requestId, response.headers.get('x-request-id'));
});

test('returns a safe payload-too-large error for oversized JSON', async () => {
  const bodyText = `{"value":"${'a'.repeat(1024 * 101)}"}`;
  const response = await fetch(`${baseUrl}/api/v1/example`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: bodyText,
  });
  const body = await response.json();

  assert.equal(response.status, 413);
  assert.equal(body.error.code, 'PAYLOAD_TOO_LARGE');
  assert.equal(body.error.message, 'Request body is too large.');
});

test('exposes the request ID header to the configured frontend origin', async () => {
  const response = await fetch(`${baseUrl}/api/health`, {
    headers: { Origin: 'http://localhost:3000' },
  });

  assert.equal(
    response.headers.get('access-control-allow-origin'),
    'http://localhost:3000',
  );
  assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
  assert.match(
    response.headers.get('access-control-expose-headers'),
    /X-Request-Id/i,
  );
});
