const assert = require('node:assert/strict');
const { test } = require('node:test');
const ApiError = require('../src/utils/api-error');
const { sendError, sendSuccess } = require('../src/utils/api-response');

function createResponse() {
  return {
    locals: { requestId: 'c0a80123-4567-489a-8abc-0123456789ab' },
    statusCode: null,
    body: null,
    status(statusCode) {
      this.statusCode = statusCode;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

test('success responses use the standard API envelope', () => {
  const response = createResponse();

  sendSuccess(response, { accepted: true }, { meta: { page: 1 } });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, {
    data: { accepted: true },
    meta: {
      page: 1,
      requestId: 'c0a80123-4567-489a-8abc-0123456789ab',
    },
    error: null,
  });
});

test('error responses use the standard API envelope', () => {
  const response = createResponse();

  sendError(response, new ApiError(403, 'FORBIDDEN', 'Access denied.'));

  assert.equal(response.statusCode, 403);
  assert.deepEqual(response.body, {
    data: null,
    meta: {
      requestId: 'c0a80123-4567-489a-8abc-0123456789ab',
    },
    error: {
      code: 'FORBIDDEN',
      message: 'Access denied.',
    },
  });
});

test('unexpected errors are sanitized before returning to clients or logs', () => {
  const errorHandler = require('../src/middleware/error-handler');
  const response = createResponse();
  const logCalls = [];
  const originalConsoleError = console.error;
  console.error = (...args) => logCalls.push(args);

  try {
    errorHandler(
      new Error('mongodb://user:password@host/database'),
      {},
      response,
      (error) => {
        throw error;
      },
    );
  } finally {
    console.error = originalConsoleError;
  }

  assert.equal(response.statusCode, 500);
  assert.equal(response.body.error.code, 'INTERNAL_SERVER_ERROR');
  assert.equal(response.body.error.message, 'Internal server error.');
  assert.doesNotMatch(JSON.stringify(response.body), /mongodb|password|host/);
  assert.doesNotMatch(JSON.stringify(logCalls), /mongodb|password|host/);
});
