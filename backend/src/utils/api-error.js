class ApiError extends Error {
  constructor(statusCode, code, message) {
    super(message);

    if (
      !Number.isInteger(statusCode) ||
      statusCode < 400 ||
      statusCode > 599
    ) {
      throw new TypeError('ApiError statusCode must be between 400 and 599.');
    }

    if (typeof code !== 'string' || !/^[A-Z][A-Z0-9_]*$/.test(code)) {
      throw new TypeError('ApiError code must be a stable uppercase code.');
    }

    if (typeof message !== 'string' || message.trim().length === 0) {
      throw new TypeError('ApiError message must be a non-empty string.');
    }

    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

module.exports = ApiError;
