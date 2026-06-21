'use strict';

require('dotenv').config();

const express  = require('express');
const helmet   = require('helmet');
const hpp      = require('hpp');
const pinoHttp = require('pino-http');

const logger                      = require('./src/utils/logger');
const { connectDB, disconnectDB } = require('./src/db/mongo');
const requestId                   = require('./src/middleware/requestId');
const paymentRoutes               = require('./src/routes/payment.routes');
const { notFound, errorHandler }  = require('./src/middleware/errorHandler');

// ── Environment variable check ────────────────────────────────────────────────
const REQUIRED_ENV = [
  'MONGO_URI',
  'JWT_SECRET',
  'ORDERS_SERVICE_URL',
  'INTERNAL_SERVICE_SECRET',
];
const missing = REQUIRED_ENV.filter((k) => !process.env[k]);
if (missing.length > 0) {
  logger.error({ missing }, 'Missing required environment variables — exiting');
  process.exit(1);
}

const app = express();

// ── Request correlation ID ────────────────────────────────────────────────────
app.use(requestId);

// ── Security headers ──────────────────────────────────────────────────────────
app.use(helmet());
app.disable('x-powered-by');

// ── Body parsing — tight size cap, payment payloads are small ─────────────────
app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: false, limit: '10kb' }));

// ── NoSQL injection protection ────────────────────────────────────────────────
// Same inline sanitizer used in orders-service — express-mongo-sanitize is
// incompatible with current Express versions (tries to reassign the
// getter-only req.query, throws a TypeError on every request).
function stripMongoOperators(obj) {
  if (obj === null || typeof obj !== 'object') return;
  for (const key of Object.keys(obj)) {
    if (key.startsWith('$') || key.includes('.')) {
      delete obj[key];
      continue;
    }
    if (typeof obj[key] === 'object') stripMongoOperators(obj[key]);
  }
}
app.use((req, _res, next) => {
  if (req.body)   stripMongoOperators(req.body);
  if (req.params) stripMongoOperators(req.params);
  if (req.query)  stripMongoOperators(req.query);
  next();
});

// ── HTTP parameter pollution protection ────────────────────────────────────────
app.use(hpp());

// ── Request logging ───────────────────────────────────────────────────────────
app.use(
  pinoHttp({
    logger,
    genReqId: (req) => req.id,
    autoLogging: { ignore: (req) => req.url === '/health' },
    serializers: {
      req: (req) => ({ id: req.id, method: req.method, url: req.url }),
      res: (res) => ({ statusCode: res.statusCode }),
    },
  })
);

// ── Health check ──────────────────────────────────────────────────────────────
app.get('/health', (_req, res) =>
  res.status(200).json({ status: 'ok', service: 'payment-service' })
);

// ── Payment routes ─────────────────────────────────────────────────────────────
app.use('/payments', paymentRoutes);

// ── 404 + centralised error handler ──────────────────────────────────────────
app.use(notFound);
app.use(errorHandler);

// ── Graceful shutdown ──────────────────────────────────────────────────────────
function createShutdownHandler(server) {
  return async function shutdown(signal) {
    logger.info({ signal }, 'Shutdown signal received — draining connections');

    server.close(async () => {
      logger.info('HTTP server closed — no new connections accepted');
      try {
        await disconnectDB();
      } catch (err) {
        logger.error({ err }, 'Error closing database connection');
      }
      logger.info('Graceful shutdown complete');
      process.exit(0);
    });

    setTimeout(() => {
      logger.error('Graceful shutdown timed out — forcing exit');
      process.exit(1);
    }, 10_000).unref();
  };
}

// ── Start the server ──────────────────────────────────────────────────────────
const PORT = parseInt(process.env.PORT, 10) || 3004;

(async () => {
  await connectDB();

  const server = app.listen(PORT, () =>
    logger.info({ port: PORT }, 'payment-service listening')
  );

  const shutdown = createShutdownHandler(server);

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT',  () => shutdown('SIGINT'));

  process.on('unhandledRejection', (err) => {
    logger.error({ err }, 'Unhandled rejection — shutting down');
    process.exit(1);
  });

  process.on('uncaughtException', (err) => {
    logger.error({ err }, 'Uncaught exception — shutting down');
    process.exit(1);
  });
})();
