const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createAuthRateLimitService } = require('../src/services/auth-rate-limit.service');

const NOW = new Date('2026-12-01T10:00:00.000Z');
const KEY_SECRET = 'test-only-rate-limit-key-secret-with-32-bytes-minimum';

function createCounterModel() {
  const records = new Map();
  const calls = [];

  return {
    records,
    calls,
    findOneAndUpdate(filter, update, options) {
      calls.push({ filter, update, options });
      let counter = records.get(filter.keyHash);
      if (!counter && options.upsert) {
        counter = {
          keyHash: filter.keyHash,
          count: 0,
          expiresAt: update.$setOnInsert.expiresAt,
        };
        records.set(filter.keyHash, counter);
      }
      if (!counter) {
        return { select: async () => null };
      }

      counter.count += update.$inc.count;
      return { select: async () => ({ ...counter }) };
    },
  };
}

test('stores atomic fixed-window counters under keyed hashes only', async () => {
  const model = createCounterModel();
  const service = createAuthRateLimitService({
    rateLimitModel: model,
    keySecret: KEY_SECRET,
    clock: () => new Date(NOW),
  });

  const results = await Promise.all(
    Array.from({ length: 6 }, () =>
      service.consume('login-account', 'person@example.com', {
        limit: 5,
        windowMs: 15 * 60 * 1000,
      }),
    ),
  );

  assert.equal(results.filter((result) => result.allowed).length, 5);
  assert.equal(results.filter((result) => !result.allowed).length, 1);
  assert.equal(model.records.size, 1);
  assert.equal([...model.records.values()][0].count, 6);
  assert.doesNotMatch(
    JSON.stringify([...model.records.values()]),
    /person@example\.com/,
  );
  assert.equal(model.calls[0].options.upsert, true);
});

test('starts a new counter bucket when the fixed window changes', async () => {
  let currentTime = new Date(NOW);
  const model = createCounterModel();
  const service = createAuthRateLimitService({
    rateLimitModel: model,
    keySecret: KEY_SECRET,
    clock: () => currentTime,
  });

  await service.consume('login-ip', '192.0.2.1', {
    limit: 20,
    windowMs: 15 * 60 * 1000,
  });
  currentTime = new Date(NOW.getTime() + 15 * 60 * 1000);
  const result = await service.consume('login-ip', '192.0.2.1', {
    limit: 20,
    windowMs: 15 * 60 * 1000,
  });

  assert.equal(result.allowed, true);
  assert.equal(model.records.size, 2);
});

test('fails closed when the shared-store key is not configured', async () => {
  const service = createAuthRateLimitService({
    rateLimitModel: createCounterModel(),
    clock: () => new Date(NOW),
  });

  await assert.rejects(
    service.consume('login-ip', '192.0.2.1', {
      limit: 20,
      windowMs: 15 * 60 * 1000,
    }),
    (error) =>
      error.statusCode === 503 &&
      error.code === 'AUTH_RATE_LIMIT_UNAVAILABLE',
  );
});

test('rejects invalid rate-limit policies before accessing the shared store', async () => {
  const model = createCounterModel();
  const service = createAuthRateLimitService({
    rateLimitModel: model,
    keySecret: KEY_SECRET,
    clock: () => new Date(NOW),
  });

  await assert.rejects(
    service.consume('', 'person@example.com', {
      limit: 5,
      windowMs: 1000,
    }),
    TypeError,
  );
  await assert.rejects(
    service.consume('login', '', { limit: 0, windowMs: 1000 }),
    TypeError,
  );
  assert.equal(model.calls.length, 0);
});
