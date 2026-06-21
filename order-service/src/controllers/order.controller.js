'use strict';

const mongoose = require('mongoose');
const Order    = require('../models/order.schema');
const {
  fetchProductsByIds,
  decrementStock,
  incrementStock,
} = require('../services/product.client');
const { AppError } = require('../middleware/errorHandler');
const logger       = require('../utils/logger');

const DEFAULT_LIMIT = parseInt(process.env.DEFAULT_PAGE_SIZE, 10) || 20;
const MAX_LIMIT     = parseInt(process.env.MAX_PAGE_SIZE,     10) || 100;

// ── buildLineItems ────────────────────────────────────────────────────────────
// Calls products-service to get authoritative product data.
// Validates that every product exists, is active, and has enough stock.
// Builds enriched line items with prices sourced from the database —
// never from the client request.
async function buildLineItems(rawItems) {
  const ids        = rawItems.map((i) => i.productId);
  const productMap = await fetchProductsByIds(ids);

  const lineItems   = [];
  const stockErrors = [];

  for (const item of rawItems) {
    const product = productMap.get(String(item.productId));

    // Not found or isActive: false — same error for both to avoid leaking
    // which product IDs exist in the system
    if (!product) {
      stockErrors.push(`Product ${item.productId} not found or unavailable`);
      continue;
    }

    if (product.stock < item.quantity) {
      stockErrors.push(
        `"${product.name}": requested ${item.quantity}, available ${product.stock}`
      );
      continue;
    }

    // Price and name come from products-service — client can never influence these
    lineItems.push({
      productId: product._id,
      name:      product.name,   // snapshot at order time
      quantity:  item.quantity,
      unitPrice: product.price,  // authoritative price
      lineTotal: +(product.price * item.quantity).toFixed(2),
    });
  }

  // Collect all stock errors and return them together so the customer
  // sees every problem at once rather than one at a time
  if (stockErrors.length > 0) {
    throw new AppError(`Stock issues: ${stockErrors.join('; ')}`, 422);
  }

  return lineItems;
}

// ── POST /orders ──────────────────────────────────────────────────────────────
// Creates a new order for the authenticated customer.
//
// Order of operations is important here:
//   1. Validate products and stock via products-service
//   2. Save the order to the database
//   3. Decrement stock in products-service
//   4. If decrement fails — delete the order and return an error
//      (keeps orders collection and stock levels in sync)
async function createOrder(req, res, next) {
  try {
    const { idempotencyKey, items: rawItems, currency } = req.body;

    // Customer identity always comes from the verified JWT — never from the body
    const customerId = req.user.id;

    // Step 1 — validate products and build line items with real prices
    const lineItems   = await buildLineItems(rawItems);
    const subtotal    = +lineItems.reduce((s, i) => s + i.lineTotal, 0).toFixed(2);
    const totalAmount = subtotal; // extend: add tax/shipping here later

    // Step 2 — save the order
    // Duplicate idempotencyKey hits the unique index → 409 via error handler
    const order = await Order.create({
      idempotencyKey,
      customerId,
      items: lineItems,
      subtotal,
      totalAmount,
      currency,
    });

    // Step 3 — decrement stock in products-service
    // We do this after saving so we have an orderId to reference in logs.
    // If this fails we roll back by deleting the order so nothing is left
    // in an inconsistent state.
    try {
      await decrementStock(
        lineItems.map((i) => ({ productId: String(i.productId), quantity: i.quantity }))
      );
    } catch (decrementErr) {
      // Stock decrement failed — delete the order we just created
      // so the customer doesn't have a confirmed order with no stock deducted
      logger.error(
        { orderId: order._id, err: decrementErr.message },
        'Stock decrement failed — rolling back order'
      );
      await Order.findByIdAndDelete(order._id);
      throw new AppError('Order could not be completed — please try again', 502);
    }

    logger.info({ orderId: order._id, customerId }, 'Order created');

    return res.status(201).json({
      orderId:       order._id,
      status:        order.status,
      totalAmount:   order.totalAmount,
      currency:      order.currency,
      paymentStatus: order.paymentStatus,
      items:         order.items,
    });
  } catch (err) {
    return next(err);
  }
}

// ── GET /orders ───────────────────────────────────────────────────────────────
// Returns a paginated list of the authenticated customer's own orders.
async function listOrders(req, res, next) {
  try {
    const customerId = req.user.id;
    const page  = parseInt(req.query.page,  10) || 1;
    const limit = Math.min(parseInt(req.query.limit, 10) || DEFAULT_LIMIT, MAX_LIMIT);
    const skip  = (page - 1) * limit;

    // Always filter by the customer's own ID — customerId never comes from
    // query params, that would let customers read each other's orders
    const filter = { customerId: new mongoose.Types.ObjectId(customerId) };
    if (req.query.status) filter.status = req.query.status;

    const [orders, total] = await Promise.all([
      Order.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      Order.countDocuments(filter),
    ]);

    return res.json({
      data: orders,
      pagination: { total, page, limit, pages: Math.ceil(total / limit) },
    });
  } catch (err) {
    return next(err);
  }
}

// ── GET /orders/:orderId ──────────────────────────────────────────────────────
// Returns a single order. Both "not found" and "wrong owner" return 404
// to avoid leaking whether an order exists to someone who doesn't own it.
async function getOrder(req, res, next) {
  try {
    const { orderId } = req.params;
    const customerId  = req.user.id;

    if (!mongoose.isValidObjectId(orderId)) {
      throw new AppError('Invalid order ID', 400);
    }

    const order = await Order.findOne({
      _id:        orderId,
      customerId: new mongoose.Types.ObjectId(customerId),
    }).lean();

    if (!order) throw new AppError('Order not found', 404);

    return res.json(order);
  } catch (err) {
    return next(err);
  }
}

// ── PATCH /orders/:orderId/cancel ─────────────────────────────────────────────
// Cancels a pending order and restores stock in products-service.
//
// Order of operations:
//   1. Find order and verify ownership
//   2. Check it is in a cancellable state
//   3. Restore stock in products-service first
//   4. Only then mark the order as cancelled
//      (if stock restore fails, order stays pending — customer can retry)
async function cancelOrder(req, res, next) {
  try {
    const { orderId } = req.params;
    const customerId  = req.user.id;
    const { reason }  = req.body;

    if (!mongoose.isValidObjectId(orderId)) {
      throw new AppError('Invalid order ID', 400);
    }

    const order = await Order.findOne({
      _id:        orderId,
      customerId: new mongoose.Types.ObjectId(customerId),
    });

    if (!order) throw new AppError('Order not found', 404);

    if (order.status === 'cancelled') {
      throw new AppError('Order is already cancelled', 409);
    }

    if (order.status !== 'pending') {
      throw new AppError(
        `Orders in "${order.status}" status cannot be cancelled`,
        409
      );
    }

    // Step 1 — restore stock in products-service before marking cancelled.
    // If this fails we do NOT cancel the order — better to have the order
    // stay pending than to cancel it and lose the stock deduction permanently.
    try {
      await incrementStock(
        order.items.map((i) => ({ productId: String(i.productId), quantity: i.quantity }))
      );
    } catch (incrementErr) {
      logger.error(
        { orderId: order._id, err: incrementErr.message },
        'Stock increment failed during cancellation'
      );
      throw new AppError(
        'Cancellation failed — could not restore stock. Please try again.',
        502
      );
    }

    // Step 2 — stock restored successfully, now mark the order as cancelled
    order.status       = 'cancelled';
    order.cancelledAt  = new Date();
    order.cancelReason = reason;
    await order.save();

    logger.info({ orderId: order._id, customerId, reason }, 'Order cancelled');

    return res.json({
      orderId:     order._id,
      status:      order.status,
      cancelledAt: order.cancelledAt,
    });
  } catch (err) {
    return next(err);
  }
}

// ── GET /orders/internal/:orderId ─────────────────────────────────────────────
// Called by payment-service to fetch order details before charging.
// Protected by protectInternal (HMAC signature), NOT by customer authenticate —
// this route is never exposed through the API Gateway's public route table.
//
// Returns only what payment-service needs: the amount to charge, currency,
// who owns the order, and whether it's still payable. We deliberately don't
// return the full order document (line items, addresses, etc.) — payment-service
// has no business need to see what was purchased, only what it costs.
async function getOrderInternal(req, res, next) {
  try {
    const { orderId } = req.params;

    if (!mongoose.isValidObjectId(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID' });
    }

    const order = await Order.findById(orderId).lean();

    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    return res.status(200).json({
      success: true,
      order: {
        orderId:       order._id,
        customerId:    order.customerId,
        totalAmount:   order.totalAmount,
        currency:      order.currency,
        status:        order.status,
        paymentStatus: order.paymentStatus,
      },
    });
  } catch (err) {
    return next(err);
  }
}

// ── PATCH /orders/internal/:orderId/payment-status ───────────────────────────
// Called by payment-service after a payment attempt completes (success or
// failure). Updates paymentStatus and, on success, moves the order from
// "pending" to "confirmed". This is the ONLY path that should ever change
// paymentStatus — orders-service itself never marks an order as paid.
//
// We intentionally do NOT let this endpoint set arbitrary order status values
// (no "shipped", no "delivered") — only the payment-related transition.
// Shipping/fulfillment status changes belong to a future fulfillment flow,
// not to payment-service.
async function updateOrderPaymentStatusInternal(req, res, next) {
  try {
    const { orderId } = req.params;
    const { paymentStatus, paymentIntentId } = req.body;

    if (!mongoose.isValidObjectId(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID' });
    }

    const ALLOWED_STATUSES = new Set(['paid', 'failed', 'refunded']);
    if (!ALLOWED_STATUSES.has(paymentStatus)) {
      return res.status(400).json({
        success: false,
        message: `paymentStatus must be one of: ${[...ALLOWED_STATUSES].join(', ')}`,
      });
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    order.paymentStatus = paymentStatus;

    // Only a successful payment moves the order out of "pending".
    // A failed payment leaves the order in "pending" so the customer can retry
    // without having to re-create the whole order.
    if (paymentStatus === 'paid' && order.status === 'pending') {
      order.status = 'confirmed';
    }

    if (paymentStatus === 'refunded') {
      order.status = 'cancelled';
    }

    await order.save();

    logger.info(
      { orderId: order._id, paymentStatus, newOrderStatus: order.status },
      'Order payment status updated by payment-service'
    );

    return res.status(200).json({
      success: true,
      order: { orderId: order._id, status: order.status, paymentStatus: order.paymentStatus },
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  createOrder,
  listOrders,
  getOrder,
  cancelOrder,
  getOrderInternal,
  updateOrderPaymentStatusInternal,
};