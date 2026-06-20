require("dotenv").config();
const app = require("./app");

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log("═══════════════════════════════════════════════");
  console.log(`🚀  API Gateway running on port ${PORT}`);
  console.log(`    Environment : ${process.env.NODE_ENV}`);
  console.log("───────────────────────────────────────────────");
  console.log("   Forwarding traffic to:");
  console.log(`   /auth/*     → ${process.env.AUTH_SERVICE_URL}`);
  console.log(`   /products/* → ${process.env.PRODUCT_SERVICE_URL}`);
  console.log(`   /orders/*   → ${process.env.ORDER_SERVICE_URL}`);
  console.log(`   /payments/* → ${process.env.PAYMENT_SERVICE_URL}`);
  console.log("───────────────────────────────────────────────");
  console.log(`   Health: http://localhost:${PORT}/health`);
  console.log("═══════════════════════════════════════════════");
});

// ─── Graceful shutdown ────────────────────────────────────────────────────────
process.on("SIGTERM", () => {
  console.log("SIGTERM received. Gateway shutting down...");
  process.exit(0);
});

process.on("unhandledRejection", (err) => {
  console.error("Unhandled rejection:", err.message);
  process.exit(1);
});
