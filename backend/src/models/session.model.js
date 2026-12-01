const mongoose = require('mongoose');

const { Schema } = mongoose;
const SHA256_HASH_PATTERN = /^[a-f0-9]{64}$/;

function removeTokenHashes(_document, result) {
  delete result.tokenHash;
  delete result.csrfTokenHash;
  return result;
}

const sessionSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    tokenHash: {
      type: String,
      required: true,
      select: false,
      match: SHA256_HASH_PATTERN,
    },
    csrfTokenHash: {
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
    lastActivityAt: {
      type: Date,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
  },
  {
    strict: 'throw',
    versionKey: false,
    toJSON: { transform: removeTokenHashes },
    toObject: { transform: removeTokenHashes },
  },
);

sessionSchema.index(
  { tokenHash: 1 },
  { unique: true, name: 'uniq_session_token_hash' },
);
sessionSchema.index(
  { userId: 1, revokedAt: 1, expiresAt: 1 },
  { name: 'session_user_revocation_expiry' },
);
sessionSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0, name: 'ttl_session_expiry' },
);

module.exports =
  mongoose.models.Session || mongoose.model('Session', sessionSchema);
