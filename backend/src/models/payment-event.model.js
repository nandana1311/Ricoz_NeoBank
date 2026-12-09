const mongoose = require('mongoose');
const { CURRENCY, parseMoney } = require('../utils/commission-money');

const { Schema } = mongoose;
const PAYMENT_EVENT_TYPES = Object.freeze(['receipt', 'correction']);

const paymentEventSchema = new Schema(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
      immutable: true,
    },
    arrangementId: {
      type: Schema.Types.ObjectId,
      ref: 'CommissionArrangement',
      required: true,
      immutable: true,
    },
    amount: {
      type: Schema.Types.Decimal128,
      required: true,
      immutable: true,
      validate: {
        validator: (value) => parseMoney(value.toString()) !== null,
        message: 'Payment amount must be a positive decimal value.',
      },
    },
    currency: {
      type: String,
      required: true,
      enum: [CURRENCY],
      immutable: true,
    },
    paidAt: {
      type: Date,
      required: true,
      immutable: true,
    },
    payerReference: {
      type: String,
      trim: true,
      maxlength: 160,
      default: null,
      validate: {
        validator: (value) =>
          value === null ||
          value === undefined ||
          (value.length > 0 && !/[\u0000-\u001f\u007f]/.test(value)),
        message: 'Payer reference contains invalid characters.',
      },
    },
    paymentMethodLabel: {
      type: String,
      trim: true,
      maxlength: 80,
      default: null,
      validate: {
        validator: (value) =>
          value === null ||
          value === undefined ||
          (value.length > 0 && !/[\u0000-\u001f\u007f]/.test(value)),
        message: 'Payment method label contains invalid characters.',
      },
    },
    transactionReference: {
      type: String,
      trim: true,
      maxlength: 120,
      default: null,
      validate: {
        validator: (value) =>
          value === null ||
          value === undefined ||
          (value.length > 0 && !/[\u0000-\u001f\u007f]/.test(value)),
        message: 'Transaction reference contains invalid characters.',
      },
    },
    documentId: {
      type: Schema.Types.ObjectId,
      ref: 'Document',
      default: null,
      immutable: true,
    },
    eventType: {
      type: String,
      required: true,
      enum: PAYMENT_EVENT_TYPES,
      default: 'receipt',
      immutable: true,
    },
    correctionOfPaymentId: {
      type: Schema.Types.ObjectId,
      ref: 'PaymentEvent',
      default: null,
      immutable: true,
    },
    idempotencyKey: {
      type: String,
      trim: true,
      maxlength: 128,
      default: null,
      immutable: true,
      validate: {
        validator: (value) =>
          value === null ||
          value === undefined ||
          (value.length > 0 && !/[\u0000-\u001f\u007f]/.test(value)),
        message: 'Idempotency key contains invalid characters.',
      },
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: null,
      validate: {
        validator: (value) =>
          value === null ||
          value === undefined ||
          (value.length > 0 && !/[\u0000-\u001f\u007f]/.test(value)),
        message: 'Notes contain invalid characters.',
      },
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true,
    },
  },
  {
    strict: 'throw',
    timestamps: true,
    versionKey: false,
    toJSON: {
      transform(_document, result) {
        if (result.amount !== null && result.amount !== undefined) {
          result.amount = result.amount.toString();
        }
        return result;
      },
    },
  },
);

paymentEventSchema.index(
  { workspaceId: 1, arrangementId: 1, paidAt: -1, _id: -1 },
  { name: 'payment_workspace_arrangement_paidat' },
);

paymentEventSchema.index(
  { workspaceId: 1, arrangementId: 1, eventType: 1, createdAt: -1 },
  { name: 'payment_workspace_arrangement_type' },
);

paymentEventSchema.index(
  { correctionOfPaymentId: 1 },
  { name: 'payment_correction_link' },
);

paymentEventSchema.index(
  { workspaceId: 1, arrangementId: 1, idempotencyKey: 1 },
  {
    name: 'payment_idempotency_unique',
    unique: true,
    partialFilterExpression: {
      idempotencyKey: { $type: 'string', $gt: '' },
    },
  },
);

paymentEventSchema.pre('validate', function validatePaymentEvent() {
  if (this.eventType === 'correction' && !this.correctionOfPaymentId) {
    this.invalidate('correctionOfPaymentId', 'Correction events must reference the original payment.');
  }
  if (this.eventType === 'receipt' && this.correctionOfPaymentId) {
    this.invalidate('correctionOfPaymentId', 'Receipt events must not reference a correction target.');
  }
});

paymentEventSchema.pre('save', async function preventPaymentEventUpdates() {
  if (!this.isNew) {
    const modifiedPaths = this.modifiedPaths();
    if (modifiedPaths && modifiedPaths.length > 0) {
      throw new Error('Payment events are immutable after creation.');
    }
  }
});

for (const operation of [
  'findOneAndUpdate',
  'updateMany',
  'updateOne',
  'replaceOne',
  'findOneAndReplace',
]) {
  paymentEventSchema.pre(operation, function preventPaymentEventMutation() {
    throw new Error('Payment events are immutable after creation.');
  });
}

paymentEventSchema.pre(
  'deleteOne',
  { document: true, query: false },
  function preventPaymentEventDocumentDeletion() {
    throw new Error('Payment events are immutable after creation.');
  },
);

module.exports =
  mongoose.models.PaymentEvent || mongoose.model('PaymentEvent', paymentEventSchema);