const assert = require('node:assert/strict');
const { test } = require('node:test');
const AuditEvent = require('../src/models/audit-event.model');
const {
  createAuditService,
  redactSensitiveFields,
} = require('../src/services/audit.service');

test('redacts sensitive keys recursively while preserving safe values', () => {
  const result = redactSensitiveFields({
    amount: 1250,
    PasswordHash: 'secret-password',
    nested: {
      access_token: 'secret-token',
      note: 'reviewed',
    },
    items: [{ upiPin: '1234', category: 'travel' }],
  });

  assert.deepEqual(result, {
    amount: 1250,
    PasswordHash: '[REDACTED]',
    nested: {
      access_token: '[REDACTED]',
      note: 'reviewed',
    },
    items: [{ upiPin: '[REDACTED]', category: 'travel' }],
  });
});

test('audit service persists only supported fields and redacted snapshots', async () => {
  let persistedEvent;
  const recordAuditEvent = createAuditService({
    async create(event) {
      persistedEvent = event;
      return event;
    },
  });

  await recordAuditEvent({
    requestId: 'c0a80123-4567-489a-8abc-0123456789ab',
    action: 'membership.updated',
    targetType: 'Membership',
    targetId: 'membership-1',
    before: { role: 'old-role', token: 'not-for-storage' },
    after: { role: 'new-role', email: 'user@example.test' },
    password: 'unsupported top-level field',
  });

  assert.deepEqual(persistedEvent, {
    requestId: 'c0a80123-4567-489a-8abc-0123456789ab',
    action: 'membership.updated',
    targetType: 'Membership',
    targetId: 'membership-1',
    before: { role: 'old-role', token: '[REDACTED]' },
    after: { role: 'new-role', email: 'user@example.test' },
  });
});

test('audit service writes through the supplied transaction session', async () => {
  const session = {};
  let createInput;
  const recordAuditEvent = createAuditService({
    async create(events, options) {
      createInput = { events, options };
      return events;
    },
  });

  const event = await recordAuditEvent(
    {
      requestId: 'c0a80123-4567-489a-8abc-0123456789ab',
      action: 'workspace.created',
      targetType: 'Workspace',
      targetId: 'workspace-1',
    },
    { session },
  );

  assert.equal(Array.isArray(createInput.events), true);
  assert.deepEqual(createInput.options, { session });
  assert.equal(event.action, 'workspace.created');
});

test('audit service rejects missing correlation IDs and actions', async () => {
  const recordAuditEvent = createAuditService({
    async create(event) {
      return event;
    },
  });

  await assert.rejects(
    recordAuditEvent({ action: 'membership.updated' }),
    /requestId must be a string/,
  );
  await assert.rejects(
    recordAuditEvent({
      requestId: 'c0a80123-4567-489a-8abc-0123456789ab',
      action: '  ',
    }),
    /action is invalid/,
  );
  await assert.rejects(
    recordAuditEvent({
      requestId: 'c0a80123-4567-489a-8abc-0123456789ab',
      action: 'membership.updated',
      before: 'unstructured snapshot',
    }),
    /before must be an object or null/,
  );
});

test('audit event query updates and deletes are rejected', async () => {
  await assert.rejects(
    AuditEvent.updateOne({}, { $set: { action: 'changed' } }).exec(),
    /Audit events are append-only/,
  );
  await assert.rejects(
    AuditEvent.deleteMany({}).exec(),
    /Audit events are append-only/,
  );
});
