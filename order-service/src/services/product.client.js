'use strict';

/**
 * product.client.js — orders-service → products-service HTTP client
 *
 * All three functions sign their requests with an HMAC-SHA256 header.
 * products-service verifies this header via the protectInternal middleware
 * before processing any of these calls.
 */

const axios  = require('axios');
const crypto = require('crypto');
const logger = require('../utils/logger');
const { AppError } = require('../middleware/errorHandler');

const BASE_URL        = process.env.PRODUCTS_SERVICE_URL;
const INTERNAL_SECRET = process.env.INTERNAL_SERVICE_SECRET;

// Fail fast on startup if required environment variables are missing
if (!BASE_URL || !INTERNAL_SECRET) {
  logger.error('PRODUCTS_SERVICE_URL and INTERNAL_SERVICE_SECRET are required');
  process.exit(1);
}

// Dedicated Axios instance configured for internal microservice communication
const client = axios.create({
  baseURL:          BASE_URL,
  timeout:          8_000,       // prevents hanging the order request if products-service is slow
  maxContentLength: 500_000,
  validateStatus:   () => true,  // handle all status codes manually below
});

/**
 * Signs the request body with HMAC-SHA256 so products-service can verify
 * this call is genuinely coming from orders-service.
 */
function buildInternalHeaders(payload) {
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const hmac = crypto.createHmac('sha256', INTERNAL_SECRET).update(body).digest('hex');

  return {
    'Content-Type':      'application/json',
    'X-Internal-Secret': hmac,
    'X-Source-Service':  'orders-service',
  };
}

/**
 * Fetches product data for a batch of IDs.
 * Path must match products-service exactly: POST /products/internal/batch
 */
async function fetchProductsByIds(productIds) {
  const payload = { ids: productIds };
  try {
    const response = await client.post('/products/internal/batch', payload, {
      headers: buildInternalHeaders(payload),
    });

    if (response.status === 200) {
      const products = response.data?.products ?? [];
      return new Map(products.map((p) => [String(p._id), p]));
    }

    logger.error(
      { status: response.status, data: response.data },
      'products-service batch fetch failed'
    );
    throw new AppError('Could not retrieve product information', 502);
  } catch (err) {
    if (err.isOperational) throw err;
    logger.error({ err }, 'Network error contacting products-service');
    throw new AppError('Product service unavailable', 503);
  }
}

/**
 * Decrements stock after an order is created.
 * Path and method must match products-service exactly:
 * PATCH /products/internal/decrement-stock
 */
async function decrementStock(items) {
  const payload = {
    items: items.map((i) => ({ productId: String(i.productId), quantity: i.quantity })),
  };
  try {
    const response = await client.patch('/products/internal/decrement-stock', payload, {
      headers: buildInternalHeaders(payload),
    });

    if (response.status === 200) return true;

    logger.error(
      { status: response.status, data: response.data },
      'Failed to decrement stock'
    );
    throw new AppError(
      response.data?.message || 'Inventory allocation failed due to stock issues',
      422
    );
  } catch (err) {
    if (err.isOperational) throw err;
    logger.error({ err }, 'Network error contacting products-service decrement-stock');
    throw new AppError('Inventory service unavailable', 503);
  }
}

/**
 * Restores stock when an order is cancelled.
 * Path and method must match products-service exactly:
 * PATCH /products/internal/increment-stock
 *
 * IMPORTANT: this function ALWAYS throws on failure — it never silently
 * swallows an error. cancelOrder() in order.controller.js depends on this
 * to know whether stock was actually restored before marking the order
 * as cancelled. If this function returned silently on failure, an order
 * could get cancelled while the stock was never given back.
 */
async function incrementStock(items) {
  const payload = {
    items: items.map((i) => ({ productId: String(i.productId), quantity: i.quantity })),
  };
  try {
    const response = await client.patch('/products/internal/increment-stock', payload, {
      headers: buildInternalHeaders(payload),
    });

    if (response.status === 200) return true;

    logger.error(
      { status: response.status, data: response.data },
      'Failed to restore stock'
    );
    throw new AppError(response.data?.message || 'Stock restore failed', 502);
  } catch (err) {
    if (err.isOperational) throw err;
    logger.error({ err }, 'Network error contacting products-service increment-stock');
    throw new AppError('Inventory service unavailable', 503);
  }
}

module.exports = { fetchProductsByIds, decrementStock, incrementStock };