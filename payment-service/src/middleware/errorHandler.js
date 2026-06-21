'use strict';

const logger = require('../utils/logger');

// ── 404 handler — register after all routes ───────────────────────────────────
function notFound(req, res) {
  res.status(404).json({ error: `Route ${req.method} ${req.path} not found` });
}

// ── Centralised error handler ─────────────────────────────────────────────────
// Rules:
//   Never leak stack traces in production.
//   Translate known error types to the correct HTTP status.
//   Log with enough context to join traces across services.
function errorHandler(err, req, res, _next) { // eslint-disable-line no-unused-vars
  // Mongoose schema validation
  if (err.name === 'ValidationError') {
    const details = Object.values(err.errors).map((e) => ({
      field: e.path, message: e.message,
    }));
    return res.status(422).json({ error: 'Validation failed', details });
  }

  // MongoDB duplicate key — most likely idempotency key collision
  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0] || 'field';
    return res.status(409).json({ error: `Duplicate value for ${field}` });
  }

  // Mongoose cast error — bad ObjectId in a URL param
  if (err.name === 'CastError') {
    return res.status(400).json({ error: 'Invalid resource identifier' });
  }

  // Operational errors thrown intentionally by controllers via AppError
  if (err.isOperational) {
    return res.status(err.statusCode || 400).json({ error: err.message });
  }

  // Unexpected — log fully, respond generically
  logger.error(
    { err, reqId: req.id, method: req.method, path: req.path },
    'Unhandled server error'
  );
  return res.status(500).json({
    error: 'Internal server error',
    ...(process.env.NODE_ENV !== 'production' && { detail: err.message }),
  });
}

// ── Operational error class ───────────────────────────────────────────────────
// Use in controllers to surface predictable HTTP errors without stack noise.
class AppError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode    = statusCode;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

module.exports = { notFound, errorHandler, AppError };
