'use strict';

const mongoose = require('mongoose');

// ── Payment schema ─────────────────────────────────────────────────────────────
// One document per payment attempt against an order. A single order can have
// multiple payment documents over time if earlier attempts failed and the
// customer retried — we never overwrite a failed attempt, we create a new one.
// This gives a complete, auditable history of every charge attempt.
const PaymentSchema = new mongoose.Schema(
  {
    // Client-supplied key, same idempotency pattern as orders-service.
    // Prevents a network retry from creating two charge attempts for the
    // same intent.
    idempotencyKey: {
      type:      String,
      required:  true,
      unique:    true,
      trim:      true,
      maxlength: 64,
    },

    // The order this payment is for. Not a Mongoose ref — orders-service
    // has its own database, so we just store the ID as a plain ObjectId
    // and resolve details via the internal HTTP call when needed.
    orderId: {
      type:     mongoose.Schema.Types.ObjectId,
      required: true,
      index:    true,
    },

    // Who is paying. Comes from the verified JWT/gateway header — never
    // accepted from the request body. Lets both the customer and, later,
    // a seller-facing view query payments by user.
    customerId: {
      type:     String,
      required: true,
      index:    true,
    },

    // Snapshot of the amount at the time payment was initiated. Sourced from
    // orders-service via the internal HMAC-signed call — never trusted from
    // the client. If the order total changes later, this payment document
    // keeps the historical amount that was actually charged.
    amount: {
      type:     Number,
      required: true,
      min:      0,
    },

    currency: {
      type:      String,
      required:  true,
      uppercase: true,
      trim:      true,
      maxlength: 3,
      default:   'USD',
    },

    // Lifecycle of this specific payment attempt.
    // pending    — created, not yet processed
    // processing — mock processor is "working" on it
    // succeeded  — payment completed, order should be marked confirmed
    // failed     — payment did not go through, order stays pending
    // refunded   — money returned to the customer
    status: {
      type:    String,
      enum:    ['pending', 'processing', 'succeeded', 'failed', 'refunded'],
      default: 'pending',
      index:   true,
    },

    // Mock processor reference. In a real Stripe/PayPal integration this
    // would be the processor's transaction ID — kept here so the shape of
    // this schema doesn't need to change when you swap in a real processor.
    providerReference: {
      type:    String,
      default: null,
    },

    // Which mock "payment method" was used — purely descriptive for now,
    // never store actual card numbers, CVVs, or full account details here
    // or anywhere in this service.
    paymentMethod: {
      type:    String,
      enum:    ['card', 'wallet', 'bank_transfer'],
      default: 'card',
    },

    // Set only on failure — a short machine-safe reason, never raw
    // processor error dumps that might contain sensitive details
    failureReason: {
      type:      String,
      maxlength: 300,
      default:   null,
    },

    // Audit trail of every status change this payment document went through
    statusHistory: [
      {
        status:    { type: String, required: true },
        changedAt: { type: Date, default: Date.now },
        _id: false,
      },
    ],

    refundedAt:    { type: Date,   default: null },
    refundReason:  { type: String, maxlength: 500, default: null },
  },
  { timestamps: true }
);

// ── Indexes ───────────────────────────────────────────────────────────────────
PaymentSchema.index({ customerId: 1, createdAt: -1 }); // payment history by user
PaymentSchema.index({ orderId: 1, status: 1 });          // lookup by order

// ── Pre-save: append to status history on every status change ─────────────────
// Synchronous middleware — no `next` callback. Recent Mongoose versions
// deprecated the old function(next) { ... next() } pattern; a plain
// synchronous function (or one returning a Promise for async work) is now
// the correct signature. Calling a non-existent `next` throws
// "TypeError: next is not a function" on every save, which is what broke
// Payment.create() in initiatePayment.
PaymentSchema.pre('save', function () {
  if (this.isModified('status')) {
    this.statusHistory.push({ status: this.status });
  }
});

module.exports = mongoose.model('Payment', PaymentSchema);