'use strict';

const mongoose = require('mongoose');

// ── Order item sub-schema ─────────────────────────────────────────────────────
// Represents a single product line inside an order.
//
// We deliberately snapshot the product name and price at the time of ordering.
// This means if the seller later changes the price or deletes the product,
// the historical order still shows exactly what the customer paid and what
// they ordered. Never recalculate from live product data after an order is placed.
const OrderItemSchema = new mongoose.Schema(
  {
    // Reference to the product in the products database.
    // We store the ID so we can look it up later if needed.
    productId: { type: mongoose.Schema.Types.ObjectId, required: true },

    // Snapshot of the product name at order time — preserved even if the
    // seller renames or deletes the product later
    name:      { type: String, required: true },

    quantity:  { type: Number, required: true, min: 1 },

    // Price per single unit at the time the order was placed.
    // Sourced from the products database — never from the client request.
    unitPrice: { type: Number, required: true, min: 0 },

    // quantity × unitPrice, computed server-side.
    // Stored here so we don't have to recalculate it on every read.
    lineTotal: { type: Number, required: true, min: 0 },
  },
  { _id: false } // no separate _id needed for sub-documents
);

// ── Main order schema ─────────────────────────────────────────────────────────
const OrderSchema = new mongoose.Schema(
  {
    // A unique key the client generates before sending the request.
    // If the network drops and the client retries, sending the same
    // idempotencyKey means the server returns a 409 instead of creating
    // a duplicate order. The unique index below enforces this.
    idempotencyKey: {
      type:      String,
      required:  true,
      unique:    true,
      trim:      true,
      maxlength: 64,
    },

    // The ID of the customer who placed this order.
    // Comes from the JWT token — never accepted from the request body.
    // Every query filters by this field to ensure customers can only
    // see and modify their own orders.
    customerId: {
      type:     mongoose.Schema.Types.ObjectId,
      required: true,
      index:    true,
    },

    // The list of products ordered — between 1 and 50 items
    items: {
      type: [OrderItemSchema],
      validate: {
        validator: (arr) => arr.length >= 1 && arr.length <= 50,
        message: 'Order must have between 1 and 50 items',
      },
    },

    // Server-computed totals — these are NEVER accepted from the client.
    // subtotal = sum of all lineTotals
    // totalAmount = subtotal + tax + shipping (tax/shipping are 0 for now,
    // extend these when you build a tax-service or shipping-service)
    subtotal:    { type: Number, required: true, min: 0 },
    totalAmount: { type: Number, required: true, min: 0 },

    // ISO 4217 currency code e.g. USD, EUR, KHR
    currency: {
      type:      String,
      default:   'USD',
      uppercase: true,
      maxlength: 3,
    },

    // Tracks where the order is in its lifecycle.
    // pending   — created, waiting for payment
    // confirmed — payment received
    // cancelled — cancelled by the customer before shipping
    status: {
      type:    String,
      enum:    ['pending', 'confirmed', 'cancelled'],
      default: 'pending',
    },

    // Tracks the payment state separately from the order status.
    // This way we can have an order that is "confirmed" but payment is
    // still processing, or "cancelled" with a refund in progress.
    paymentStatus: {
      type:    String,
      enum:    ['unpaid', 'paid', 'refunded'],
      default: 'unpaid',
    },

    // Set when the customer cancels — gives us an audit trail of when
    // it happened and why
    cancelledAt:  { type: Date, default: null },
    cancelReason: { type: String, maxlength: 500, default: null },
  },
  {
    // Automatically adds createdAt and updatedAt fields
    timestamps: true,
  }
);

// ── Indexes ───────────────────────────────────────────────────────────────────
// Speeds up the most common query: "show me this customer's orders, newest first"
OrderSchema.index({ customerId: 1, createdAt: -1 });

module.exports = mongoose.model('Order', OrderSchema);