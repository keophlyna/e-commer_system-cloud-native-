'use strict';

/**
 * protectInternal.js
 *
 * Guards internal-only routes that other microservices call directly —
 * never exposed through the API Gateway's public route table.
 *
 * The calling service signs its request body with HMAC-SHA256 using the
 * shared INTERNAL_SERVICE_SECRET. We recompute the signature here and
 * compare it with timingSafeEqual to prevent timing attacks.
 *
 * This is the mirror image of what product.client.js does when calling
 * products-service — same pattern, just receiving instead of sending.
 */

const crypto = require('crypto');
const logger = require('../utils/logger');

const INTERNAL_SECRET = process.env.INTERNAL_SERVICE_SECRET;

if (!INTERNAL_SECRET) {
  logger.error('INTERNAL_SERVICE_SECRET env variable is required');
  process.exit(1);
}

function protectInternal(req, res, next) {
  try {
    const receivedHmac = req.headers['x-internal-secret'];

    if (!receivedHmac) {
      return res.status(401).json({
        success: false,
        message: 'Missing internal service signature.',
      });
    }

    // Recompute the HMAC over the exact JSON body the caller sent.
    // express.json() sets req.body to {} for bodyless requests (GET),
    // but we normalize explicitly here rather than relying on that
    // implicit behavior — the calling client must sign the same
    // normalized value (see buildInternalHeaders in each *.client.js).
    const body         = JSON.stringify(req.body || {});
    const expectedHmac = crypto
      .createHmac('sha256', INTERNAL_SECRET)
      .update(body)
      .digest('hex');

    const received = Buffer.from(receivedHmac, 'hex');
    const expected = Buffer.from(expectedHmac, 'hex');

    // timingSafeEqual requires equal-length buffers — check length first
    // to avoid it throwing, and to avoid leaking length info via a crash
    if (
      received.length !== expected.length ||
      !crypto.timingSafeEqual(received, expected)
    ) {
      logger.warn({ path: req.path }, 'Rejected request with invalid internal signature');
      return res.status(401).json({
        success: false,
        message: 'Invalid internal service signature.',
      });
    }

    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = protectInternal;