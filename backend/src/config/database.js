const mongoose = require('mongoose');

async function connectDatabase() {
  const connectionString = process.env.MONGODB_URI;

  if (!connectionString) {
    throw new Error('MONGODB_URI must be set in the backend environment.');
  }

  await mongoose.connect(connectionString);
  console.log('Connected to MongoDB.');
}

module.exports = connectDatabase;
