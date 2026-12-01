const { randomUUID } = require('node:crypto');

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function requestId(req, res, next) {
  const suppliedId = req.get('X-Request-Id');
  const id =
    typeof suppliedId === 'string' && UUID_PATTERN.test(suppliedId)
      ? suppliedId.toLowerCase()
      : randomUUID();

  req.requestId = id;
  res.locals.requestId = id;
  res.set('X-Request-Id', id);
  next();
}

module.exports = requestId;
