'use strict';

const logger = require('../utils/logger');

/**
 * Access control middleware to restrict paths to specific roles.
 * Must be executed AFTER the authenticate middleware.
 * @param {...String} allowedRoles - e.g., 'customer', 'vendor'
 */
function restrictTo(...allowedRoles) {
  return (req, res, next) => {
    // 1. Ensure authenticate middleware successfully built the req.user object
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    // 2. If the user's role isn't authorized, log it and drop the gate
    if (!allowedRoles.includes(req.user.role)) {
      // CRITICAL: Log the infraction for SIEM tracking / security auditing
      logger.warn(
        { 
          userId: req.user.id, 
          role: req.user.role, 
          path: req.originalUrl,
          method: req.method 
        },
        'Access denied: Unauthorized role attempt on orders service'
      );

      return res.status(403).json({ 
        error: `Forbidden: This action is restricted to roles: [${allowedRoles.join(', ')}]` 
      });
    }

    // 3. User authorized, move forward
    next();
  };
}

module.exports = restrictTo;