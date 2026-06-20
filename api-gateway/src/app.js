const express = require("express");
const cors = require("cors");
const morgan = require("morgan");
const rateLimit = require("express-rate-limit");
const { validateToken } = require("./middleware/auth");
const { globalErrorHandler } = require("./middleware/errorHandler");
const { setupRoutes } = require("./routes/proxy");

const app = express();

// ─── Rate Limiting ────────────────────────────────────────────────────────────
// Prevents abuse — max 100 requests per 15 minutes per IP
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: {
    success: false,
    service: "api-gateway",
    message: "Too many requests. Please slow down.",
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// ─── Global Middleware ────────────────────────────────────────────────────────
app.use(cors());
app.use(limiter);
app.use(morgan("dev")); // Logs: GET /auth/login 200 12ms

// IMPORTANT: Do NOT use express.json() here globally
// The proxy needs to forward the raw body as-is to downstream services
// express.json() would consume the body and the service would receive nothing

// ─── Gateway Health Check ─────────────────────────────────────────────────────
app.get("/health", (req, res) => {
  res.status(200).json({
    success: true,
    service: "api-gateway",
    status: "healthy",
    timestamp: new Date().toISOString(),
    services: {
      auth:    process.env.AUTH_SERVICE_URL,
      product: process.env.PRODUCT_SERVICE_URL,
      order:   process.env.ORDER_SERVICE_URL,
      payment: process.env.PAYMENT_SERVICE_URL,
    },
  });
});

// ─── JWT Validation (runs on every request except public routes) ──────────────
app.use(validateToken);

// ─── Proxy Routes (forward to correct microservice) ───────────────────────────
setupRoutes(app);

// ─── 404 — No matching route ──────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({
    success: false,
    service: "api-gateway",
    message: `Route ${req.method} ${req.path} not found on gateway.`,
    availableRoutes: [
      "POST   /auth/register",
      "POST   /auth/login",
      "GET    /auth/profile",
      "POST   /products/add",
      "GET    /products/view",
      "PUT    /products/update:id",
      "DELETE /products/remove:id",
      "POST   /orders/add",
      "GET    /orders/history",
      "GET    /:orderId",
      "PATCH  /orders/cancel/:id",
      "POST   /payments/initiate",
      "POST   /payments/confirm/:paymentId",
      "GET    /payments/:orderId",
      "GET    /payments/history/:userId",
    ],
  });
});

// ─── Global Error Handler ─────────────────────────────────────────────────────
app.use(globalErrorHandler);

module.exports = app;
