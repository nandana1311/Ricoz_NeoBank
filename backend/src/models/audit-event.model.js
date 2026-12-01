const mongoose = require('mongoose');

const { Schema } = mongoose;

const auditEventSchema = new Schema(
  {
    requestId: {
      type: String,
      required: true,
      immutable: true,
      maxlength: 64,
    },
    actorId: {
      type: Schema.Types.ObjectId,
      default: null,
      immutable: true,
    },
    workspaceId: {
      type: Schema.Types.ObjectId,
      default: null,
      immutable: true,
    },
    action: {
      type: String,
      required: true,
      immutable: true,
      trim: true,
      maxlength: 100,
    },
    targetType: {
      type: String,
      default: null,
      immutable: true,
      trim: true,
      maxlength: 100,
    },
    targetId: {
      type: String,
      default: null,
      immutable: true,
      trim: true,
      maxlength: 128,
    },
    reason: {
      type: String,
      default: null,
      immutable: true,
      maxlength: 1000,
    },
    before: {
      type: Schema.Types.Mixed,
      default: undefined,
      immutable: true,
    },
    after: {
      type: Schema.Types.Mixed,
      default: undefined,
      immutable: true,
    },
    occurredAt: {
      type: Date,
      default: Date.now,
      immutable: true,
    },
  },
  {
    strict: 'throw',
    versionKey: false,
  },
);

auditEventSchema.index({ requestId: 1 });
auditEventSchema.index({ workspaceId: 1, occurredAt: -1 });

auditEventSchema.pre('save', function preventAuditEventUpdates() {
  if (!this.isNew) {
    throw new Error('Audit events are append-only.');
  }
});

for (const operation of [
  'deleteMany',
  'deleteOne',
  'findOneAndDelete',
  'findOneAndReplace',
  'findOneAndUpdate',
  'replaceOne',
  'updateMany',
  'updateOne',
]) {
  auditEventSchema.pre(operation, function preventAuditEventMutation() {
    throw new Error('Audit events are append-only.');
  });
}

auditEventSchema.pre(
  'deleteOne',
  { document: true, query: false },
  function preventAuditEventDocumentDeletion() {
    throw new Error('Audit events are append-only.');
  },
);

module.exports =
  mongoose.models.AuditEvent ||
  mongoose.model('AuditEvent', auditEventSchema);
