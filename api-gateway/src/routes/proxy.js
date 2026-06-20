const { createProxyMiddleware } = require("http-proxy-middleware");
const { serviceUnavailable } = require("../middleware/errorHandler");

// ─── Proxy factory — creates a forwarding proxy to a target service ───────────
const createProxy = (target, serviceName, pathRewrite = {}) => {
  return createProxyMiddleware({
    target,
    changeOrigin: true,
    pathRewrite,

    // Log every forwarded request
    on: {
      proxyReq: (proxyReq, req) => {
        console.log(
          `[Gateway → ${serviceName}] ${req.method} ${req.path} → ${target}${req.path}`
        );
      },
      proxyRes: (proxyRes, req) => {
        console.log(
          `[${serviceName} → Gateway] ${proxyRes.statusCode} ${req.method} ${req.path}`
        );
      },
      error: (err, req, res) => {
        console.error(`[Gateway] ${serviceName} unreachable:`, err.message);
        res.status(503).json({
          success: false,
          service: "api-gateway",
          message: `${serviceName} is currently unavailable.`,
          hint: `Make sure ${serviceName} is running at ${target}`,
        });
      },
    },
  });
};

// ─── Route setup ──────────────────────────────────────────────────────────────
const setupRoutes = (app) => {
  const AUTH_URL    = process.env.AUTH_SERVICE_URL;
  const PRODUCT_URL = process.env.PRODUCT_SERVICE_URL;
  const ORDER_URL   = process.env.ORDER_SERVICE_URL;
  const PAYMENT_URL = process.env.PAYMENT_SERVICE_URL;

  // ── Auth Service (/auth/* → port 3001) ──────────────────────────────────
  // Strips /auth prefix before forwarding
  // Example: POST /auth/login → POST http://localhost:3001/login
  app.use(
    "/auth",
    createProxy(AUTH_URL, "Auth Service", { "^/auth": "" })
  );

  // ── Product Service (/products/* → port 3002) ────────────────────────────
  // Example: GET /products → GET http://localhost:3002/products
  app.use(
    "/products",
    createProxy(PRODUCT_URL, "Product Service")
  );

  // ── Order Service (/orders/* → port 3003) ────────────────────────────────
  // Example: POST /orders → POST http://localhost:3003/orders
  app.use(
    "/orders",
    createProxy(ORDER_URL, "Order Service")
  );

  // ── Payment Service (/payments/* → port 3004) ────────────────────────────
  // Example: GET /payments/history/123 → GET http://localhost:3004/payments/history/123
  app.use(
    "/payments",
    createProxy(PAYMENT_URL, "Payment Service")
  );
};

module.exports = { setupRoutes };
