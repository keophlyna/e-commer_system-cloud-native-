'use strict';

/**
 * payment.client.js
 *
 * Thin HTTP client for inter-service calls to payment-service.
 * All requests are HMAC-SHA256 signed. payment-service must reject
 * any request missing a valid X-Internal-Secret header.
 *
 * Errors are always normalised into AppError so the controller never
 * sees raw Axios or network exceptions.
 */

const axios  = require('axios');
const crypto = require('crypto');
const logger = require('../utils/logger');
const { AppError } = require('../middleware/errorHandler');

const BASE_URL        = process.env.PAYMENT_SERVICE_URL;
const INTERNAL_SECRET = process.env.INTERNAL_SERVICE_SECRET;

if (!BASE_URL || !INTERNAL_SECRET) {
  logger.error('PAYMENT_SERVICE_URL and INTERNAL_SERVICE_SECRET are required');
  process.exit(1);
}

const client = axios.create({
  baseURL:          BASE_URL,
  timeout:          10_000,    // 10 s hard limit — never hang a customer request
  maxContentLength: 100_000,
  validateStatus:   () => true,
});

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
 * Initiates a payment charge.
 * @param   {{ orderId, customerId, amount, currency }} payload
 * @returns {{ paymentIntentId: string, status: string }}
 */
async function initiatePayment(payload) {
  try {
    const response = await client.post('/pay', payload, {
      headers: buildInternalHeaders(payload),
    });

    if (response.status === 200 || response.status === 201) {
      return response.data;
    }

    logger.error(
      { status: response.status, data: response.data },
      'payment-service /pay returned non-2xx'
    );
    // 402 Payment Required is a meaningful status worth forwarding
    throw new AppError(
      response.data?.error || 'Payment failed',
      response.status === 402 ? 402 : 502
    );
  } catch (err) {
    if (err.isOperational) throw err;
    logger.error({ err }, 'Network error contacting payment-service /pay');
    throw new AppError('Payment service unavailable', 503);
  }
}

/**
 * Requests a refund for a captured payment.
 * @param   {{ orderId, paymentIntentId, amount, reason }} payload
 * @returns {{ refundId: string, status: string }}
 */
async function initiateRefund(payload) {
  try {
    const response = await client.post('/refund', payload, {
      headers: buildInternalHeaders(payload),
    });

    if (response.status === 200 || response.status === 201) {
      return response.data;
    }

    logger.error(
      { status: response.status, data: response.data },
      'payment-service /refund returned non-2xx'
    );
    throw new AppError(response.data?.error || 'Refund failed', 502);
  } catch (err) {
    if (err.isOperational) throw err;
    logger.error({ err }, 'Network error contacting payment-service /refund');
    throw new AppError('Payment service unavailable', 503);
  }
}

module.exports = { initiatePayment, initiateRefund };