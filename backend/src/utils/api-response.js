function getRequestId(res) {
  return res.locals.requestId || null;
}

function sendSuccess(res, data, options = {}) {
  const { statusCode = 200, meta = {} } = options;

  return res.status(statusCode).json({
    data,
    meta: {
      ...meta,
      requestId: getRequestId(res),
    },
    error: null,
  });
}

function sendError(res, apiError) {
  return res.status(apiError.statusCode).json({
    data: null,
    meta: {
      requestId: getRequestId(res),
    },
    error: {
      code: apiError.code,
      message: apiError.message,
    },
  });
}

module.exports = {
  sendError,
  sendSuccess,
};
