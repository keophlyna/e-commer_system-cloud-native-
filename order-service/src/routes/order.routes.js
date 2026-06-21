'use strict';

const { Router } = require('express');
const authenticate     = require('../middleware/authenticate');
const protectInternal  = require('../middleware/protectInternal');
const validate          = require('../middleware/validate');
const authorize        = require("../middleware/authorize");
const {
  createOrder,
  listOrders,
  getOrder,
  cancelOrder,
  getOrderInternal,
  updateOrderPaymentStatusInternal,
} = require('../controllers/order.controller');

const router = Router();

// ── Internal routes — called by payment-service only ──────────────────────────
// Registered BEFORE router.use(authenticate) below, so these never go through
// customer JWT checks. They're guarded by protectInternal (HMAC signature)
// instead, and are never exposed through the API Gateway's public route table.

/**
 * GET /orders/internal/:orderId
 * Called by payment-service to fetch the amount to charge.
 */
router.get('/internal/:orderId', protectInternal, getOrderInternal);

/**
 * PATCH /orders/internal/:orderId/payment-status
 * Called by payment-service after a payment attempt completes.
 * Body: { paymentStatus: 'paid' | 'failed' | 'refunded', paymentIntentId? }
 */
router.patch(
  '/internal/:orderId/payment-status',
  protectInternal,
  updateOrderPaymentStatusInternal
);

// ── Customer-facing routes — all require a verified JWT ────────────────────────
router.use(authenticate);
router.use(authorize('customer'));

/**
 * POST /orders/add
 * Body: { idempotencyKey, items: [{ productId, quantity }], currency? }
 */
router.post(
  '/add',
  validate('createOrder', 'body'),
  createOrder
);

/**
 * GET /orders/history
 * Returns the authenticated customer's full order history (all statuses).
 * Query: { page?, limit?, status? }
 * customerId always comes from the verified JWT — never from a URL param,
 * so customers can never view someone else's order history by guessing an ID.
 */
router.get(
  '/history',
  validate('listOrders', 'query'),
  listOrders
);

/**
 * GET /orders/:orderId
 * Returns a single order by ID, owned by the authenticated customer.
 * Kept as a plain REST param since it's a resource lookup, not an action.
 */
router.get('/:orderId', getOrder);

/**
 * PATCH /orders/cancel/:orderId
 * Body: { reason }
 */
router.patch(
  '/cancel/:orderId',
  validate('cancelOrder', 'body'),
  cancelOrder
);

module.exports = router;