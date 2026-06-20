require("dotenv").config();
const app = require("./app");
const connectDB = require("./config/database");

const PORT = process.env.PORT || 3001;

// ─── Start server ─────────────────────────────────────────────────────────────
const startServer = async () => {
  // Connect to MongoDB first
  await connectDB();

  // Then start Express
  app.listen(PORT, () => {
    console.log("─────────────────────────────────────────");
    console.log(`🚀 Auth Service running on port ${PORT}`);
    console.log(`   Environment: ${process.env.NODE_ENV}`);
    console.log(`   Health: http://localhost:${PORT}/health`);
    console.log("─────────────────────────────────────────");
  });
};

startServer();

// ─── Graceful shutdown ────────────────────────────────────────────────────────
process.on("SIGTERM", () => {
  console.log("SIGTERM received. Shutting down gracefully...");
  process.exit(0);
});

process.on("unhandledRejection", (err) => {
  console.error("Unhandled promise rejection:", err.message);
  process.exit(1);
});
