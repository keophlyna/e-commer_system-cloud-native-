'use strict';

const { randomUUID } = require('crypto');

/**
 * requestId.js
 *
 * Attaches a unique correlation ID to every request.
 * If the upstream API Gateway already stamped one, we reuse it
 * so the trace is joinable across services.
 * The ID is echoed back in the response header so clients can
 * reference it in support requests.
 */
function requestId(req, res, next) {
  const id = req.headers['x-request-id'] || randomUUID();
  req.id   = id;
  res.setHeader('X-Request-Id', id);
  next();
}

module.exports = requestId;
