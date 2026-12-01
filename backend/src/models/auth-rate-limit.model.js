const mongoose = require('mongoose');

const { Schema } = mongoose;
const SHA256_HASH_PATTERN = /^[a-f0-9]{64}$/;

function removeKeyHash(_document, result) {
  delete result.keyHash;
  return result;
}

const authRateLimitSchema = new Schema(
  {
    keyHash: {
      type: String,
      required: true,
      select: false,
      match: SHA256_HASH_PATTERN,
    },
    count: {
      type: Number,
      required: true,
      min: 1,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    strict: 'throw',
    versionKey: false,
    toJSON: { transform: removeKeyHash },
    toObject: { transform: removeKeyHash },
  },
);

authRateLimitSchema.index(
  { keyHash: 1 },
  { unique: true, name: 'uniq_auth_rate_limit_key_hash' },
);
authRateLimitSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0, name: 'ttl_auth_rate_limit_expiry' },
);

module.exports =
  mongoose.models.AuthRateLimit ||
  mongoose.model('AuthRateLimit', authRateLimitSchema);
