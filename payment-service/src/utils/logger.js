'use strict';

const pino = require('pino');

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  messageKey: 'message',
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["x-internal-secret"]',
      'req.body.cardNumber',
      'req.body.cvv',
    ],
    censor: '[REDACTED]',
  },
  base: {
    service: 'payment-service',
    env:     process.env.NODE_ENV || 'development',
  },
  timestamp: pino.stdTimeFunctions.isoTime,
}, process.env.NODE_ENV !== 'production' ? pino.transport({ target: 'pino-pretty' }) : undefined);

module.exports = logger;
