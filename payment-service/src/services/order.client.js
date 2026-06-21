'use strict';

/**
 * order.client.js — payment-service → orders-service HTTP client
 *
 * Mirrors the pattern used in orders-service's product.client.js:
 * every request is signed with HMAC-SHA256 using the shared
 * INTERNAL_SERVICE_SECRET, and orders-service verifies it via its
 * protectInternal middleware before processing.
 */

const axios  = require('axios');
const crypto = require('crypto');
const logger = require('../utils/logger');
const { AppError } = require('../middleware/errorHandler');

const BASE_URL        = process.env.ORDERS_SERVICE_URL;
const INTERNAL_SECRET = process.env.INTERNAL_SERVICE_SECRET;

if (!BASE_URL || !INTERNAL_SECRET) {
  logger.error('ORDERS_SERVICE_URL and INTERNAL_SERVICE_SECRET are required');
  process.exit(1);
}

const client = axios.create({
  baseURL:          BASE_URL,
  timeout:          8_000,
  maxContentLength: 100_000,
  validateStatus:   () => true,
});

function buildInternalHeaders(payload) {
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const hmac = crypto.createHmac('sha256', INTERNAL_SECRET).update(body).digest('hex');
  return {
    'Content-Type':      'application/json',
    'X-Internal-Secret': hmac,
    'X-Source-Service':  'payment-service',
  };
}

/**
 * Fetches order details (amount, currency, owner, status) before charging.
 * GET requests have no body — we sign an empty string consistently so
 * orders-service's protectInternal can recompute the same HMAC.
 *
 * @param   {string} orderId
 * @returns {{ orderId, customerId, totalAmount, currency, status, paymentStatus }}
 */
async function fetchOrder(orderId) {
  try {
    const response = await client.get(`/orders/internal/${orderId}`, {
      headers: buildInternalHeaders({}), // GET body is empty — sign {}
    });

    if (response.status === 200) {
      return response.data.order;
    }

    if (response.status === 404) {
      throw new AppError('Order not found', 404);
    }

    logger.error(
      { status: response.status, data: response.data },
      'orders-service /internal returned non-200'
    );
    throw new AppError('Could not retrieve order information', 502);
  } catch (err) {
    if (err.isOperational) throw err;
    logger.error({ err }, 'Network error contacting orders-service');
    throw new AppError('Order service unavailable', 503);
  }
}

/**
 * Updates the order's paymentStatus after a payment attempt completes.
 * On success, orders-service also flips order.status to "confirmed".
 *
 * @param {string} orderId
 * @param {'paid'|'failed'|'refunded'} paymentStatus
 * @param {string} [paymentIntentId]
 */
async function updateOrderPaymentStatus(orderId, paymentStatus, paymentIntentId) {
  const payload = { paymentStatus, paymentIntentId };
  try {
    const response = await client.patch(
      `/orders/internal/${orderId}/payment-status`,
      payload,
      { headers: buildInternalHeaders(payload) }
    );

    if (response.status === 200) return response.data.order;

    logger.error(
      { status: response.status, data: response.data },
      'orders-service payment-status update returned non-200'
    );
    throw new AppError('Could not update order status', 502);
  } catch (err) {
    if (err.isOperational) throw err;
    logger.error({ err }, 'Network error updating order payment status');
    throw new AppError('Order service unavailable', 503);
  }
}

module.exports = { fetchOrder, updateOrderPaymentStatus };
