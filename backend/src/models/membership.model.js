const mongoose = require('mongoose');
const { WORKSPACE_ROLES } = require('../config/authorization');

const { Schema } = mongoose;
const MEMBERSHIP_STATUSES = Object.freeze(['active', 'suspended']);
const WORKSPACE_ROLE_VALUES = Object.freeze(Object.values(WORKSPACE_ROLES));

const membershipSchema = new Schema(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
      immutable: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true,
    },
    role: {
      type: String,
      required: true,
      enum: WORKSPACE_ROLE_VALUES,
    },
    status: {
      type: String,
      required: true,
      enum: MEMBERSHIP_STATUSES,
      default: 'active',
    },
    joinedAt: {
      type: Date,
      required: true,
      default: Date.now,
      immutable: true,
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

membershipSchema.index(
  { workspaceId: 1, userId: 1 },
  { unique: true, name: 'uniq_membership_workspace_user' },
);
membershipSchema.index(
  { userId: 1, status: 1, workspaceId: 1 },
  { name: 'membership_user_status_workspace' },
);
membershipSchema.index(
  { workspaceId: 1, status: 1, role: 1 },
  { name: 'membership_workspace_status_role' },
);

module.exports =
  mongoose.models.Membership || mongoose.model('Membership', membershipSchema);
