const ApiError = require('../utils/api-error');
const { sendError } = require('../utils/api-response');

function notFound(_req, res) {
  return sendError(
    res,
    new ApiError(404, 'NOT_FOUND', 'Route not found.'),
  );
}

module.exports = notFound;
