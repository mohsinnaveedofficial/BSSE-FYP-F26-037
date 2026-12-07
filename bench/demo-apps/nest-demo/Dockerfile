# ── Stage 1: build ──────────────────────────────────────────────────────────
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci --ignore-scripts

COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# ── Stage 2: production image ────────────────────────────────────────────────
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production \
    PORT=3001

# Install only production deps
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev --ignore-scripts && \
    addgroup -S appgroup && \
    adduser  -S appuser -G appgroup

COPY --from=builder /app/dist ./dist

USER appuser
EXPOSE 3001

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:3001/health || exit 1

# Source maps (emitted by tsc, copied with dist/) make stack frames print
# src/*.ts paths and TypeScript line numbers.
CMD ["node", "--enable-source-maps", "dist/main.js"]
