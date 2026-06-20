require("dotenv").config();
const app = require("./app");
const connectDB = require("./config/database");

const PORT = process.env.PORT || 3002;

const startServer = async () => {
  await connectDB();

  app.listen(PORT, () => {
    console.log("─────────────────────────────────────────");
    console.log(`🚀 Product Service running on port ${PORT}`);
    console.log(`   Environment: ${process.env.NODE_ENV}`);
    console.log(`   Health: http://localhost:${PORT}/health`);
    console.log("─────────────────────────────────────────");
  });
};

startServer();

process.on("SIGTERM", () => {
  console.log("SIGTERM received. Shutting down gracefully...");
  process.exit(0);
});

process.on("unhandledRejection", (err) => {
  console.error("Unhandled promise rejection:", err.message);
  process.exit(1);
});
