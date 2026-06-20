'use strict';

require('dotenv').config();

const express       = require('express');
const helmet        = require('helmet');
const hpp           = require('hpp');
const pinoHttp      = require('pino-http');

const logger                      = require('./src/utils/logger');
const { connectDB, disconnectDB } = require('./src/db/mongo');
const requestId                   = require('./src/middleware/requestId');
const orderRoutes                 = require('./src/routes/order.routes');
const { notFound, errorHandler }  = require('./src/middleware/errorHandler');

// ── Environment variable check ────────────────────────────────────────────────
// Validate all required env vars before starting anything.
// If something is missing we crash immediately with a clear message rather
// than starting up and then failing on the first real request.
const REQUIRED_ENV = [
  'MONGO_URI',
  'JWT_SECRET',
  'PRODUCTS_SERVICE_URL',
  'INTERNAL_SERVICE_SECRET',
];
const missing = REQUIRED_ENV.filter((k) => !process.env[k]);
if (missing.length > 0) {
  logger.error({ missing }, 'Missing required environment variables — exiting');
  process.exit(1);
}

const app = express();

// ── Request correlation ID ────────────────────────────────────────────────────
// Stamps every request with a unique ID before anything else runs.
// This ID appears in all log lines for that request so you can trace
// a single request through all your log entries.
app.use(requestId);

// ── Security headers ──────────────────────────────────────────────────────────
app.use(helmet());
app.disable('x-powered-by');

// ── Body parsing ──────────────────────────────────────────────────────────────
app.use(express.json({ limit: '20kb' }));
app.use(express.urlencoded({ extended: false, limit: '20kb' }));

// ── NoSQL injection protection ────────────────────────────────────────────────
// express-mongo-sanitize is incompatible with current Express versions —
// Express now makes req.query a getter-only property, and that package
// tries to reassign it directly, which throws a TypeError on every request
// ("Cannot set property query of #<IncomingMessage> which has only a getter").
// This inline sanitizer does the same job (strips MongoDB operator keys
// like $where, $gt, $ne, and dotted keys) but mutates objects in place
// instead of trying to replace req.query wholesale.
function stripMongoOperators(obj) {
  if (obj === null || typeof obj !== 'object') return;

  for (const key of Object.keys(obj)) {
    if (key.startsWith('$') || key.includes('.')) {
      delete obj[key];
      continue;
    }
    if (typeof obj[key] === 'object') {
      stripMongoOperators(obj[key]);
    }
  }
}

app.use((req, _res, next) => {
  if (req.body)   stripMongoOperators(req.body);
  if (req.params) stripMongoOperators(req.params);
  // req.query is read-only in modern Express — mutate its keys in place,
  // never reassign req.query itself
  if (req.query)  stripMongoOperators(req.query);
  next();
});

// ── HTTP parameter pollution protection ──────────────────────────────────────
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
  res.status(200).json({ status: 'ok', service: 'orders-service' })
);

// ── Order routes ──────────────────────────────────────────────────────────────
app.use('/orders', orderRoutes);

// ── 404 handler ───────────────────────────────────────────────────────────────
app.use(notFound);

// ── Centralised error handler ─────────────────────────────────────────────────
app.use(errorHandler);

// ── Graceful shutdown handler ─────────────────────────────────────────────────
// When Docker or Kubernetes stops this container it sends a SIGTERM signal.
// Without this handler, Node exits immediately and any in-flight requests
// get dropped with a network error.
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

    // If requests don't finish within 10 seconds, force exit.
    setTimeout(() => {
      logger.error('Graceful shutdown timed out — forcing exit');
      process.exit(1);
    }, 10_000).unref();
  };
}

// ── Start the server ──────────────────────────────────────────────────────────
const PORT = parseInt(process.env.PORT, 10) || 3003;

(async () => {
  await connectDB();

  const server = app.listen(PORT, () =>
    logger.info({ port: PORT }, 'orders-service listening')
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