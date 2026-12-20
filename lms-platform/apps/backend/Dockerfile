# ── Stage 1: Build ──────────────────────────────────────────────────────────
FROM node:22-alpine AS builder
WORKDIR /app

# Install exactly the versions in this folder's own package-lock.json.
# A plain `npm install` resolved fresh versions on every deploy, which broke
# two builds on Dec 19, 2026. If you change package.json, refresh the lockfile
# (see the comment in .github/workflows/ci.yml); CI fails when they drift.
COPY package.json package-lock.json ./
COPY prisma ./prisma/
RUN npm ci

COPY . .
RUN npx prisma generate
RUN npm run build

# ── Stage 2: Production ──────────────────────────────────────────────────────
FROM node:22-alpine AS production
WORKDIR /app

ENV NODE_ENV=production

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/scripts ./scripts
COPY package.json ./

RUN addgroup -g 1001 -S nodejs && \
    adduser -S nestjs -u 1001 && \
    chown -R nestjs:nodejs /app

USER nestjs

EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:4000/api/v1/health/ping || exit 1

# start.sh optionally runs `prisma migrate deploy` first (RUN_MIGRATIONS_ON_START=true),
# then starts the API. See prisma/MIGRATIONS.md.
CMD ["sh", "scripts/start.sh"]
