const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const app = require('./app');
const connectDatabase = require('./config/database');
const AuthRateLimit = require('./models/auth-rate-limit.model');

const port = process.env.PORT || 5000;

async function startServer() {
  await connectDatabase();
  await AuthRateLimit.createIndexes();

  app.listen(port, () => {
    console.log(`Ricoz API listening on port ${port}.`);
  });
}

startServer().catch(() => {
  console.error(
    'Failed to start the Ricoz API. Check MONGODB_URI and Atlas network access.',
  );
  process.exit(1);
});
