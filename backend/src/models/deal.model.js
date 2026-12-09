const mongoose = require('mongoose');
const {
  DEAL_STATUS_VALUES,
  DEAL_STATUSES,
} = require('../config/deal-lifecycle');

const { Schema } = mongoose;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

const statusHistorySchema = new Schema(
  {
    fromStatus: {
      type: String,
      enum: [...DEAL_STATUS_VALUES, null],
      default: null,
      required: false,
    },
    toStatus: {
      type: String,
      enum: DEAL_STATUS_VALUES,
      required: true,
    },
    changedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true,
    },
    changedAt: {
      type: Date,
      required: true,
      immutable: true,
    },
    reason: {
      type: String,
      trim: true,
      maxlength: 1000,
      validate: {
        validator: (value) =>
          value === undefined ||
          value === null ||
          (value.length > 0 && !CONTROL_CHARACTERS.test(value)),
        message: 'Status history reason is invalid.',
      },
    },
  },
  { _id: false },
);

const dealSchema = new Schema(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
      immutable: true,
    },
    dealCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      minlength: 1,
      maxlength: 50,
      match: /^[A-Z0-9][A-Z0-9._/-]{0,49}$/,
      immutable: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 160,
      validate: {
        validator: (value) => !CONTROL_CHARACTERS.test(value),
        message: 'Deal title contains invalid characters.',
      },
    },
    propertyReference: {
      type: String,
      trim: true,
      maxlength: 100,
      validate: {
        validator: (value) =>
          value === undefined || !CONTROL_CHARACTERS.test(value),
        message: 'Property reference contains invalid characters.',
      },
    },
    propertyAddress: {
      type: String,
      trim: true,
      maxlength: 500,
      validate: {
        validator: (value) =>
          value === undefined || !CONTROL_CHARACTERS.test(value),
        message: 'Property address contains invalid characters.',
      },
    },
    transactionType: {
      type: String,
      trim: true,
      maxlength: 80,
      validate: {
        validator: (value) =>
          value === undefined || !CONTROL_CHARACTERS.test(value),
        message: 'Transaction type contains invalid characters.',
      },
    },
    clientName: {
      type: String,
      trim: true,
      maxlength: 160,
      validate: {
        validator: (value) =>
          value === undefined || !CONTROL_CHARACTERS.test(value),
        message: 'Client name contains invalid characters.',
      },
    },
    assignedAgentId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    expectedCloseDate: {
      type: Date,
      default: null,
    },
    closedAt: {
      type: Date,
      default: null,
    },
    source: {
      type: String,
      trim: true,
      maxlength: 100,
      validate: {
        validator: (value) =>
          value === undefined || !CONTROL_CHARACTERS.test(value),
        message: 'Deal source contains invalid characters.',
      },
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 4000,
      validate: {
        validator: (value) =>
          value === undefined || !CONTROL_CHARACTERS.test(value),
        message: 'Deal notes contain invalid characters.',
      },
    },
    status: {
      type: String,
      required: true,
      enum: DEAL_STATUS_VALUES,
      default: DEAL_STATUSES.PROSPECTING,
    },
    statusHistory: {
      type: [statusHistorySchema],
      default: [],
    },
    archivedAt: {
      type: Date,
      default: null,
    },
    archivedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true,
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    strict: 'throw',
    timestamps: true,
    versionKey: false,
    toJSON: {
      transform(_document, result) {
        delete result.__v;
        return result;
      },
    },
  },
);

dealSchema.index(
  { workspaceId: 1, dealCode: 1 },
  { unique: true, name: 'uniq_deal_workspace_code' },
);
dealSchema.index(
  { workspaceId: 1, status: 1, createdAt: -1, _id: -1 },
  { name: 'deal_workspace_status_created' },
);
dealSchema.index(
  { workspaceId: 1, updatedAt: -1, _id: -1 },
  { name: 'deal_workspace_updated' },
);
dealSchema.index(
  { workspaceId: 1, assignedAgentId: 1, status: 1 },
  { name: 'deal_workspace_agent_status' },
);

module.exports =
  mongoose.models.Deal || mongoose.model('Deal', dealSchema);
