'use strict';

const { Router } = require('express');
const authenticate = require('../middleware/authenticate');
const validate     = require('../middleware/validate');
const {
  createOrder,
  listOrders,
  getOrder,
  cancelOrder,
} = require('../controllers/order.controller');

const router = Router();

// All order routes require a verified JWT
router.use(authenticate);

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