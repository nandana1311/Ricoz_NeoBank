const mongoose = require('mongoose');

const { Schema } = mongoose;
const WORKSPACE_STATUSES = Object.freeze(['active', 'suspended']);

const workspaceSchema = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 120,
      match: /^[^\u0000-\u001f\u007f]{1,120}$/,
    },
    status: {
      type: String,
      required: true,
      enum: WORKSPACE_STATUSES,
      default: 'active',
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
  },
);

workspaceSchema.index(
  { createdBy: 1, createdAt: -1 },
  { name: 'workspace_creator_created_at' },
);
workspaceSchema.index(
  { status: 1, createdAt: -1 },
  { name: 'workspace_status_created_at' },
);

module.exports =
  mongoose.models.Workspace || mongoose.model('Workspace', workspaceSchema);
