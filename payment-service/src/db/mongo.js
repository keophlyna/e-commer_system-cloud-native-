'use strict';

const mongoose = require('mongoose');
const logger   = require('../utils/logger');

if (!process.env.MONGO_URI) {
  logger.error('MONGO_URI env variable is required');
  process.exit(1);
}

async function connectDB() {
  try {
    await mongoose.connect(process.env.MONGO_URI, {
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS:          45000,
      maxPoolSize: 10,
      minPoolSize: 2,
    });
    logger.info('MongoDB connected (payment-service)');

    mongoose.connection.on('disconnected', () =>
      logger.warn('MongoDB disconnected — driver will attempt reconnect')
    );
    mongoose.connection.on('error', (err) =>
      logger.error({ err }, 'MongoDB error')
    );
  } catch (err) {
    logger.error({ err }, 'MongoDB connection failed');
    process.exit(1);
  }
}

async function disconnectDB() {
  await mongoose.connection.close();
  logger.info('MongoDB connection closed');
}

module.exports = { connectDB, disconnectDB };
