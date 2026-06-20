'use strict';

const mongoose = require('mongoose');
const logger   = require('../utils/logger');

// Orders-service only needs its own database — product data is fetched
// over HTTP from products-service via product.client.js, not from a
// shared database connection.
if (!process.env.MONGO_URI) {
  logger.error('MONGO_URI env variable is required');
  process.exit(1);
}

async function connectDB() {
  try {
    await mongoose.connect(process.env.MONGO_URI, {
      // If MongoDB isn't reachable within 5 seconds on startup, fail fast
      // so the process manager (Docker, PM2) can restart us cleanly
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS:          45000,

      // Keep a small pool of connections ready for concurrent requests
      maxPoolSize: 10,
      minPoolSize: 2,
    });

    logger.info('MongoDB connected (orders-service)');

    // Log when the connection drops so we know if there's a network issue.
    // Mongoose will automatically try to reconnect — we just want visibility.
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

// ── Graceful shutdown ─────────────────────────────────────────────────────────
// Called by server.js when a SIGTERM or SIGINT signal is received.
// Closes the connection cleanly so no queries are cut off mid-flight.
async function disconnectDB() {
  await mongoose.connection.close();
  logger.info('MongoDB connection closed');
}

module.exports = { connectDB, disconnectDB };