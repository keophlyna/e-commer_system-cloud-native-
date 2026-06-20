'use strict';

/**
 * authenticate.js
 *
 * Supports two ways a request can arrive at orders-service:
 *
 * 1. Via the API Gateway (normal flow) — the gateway already verified the
 *    JWT and forwards identity as plain headers: x-user-id, x-user-role,
 *    x-user-email. We trust these because only the gateway can reach this
 *    service in production (it sits behind the gateway on the internal network).
 *
 * 2. Direct Bearer token (fallback / direct testing in Postman without
 *    going through the gateway) — we verify the JWT ourselves using the
 *    same shared JWT_SECRET as auth-service.
 *
 * The gateway-header path is checked first since that's the real production
 * flow; the Bearer token path exists mainly for local testing convenience.
 */

const jwt    = require('jsonwebtoken');
const logger = require('../utils/logger');

const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET) {
  logger.error('JWT_SECRET env variable is required');
  process.exit(1);
}

function authenticate(req, res, next) {
  // ── Path 1: identity forwarded by the API Gateway ───────────────────────────
  // The gateway already validated the JWT in its own validateToken middleware.
  // We just read the identity it attached as headers.
  if (req.headers['x-user-id']) {
    req.user = {
      id:    req.headers['x-user-id'],
      role:  req.headers['x-user-role']  || 'customer',
      email: req.headers['x-user-email'] || '',
    };
    return next();
  }

  // ── Path 2: direct Bearer token (no gateway in front) ────────────────────────
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or malformed Authorization header' });
  }

  const token = authHeader.split(' ')[1];

  try {
    // Explicit algorithm allow-list — blocks the "alg: none" forgery attack
    // where a token with no signature could otherwise be accepted
    const decoded = jwt.verify(token, JWT_SECRET, {
      algorithms: ['HS256'],
    });

    req.user = {
      id:    decoded.id,
      role:  decoded.role || 'customer',
      email: decoded.email || '',
    };

    return next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'Token expired' });
    }
    logger.warn({ err: err.message }, 'JWT verification failed');
    return res.status(401).json({ error: 'Invalid token' });
  }
}

module.exports = authenticate;