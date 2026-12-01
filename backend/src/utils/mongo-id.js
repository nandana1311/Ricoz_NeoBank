const mongoose = require('mongoose');

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

function toObjectId(value) {
  if (value instanceof mongoose.Types.ObjectId) {
    return value;
  }
  if (typeof value !== 'string' || !OBJECT_ID_PATTERN.test(value)) {
    return null;
  }

  return new mongoose.Types.ObjectId(value);
}

function objectIdToString(value) {
  const objectId = toObjectId(value);
  return objectId ? objectId.toHexString() : null;
}

module.exports = {
  objectIdToString,
  toObjectId,
};
