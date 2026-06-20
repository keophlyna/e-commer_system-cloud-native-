'use strict';

const pino = require('pino');

/**
 * Production-ready structured logger.
 *
 * - In production:  outputs newline-delimited JSON (fast, machine-readable,
 *                   ingested by Datadog / CloudWatch / Loki / etc.)
 * - In development: pretty-prints via pino-pretty for readability.
 *
 * Sensitive fields are redacted at the transport level — they never
 * reach log storage even if accidentally passed into a log call.
 */
const logger = pino(
  {
    level: process.env.LOG_LEVEL || 'info',
    // Rename pino's default 'msg' → 'message' for wider log-aggregator compat
    messageKey: 'message',
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'req.headers["x-internal-secret"]',
        'req.body.password',
        'req.body.cardNumber',
        'req.body.cvv',
        'req.body.ssn',
      ],
      censor: '[REDACTED]',
    },
    // Add base fields present on every log line
    base: {
      service: 'orders-service',
      env:     process.env.NODE_ENV || 'development',
    },
    // ISO timestamp instead of epoch millis — easier to read in log UIs
    timestamp: pino.stdTimeFunctions.isoTime,
  },
  // pino-pretty only in development — never in production (CPU overhead)
  process.env.NODE_ENV !== 'production'
    ? pino.transport({ target: 'pino-pretty' })
    : undefined
);

module.exports = logger;