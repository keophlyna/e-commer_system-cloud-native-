'use strict';

/**
 * authenticate.js
 *
 * Same dual-path pattern used in orders-service:
 * 1. Trust x-user-id/x-user-role/x-user-email forwarded by the API Gateway
 *    (the gateway already verified the JWT).
 * 2. Fall back to verifying a raw Bearer token directly, for local testing
 *    without the gateway in front.
 */

const jwt    = require('jsonwebtoken');
const logger = require('../utils/logger');

const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET) {
  logger.error('JWT_SECRET env variable is required');
  process.exit(1);
}

function authenticate(req, res, next) {
  if (req.headers['x-user-id']) {
    req.user = {
      id:    req.headers['x-user-id'],
      role:  req.headers['x-user-role']  || 'customer',
      email: req.headers['x-user-email'] || '',
    };
    return next();
  }

  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or malformed Authorization header' });
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });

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
