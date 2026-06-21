'use strict';

const { Router } = require('express');
const authenticate = require('../middleware/authenticate');
const validate      = require('../middleware/validate');
const authorize = require("../middleware/authorize");
const {
  initiatePayment,
  confirmPayment,
  getPaymentByOrder,
  getPaymentHistory,
} = require('../controllers/payment.controller');

const router = Router();

// All payment routes require a verified JWT — no internal-only routes here
// yet, since nothing currently needs to call INTO payment-service from
// another service.
router.use(authenticate);
router.use(authorize('customer'));

/**
 * POST /payments/initiate
 * Body: { idempotencyKey, orderId, paymentMethod? }
 */
router.post(
  '/initiate',
  validate('initiatePayment', 'body'),
  initiatePayment
);

/**
 * POST /payments/confirm/:paymentId
 * Body: { simulateFailure? } — testing-only flag for the mock processor
 */
router.post(
  '/confirm/:paymentId',
  validate('confirmPayment', 'body'),
  confirmPayment
);

/**
 * GET /payments/history
 * Query: { page?, limit?, status? }
 * Registered BEFORE /:orderId below so "history" is never swallowed as
 * an orderId path param.
 */
router.get(
  '/history',
  validate('paymentHistory', 'query'),
  getPaymentHistory
);

/**
 * GET /payments/:orderId
 * Returns the most recent payment for a specific order.
 */
router.get('/:orderId', getPaymentByOrder);

module.exports = router;
