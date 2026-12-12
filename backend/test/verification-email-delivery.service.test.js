const assert = require('node:assert/strict');
const { afterEach, test } = require('node:test');
const {
  sendVerificationEmail,
} = require('../src/services/verification-email-delivery.service');

const TO = 'person@example.com';
const URL = 'https://example.com/verify?token=abc123';

function makeFetch({ ok = true, status = 200 } = {}) {
  return async () => ({
    ok,
    status,
  });
}

function env({ NODE_ENV, RESEND_API_KEY, EMAIL_FROM }) {
  const original = {
    NODE_ENV: process.env.NODE_ENV,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    EMAIL_FROM: process.env.EMAIL_FROM,
  };
  if (NODE_ENV === undefined) {
    delete process.env.NODE_ENV;
  } else {
    process.env.NODE_ENV = NODE_ENV;
  }
  if (RESEND_API_KEY === undefined) {
    delete process.env.RESEND_API_KEY;
  } else {
    process.env.RESEND_API_KEY = RESEND_API_KEY;
  }
  if (EMAIL_FROM === undefined) {
    delete process.env.EMAIL_FROM;
  } else {
    process.env.EMAIL_FROM = EMAIL_FROM;
  }
  return () => {
    process.env.NODE_ENV = original.NODE_ENV;
    process.env.RESEND_API_KEY = original.RESEND_API_KEY;
    process.env.EMAIL_FROM = original.EMAIL_FROM;
  };
}

afterEach(() => {
  delete process.env.NODE_ENV;
  delete process.env.RESEND_API_KEY;
  delete process.env.EMAIL_FROM;
});

test('development without email config logs the verification URL instead of sending', async () => {
  const restore = env({ NODE_ENV: 'development' });
  let logs = '';
  const originalLog = console.log;
  console.log = (...args) => {
    logs += args.join(' ') + '\n';
  };
  let fetchCalled = false;
  try {
    await sendVerificationEmail({
      to: TO,
      verificationUrl: URL,
      fetchImpl: async () => {
        fetchCalled = true;
        return { ok: true, status: 200 };
      },
    });
    assert.equal(fetchCalled, false);
    assert.match(logs, /LOCAL DEV: Email verification URL/);
    assert.match(logs, /To: person@example.com/);
    assert.match(logs, /Open in browser: https:\/\/example.com\/verify\?token=abc123/);
  } finally {
    console.log = originalLog;
    restore();
  }
});

test('unset NODE_ENV is treated as development and logs the verification URL', async () => {
  const restore = env({ NODE_ENV: undefined });
  let logs = '';
  const originalLog = console.log;
  console.log = (...args) => {
    logs += args.join(' ') + '\n';
  };
  try {
    await sendVerificationEmail({ to: TO, verificationUrl: URL });
    assert.match(logs, /LOCAL DEV: Email verification URL/);
  } finally {
    console.log = originalLog;
    restore();
  }
});

test('production without email config throws EMAIL_DELIVERY_UNAVAILABLE', async () => {
  const restore = env({ NODE_ENV: 'production' });
  let fetchCalled = false;
  await assert.rejects(
    sendVerificationEmail({
      to: TO,
      verificationUrl: URL,
      fetchImpl: async () => {
        fetchCalled = true;
        return { ok: true, status: 200 };
      },
    }),
    (error) => {
      assert.equal(error.statusCode, 503);
      assert.equal(error.code, 'EMAIL_DELIVERY_UNAVAILABLE');
      assert.equal(
        error.message,
        'Email delivery is not configured. Set RESEND_API_KEY and EMAIL_FROM.',
      );
      assert.equal(fetchCalled, false);
      return true;
    },
  );
  restore();
});

test('production with email config performs real Resend delivery', async () => {
  const restore = env({
    NODE_ENV: 'production',
    RESEND_API_KEY: 're_testkey',
    EMAIL_FROM: 'noreply@example.com',
  });
  let capturedBody = null;
  let capturedHeaders = null;
  let capturedUrl = null;
  await sendVerificationEmail({
    to: TO,
    verificationUrl: URL,
    fetchImpl: async (url, options) => {
      capturedUrl = url;
      capturedHeaders = options.headers;
      capturedBody = JSON.parse(options.body);
      return { ok: true, status: 200 };
    },
  });
  restore();
  assert.equal(capturedUrl, 'https://api.resend.com/emails');
  assert.equal(capturedHeaders.Authorization, 'Bearer re_testkey');
  assert.equal(capturedHeaders['Content-Type'], 'application/json');
  assert.equal(capturedBody.from, 'noreply@example.com');
  assert.deepEqual(capturedBody.to, [TO]);
  assert.equal(capturedBody.subject, 'Verify your FINBANK account');
  assert.match(capturedBody.html, /Verify your email address/);
  assert.equal(capturedBody.html.includes(URL), true);
});

test('non-ok Resend response throws EMAIL_DELIVERY_UNAVAILABLE', async () => {
  const restore = env({
    NODE_ENV: 'production',
    RESEND_API_KEY: 're_testkey',
    EMAIL_FROM: 'noreply@example.com',
  });
  await assert.rejects(
    sendVerificationEmail({
      to: TO,
      verificationUrl: URL,
      fetchImpl: makeFetch({ ok: false, status: 500 }),
    }),
    (error) => {
      assert.equal(error.statusCode, 503);
      assert.equal(error.code, 'EMAIL_DELIVERY_UNAVAILABLE');
      assert.equal(error.message, 'Verification email could not be sent.');
      return true;
    },
  );
  restore();
});
