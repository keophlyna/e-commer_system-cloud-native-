# ── Stage 1: install dependencies ─────────────────────────────────────────────
FROM node:20-alpine AS deps

WORKDIR /app

COPY package*.json ./

# ci = clean install, exact versions from lockfile, no devDependencies
RUN npm ci --only=production && npm cache clean --force

# ── Stage 2: production image ─────────────────────────────────────────────────
FROM node:20-alpine AS runner

# Run as non-root user — never run Node as root in production
RUN addgroup -S appgroup && adduser -S appuser -G appgroup

WORKDIR /app

# Copy deps from stage 1 (no build tools, no npm cache in final image)
COPY --from=deps /app/node_modules ./node_modules

# Copy application source
COPY . .

# Lock down file ownership
RUN chown -R appuser:appgroup /app

USER appuser

# Document the port — actual binding is done by docker-compose / K8s
EXPOSE 4003

# Use exec form so SIGTERM reaches Node directly (not a shell wrapper)
CMD ["node", "server.js"]
