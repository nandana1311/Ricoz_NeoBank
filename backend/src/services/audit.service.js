const AuditEvent = require('../models/audit-event.model');

const REDACTED = '[REDACTED]';
const SENSITIVE_FIELD_PATTERN =
  /password|passwd|secret|token|authorization|cookie|api[_-]?key|otp|one[_-]?time[_-]?password|pin|cvv|cvc|security[_-]?code|card[_-]?number|bank[_-]?credential/i;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

function validateString(fieldName, value, maxLength) {
  if (typeof value !== 'string') {
    throw new TypeError(`${fieldName} must be a string.`);
  }

  const normalizedValue = value.trim();
  if (
    normalizedValue.length === 0 ||
    normalizedValue.length > maxLength ||
    CONTROL_CHARACTERS.test(normalizedValue)
  ) {
    throw new TypeError(`${fieldName} is invalid.`);
  }

  return normalizedValue;
}

function sanitizeValue(value, ancestors = new WeakSet()) {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean'
  ) {
    return value;
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value === 'bigint') {
    return value.toString();
  }

  if (typeof value !== 'object') {
    return undefined;
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }

  if (
    Buffer.isBuffer(value) ||
    value instanceof Error
  ) {
    return REDACTED;
  }

  if (typeof value.toHexString === 'function') {
    return value.toHexString();
  }

  if (ancestors.has(value)) {
    return '[Circular]';
  }

  let source = value;
  if (
    !Array.isArray(source) &&
    typeof source.toObject === 'function'
  ) {
    source = source.toObject({
      depopulate: true,
      getters: false,
      virtuals: false,
    });
  }

  ancestors.add(value);
  let sanitized;

  if (Array.isArray(source)) {
    sanitized = source.map((item) => sanitizeValue(item, ancestors));
  } else {
    const entries =
      source instanceof Map ? Array.from(source.entries()) : Object.entries(source);
    sanitized = {};

    for (const [key, nestedValue] of entries) {
      if (SENSITIVE_FIELD_PATTERN.test(key)) {
        sanitized[key] = REDACTED;
        continue;
      }

      const safeValue = sanitizeValue(nestedValue, ancestors);
      if (safeValue !== undefined) {
        sanitized[key] = safeValue;
      }
    }
  }

  ancestors.delete(value);
  return sanitized;
}

function redactSensitiveFields(value) {
  return sanitizeValue(value);
}

function sanitizeSnapshot(fieldName, value) {
  if (value === null) {
    return null;
  }

  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(`${fieldName} must be an object or null.`);
  }

  return redactSensitiveFields(value);
}

function createAuditService(auditEventModel) {
  if (!auditEventModel || typeof auditEventModel.create !== 'function') {
    throw new TypeError('An audit event model with a create method is required.');
  }

  return async function recordAuditEvent(event, options = {}) {
    if (!event || typeof event !== 'object' || Array.isArray(event)) {
      throw new TypeError('An audit event object is required.');
    }
    if (
      options === null ||
      typeof options !== 'object' ||
      Array.isArray(options)
    ) {
      throw new TypeError('Audit options must be an object.');
    }

    const safeEvent = {
      requestId: validateString('requestId', event.requestId, 64),
      action: validateString('action', event.action, 100),
    };

    if (event.actorId !== undefined && event.actorId !== null) {
      safeEvent.actorId = event.actorId;
    }
    if (event.workspaceId !== undefined && event.workspaceId !== null) {
      safeEvent.workspaceId = event.workspaceId;
    }
    if (event.targetType !== undefined && event.targetType !== null) {
      safeEvent.targetType = validateString('targetType', event.targetType, 100);
    }
    if (event.targetId !== undefined && event.targetId !== null) {
      safeEvent.targetId =
        typeof event.targetId.toHexString === 'function'
          ? event.targetId.toHexString()
          : validateString('targetId', event.targetId, 128);
    }
    if (event.reason !== undefined && event.reason !== null) {
      safeEvent.reason = validateString('reason', event.reason, 1000);
    }
    if (event.before !== undefined) {
      safeEvent.before = sanitizeSnapshot('before', event.before);
    }
    if (event.after !== undefined) {
      safeEvent.after = sanitizeSnapshot('after', event.after);
    }

    if (options.session !== undefined && options.session !== null) {
      if (typeof options.session !== 'object') {
        throw new TypeError('An audit transaction session must be an object.');
      }

      const [createdEvent] = await auditEventModel.create([safeEvent], {
        session: options.session,
      });
      return createdEvent;
    }

    return auditEventModel.create(safeEvent);
  };
}

const recordAuditEvent = createAuditService(AuditEvent);

module.exports = {
  createAuditService,
  recordAuditEvent,
  redactSensitiveFields,
};
