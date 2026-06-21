'use strict';

const logger = require('../utils/logger');

/**
 * Authorization middleware to restrict paths to specific roles.
 * Must be executed AFTER the authenticate middleware.
 * @param {...String} allowedRoles - e.g., 'customer', 'vendor'
 */
function authorize(...allowedRoles) {
  return (req, res, next) => {
    // 1. Safety check to ensure authenticate middleware ran first
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    // 2. If the user's role isn't explicitly allowed, slam the door
    if (!allowedRoles.includes(req.user.role)) {
      logger.warn(
        { 
          userId: req.user.id, 
          role:   req.user.role, 
          path:   req.originalUrl,
          method: req.method 
        },
        'Access denied: Unauthorized role attempt on payment service'
      );

      return res.status(403).json({ 
        error: `Forbidden: This payment action is restricted to [${allowedRoles.join(', ')}]` 
      });
    }

    // 3. Authorized! Move to the controller
    next();
  };
}

module.exports = authorize;