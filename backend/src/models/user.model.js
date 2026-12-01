const mongoose = require('mongoose');
const { normalizeEmail } = require('../utils/email-normalization');

const { Schema } = mongoose;
const SCRYPT_V1_HASH_PATTERN =
  /^scrypt\$v1\$32768\$8\$1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{86}$/;

function removePasswordHash(_document, result) {
  delete result.passwordHash;
  return result;
}

const userSchema = new Schema(
  {
    emailNormalized: {
      type: String,
      required: true,
      maxlength: 254,
      set(value) {
        return value === undefined || value === null
          ? value
          : normalizeEmail(value);
      },
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
      match: SCRYPT_V1_HASH_PATTERN,
    },
    status: {
      type: String,
      required: true,
      trim: true,
      maxlength: 32,
    },
    emailVerifiedAt: {
      type: Date,
      default: null,
    },
  },
  {
    strict: 'throw',
    timestamps: true,
    toJSON: { transform: removePasswordHash },
    toObject: { transform: removePasswordHash },
  },
);

userSchema.index(
  { emailNormalized: 1 },
  { unique: true, name: 'uniq_user_email_normalized' },
);

module.exports =
  mongoose.models.User || mongoose.model('User', userSchema);
