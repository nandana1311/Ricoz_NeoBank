const mongoose = require('mongoose');

const { Schema } = mongoose;
const SHA256_HASH_PATTERN = /^[a-f0-9]{64}$/;

function removeTokenHash(_document, result) {
  delete result.tokenHash;
  return result;
}

const authTokenSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    purpose: {
      type: String,
      required: true,
      enum: ['email_verification', 'password_reset'],
    },
    tokenHash: {
      type: String,
      required: true,
      select: false,
      match: SHA256_HASH_PATTERN,
    },
    createdAt: {
      type: Date,
      required: true,
      default: Date.now,
      immutable: true,
    },
    expiresAt: {
      type: Date,
      required: true,
      immutable: true,
    },
    consumedAt: {
      type: Date,
      default: null,
    },
  },
  {
    strict: 'throw',
    versionKey: false,
    toJSON: { transform: removeTokenHash },
    toObject: { transform: removeTokenHash },
  },
);

authTokenSchema.index(
  { tokenHash: 1 },
  { unique: true, name: 'uniq_auth_token_hash' },
);
authTokenSchema.index(
  { userId: 1, purpose: 1, createdAt: -1 },
  { name: 'auth_token_user_purpose_created' },
);
authTokenSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0, name: 'ttl_auth_token_expiry' },
);

module.exports =
  mongoose.models.AuthToken ||
  mongoose.model('AuthToken', authTokenSchema);
