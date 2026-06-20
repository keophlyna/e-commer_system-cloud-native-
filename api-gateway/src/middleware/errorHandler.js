// ─── Handle requests to services that are down ───────────────────────────────
const serviceUnavailable = (serviceName) => (err, req, res, next) => {
  if (err) {
    console.error(`[Gateway] Error reaching ${serviceName}:`, err.message);
    return res.status(503).json({
      success: false,
      service: "api-gateway",
      message: `${serviceName} is currently unavailable. Please try again later.`,
    });
  }
  next();
};

// ─── Global error handler ─────────────────────────────────────────────────────
const globalErrorHandler = (err, req, res, next) => {
  console.error("[Gateway] Unexpected error:", err.message);
  res.status(500).json({
    success: false,
    service: "api-gateway",
    message: "Internal gateway error.",
  });
};

module.exports = { serviceUnavailable, globalErrorHandler };
