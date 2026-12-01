const cors = require('cors');
const express = require('express');
const apiRoutes = require('./routes/api.routes');
const v1Routes = require('./routes/v1/index.routes');
const requestId = require('./middleware/request-id');
const errorHandler = require('./middleware/error-handler');
const notFound = require('./middleware/not-found');

const app = express();
const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
const frontendOrigin = new URL(frontendUrl).origin;
const trustedProxyCidrs = process.env.TRUST_PROXY_CIDRS;

if (trustedProxyCidrs) {
  const trustedProxies = trustedProxyCidrs
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  if (
    trustedProxies.length === 0 ||
    trustedProxies.some((value) =>
      ['*', 'true', '0.0.0.0/0', '::/0'].includes(value.toLowerCase()),
    )
  ) {
    throw new TypeError(
      'TRUST_PROXY_CIDRS must contain explicit trusted proxy IPs or CIDRs.',
    );
  }
  app.set('trust proxy', trustedProxies);
}

app.use(requestId);
app.use(
  cors({
    origin: frontendOrigin,
    credentials: true,
    exposedHeaders: ['X-Request-Id'],
  }),
);
app.use(express.json());
app.use('/api/v1', v1Routes);
app.use('/api', apiRoutes);
app.use(notFound);
app.use(errorHandler);

module.exports = app;
