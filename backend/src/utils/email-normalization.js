const MAX_EMAIL_BYTES = 254;
const WHITESPACE_OR_CONTROL = /[\s\u0000-\u001f\u007f]/u;

function normalizeEmail(email) {
  if (typeof email !== 'string') {
    throw new TypeError('Email address must be a string.');
  }

  const normalizedEmail = email.trim().toLowerCase();
  const separatorIndex = normalizedEmail.indexOf('@');

  if (
    normalizedEmail.length === 0 ||
    Buffer.byteLength(normalizedEmail, 'utf8') > MAX_EMAIL_BYTES ||
    WHITESPACE_OR_CONTROL.test(normalizedEmail) ||
    separatorIndex <= 0 ||
    separatorIndex !== normalizedEmail.lastIndexOf('@') ||
    separatorIndex === normalizedEmail.length - 1
  ) {
    throw new TypeError('Email address is invalid.');
  }

  return normalizedEmail;
}

module.exports = {
  normalizeEmail,
};
