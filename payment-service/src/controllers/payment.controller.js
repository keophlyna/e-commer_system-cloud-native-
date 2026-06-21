'use strict';

const crypto    = require('crypto');
const mongoose  = require('mongoose');
const Payment   = require('../models/Payment');
const { fetchOrder, updateOrderPaymentStatus } = require('../services/order.client');
const { AppError } = require('../middleware/errorHandler');
const logger    = require('../utils/logger');

const DEFAULT_LIMIT = parseInt(process.env.DEFAULT_PAGE_SIZE, 10) || 20;
const MAX_LIMIT     = parseInt(process.env.MAX_PAGE_SIZE,     10) || 100;

// ── Mock processor ─────────────────────────────────────────────────────────────
// Simulates a payment processor without moving real money. Generates a
// fake provider reference and decides success/failure. Kept as a single
// isolated function so swapping in a real Stripe/PayPal SDK call later
// only touches this one place — nothing else in the controller needs to
// change shape.
function mockProcessorCharge({ amount, currency, simulateFailure }) {
  const providerReference = `mock_${crypto.randomBytes(12).toString('hex')}`;

  if (simulateFailure) {
    return {
      success: false,
      providerReference,
      failureReason: 'Simulated decline for testing',
    };
  }

  // No real card data ever touches this service — there's nothing to
  // validate or store beyond the mock outcome itself.
  return { success: true, providerReference, failureReason: null };
}

// ── POST /payments/initiate ────────────────────────────────────────────────────
// Starts a payment attempt for an order. Fetches the authoritative amount
// from orders-service — the client never gets to say how much to charge.
//
// Order of operations:
//   1. Fetch order from orders-service (amount, currency, ownership)
//   2. Verify the requesting customer actually owns this order
//   3. Verify the order isn't already paid
//   4. Save a "pending" payment document (idempotencyKey prevents duplicates)
async function initiatePayment(req, res, next) {
  try {
    const { idempotencyKey, orderId, paymentMethod } = req.body;
    const customerId = req.user.id;

    // Step 1 — fetch authoritative order data. Never trust an amount from
    // the client — always source it from orders-service.
    const order = await fetchOrder(orderId);

    // Step 2 — ownership check. A customer can only pay for their own order.
    // Comparing as strings since orders-service returns customerId as
    // whatever format it stored (ObjectId-as-string from the JWT).
    if (String(order.customerId) !== String(customerId)) {
      // 404 instead of 403 — avoids confirming the order exists to
      // someone who doesn't own it, same pattern used in orders-service
      throw new AppError('Order not found', 404);
    }

    // Step 3 — don't allow paying for an order that's already paid
    if (order.paymentStatus === 'paid') {
      throw new AppError('This order has already been paid', 409);
    }

    if (order.status === 'cancelled') {
      throw new AppError('Cannot pay for a cancelled order', 409);
    }

    // Step 4 — create the payment document.
    // Duplicate idempotencyKey hits the unique index → 409 via error handler,
    // preventing a double-charge if the client retries the same request.
    const payment = await Payment.create({
      idempotencyKey,
      orderId:  order.orderId,
      customerId,
      amount:   order.totalAmount,   // snapshot — sourced from orders-service, not the client
      currency: order.currency,
      paymentMethod,
      status:   'pending',
    });

    logger.info(
      { paymentId: payment._id, orderId: order.orderId, customerId },
      'Payment initiated'
    );

    return res.status(201).json({
      paymentId: payment._id,
      orderId:   payment.orderId,
      amount:    payment.amount,
      currency:  payment.currency,
      status:    payment.status,
    });
  } catch (err) {
    return next(err);
  }
}

// ── POST /payments/confirm/:paymentId ─────────────────────────────────────────
// Processes the payment through the mock processor and reports the outcome
// back to orders-service. This is the only place that ever moves a payment
// from "pending" to a final state.
//
// Order of operations:
//   1. Find the payment, verify ownership
//   2. Verify it's still in a confirmable state
//   3. Run the mock charge
//   4. Save the result
//   5. Tell orders-service the outcome (paid → confirms order, failed → order stays pending)
async function confirmPayment(req, res, next) {
  try {
    const { paymentId } = req.params;
    const { simulateFailure } = req.body;
    const customerId = req.user.id;

    if (!mongoose.isValidObjectId(paymentId)) {
      throw new AppError('Invalid payment ID', 400);
    }

    const payment = await Payment.findOne({
      _id: paymentId,
      customerId, // ownership check
    });

    if (!payment) throw new AppError('Payment not found', 404);

    if (payment.status !== 'pending') {
      throw new AppError(
        `Payment is already in "${payment.status}" status and cannot be confirmed again`,
        409
      );
    }

    // Step 3 — run the mock charge
    const result = mockProcessorCharge({
      amount:   payment.amount,
      currency: payment.currency,
      simulateFailure,
    });

    // Step 4 — save the outcome on the payment document
    payment.providerReference = result.providerReference;
    payment.status            = result.success ? 'succeeded' : 'failed';
    payment.failureReason     = result.failureReason;
    await payment.save();

    // Step 5 — tell orders-service the outcome.
    // If this call fails, the payment document still correctly reflects
    // what happened on our side — we log loudly so it can be reconciled,
    // but we don't fail the whole request, since the charge itself (mock
    // or real) already happened and shouldn't be silently lost from the
    // customer's perspective.
    try {
      await updateOrderPaymentStatus(
        payment.orderId,
        result.success ? 'paid' : 'failed',
        payment.providerReference
      );
    } catch (syncErr) {
      logger.error(
        { paymentId: payment._id, orderId: payment.orderId, err: syncErr.message },
        'Payment succeeded/failed locally but orders-service sync failed — needs reconciliation'
      );
    }

    logger.info(
      { paymentId: payment._id, orderId: payment.orderId, status: payment.status },
      'Payment confirmed'
    );

    return res.status(200).json({
      paymentId: payment._id,
      orderId:   payment.orderId,
      status:    payment.status,
      failureReason: payment.failureReason,
    });
  } catch (err) {
    return next(err);
  }
}

// ── GET /payments/:orderId ─────────────────────────────────────────────────────
// Returns the payment record(s) for a specific order, owned by the
// authenticated customer. An order can have more than one payment document
// if earlier attempts failed, so this returns the most recent one by default.
async function getPaymentByOrder(req, res, next) {
  try {
    const { orderId } = req.params;
    const customerId  = req.user.id;

    if (!mongoose.isValidObjectId(orderId)) {
      throw new AppError('Invalid order ID', 400);
    }

    const payment = await Payment.findOne({
      orderId,
      customerId, // ownership check — same 404-for-both pattern as orders-service
    })
      .sort({ createdAt: -1 }) // most recent attempt first
      .lean();

    if (!payment) throw new AppError('Payment not found for this order', 404);

    return res.status(200).json(payment);
  } catch (err) {
    return next(err);
  }
}

// ── GET /payments/history ──────────────────────────────────────────────────────
// Returns the authenticated customer's full payment history, paginated.
// customerId always comes from the verified JWT — never a URL param,
// matching the same security choice made in orders-service's /orders/history.
async function getPaymentHistory(req, res, next) {
  try {
    const customerId = req.user.id;
    const page  = parseInt(req.query.page,  10) || 1;
    const limit = Math.min(parseInt(req.query.limit, 10) || DEFAULT_LIMIT, MAX_LIMIT);
    const skip  = (page - 1) * limit;

    const filter = { customerId };
    if (req.query.status) filter.status = req.query.status;

    const [payments, total] = await Promise.all([
      Payment.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      Payment.countDocuments(filter),
    ]);

    return res.status(200).json({
      data: payments,
      pagination: { total, page, limit, pages: Math.ceil(total / limit) },
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  initiatePayment,
  confirmPayment,
  getPaymentByOrder,
  getPaymentHistory,
};
