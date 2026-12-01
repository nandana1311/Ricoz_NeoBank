const ApiError = require('../utils/api-error');
const { sendError } = require('../utils/api-response');

function errorHandler(error, _req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  let apiError = error;
  if (error && error.type === 'entity.parse.failed') {
    apiError = new ApiError(
      400,
      'INVALID_JSON',
      'Request body contains invalid JSON.',
    );
  } else if (error && error.type === 'entity.too.large') {
    apiError = new ApiError(
      413,
      'PAYLOAD_TOO_LARGE',
      'Request body is too large.',
    );
  }

  if (!(apiError instanceof ApiError)) {
    console.error('Unhandled API error.', {
      requestId: res.locals.requestId || null,
    });
    apiError = new ApiError(
      500,
      'INTERNAL_SERVER_ERROR',
      'Internal server error.',
    );
  }

  return sendError(res, apiError);
}

module.exports = errorHandler;
