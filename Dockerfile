# syntax=docker/dockerfile:1.7
# LexiSync — single app image (Next.js standalone). Pair with Postgres via compose.

ARG NODE_IMAGE=node:24-bookworm-slim

FROM ${NODE_IMAGE} AS deps
WORKDIR /app
RUN apt-get update -y \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY packages ./packages
COPY examples ./examples
RUN npm ci --ignore-scripts --no-audit --no-fund

FROM ${NODE_IMAGE} AS builder
WORKDIR /app
RUN apt-get update -y \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages ./packages
COPY --from=deps /app/examples ./examples
COPY --from=deps /app/package.json /app/package-lock.json ./
COPY . .
# Build-time placeholders only. NEXT_PUBLIC_APP_URL / NEXT_PUBLIC_CDN_URL are deliberately
# NOT set here: Next.js inlines NEXT_PUBLIC_* values present at build time, which would
# pin every self-hosted image to localhost. Unset, server code reads them at runtime
# and the browser falls back to its own origin.
ENV NEXT_TELEMETRY_DISABLED=1 \
    NODE_ENV=production \
    SESSION_SECRET=build-time-placeholder-not-used-at-runtime-32chars \
    POSTGRES_PRISMA_URL=postgresql://build:build@localhost:5432/build \
    POSTGRES_URL_NON_POOLING=postgresql://build:build@localhost:5432/build \
    DATABASE_URL=postgresql://build:build@localhost:5432/build \
    CDN_STORAGE=fs
ARG VERSION=dev
ARG REVISION=unknown
ENV LEXISYNC_VERSION=${VERSION} \
    LEXISYNC_REVISION=${REVISION}
RUN mkdir -p public && npm run build:packages && npx prisma generate && npm run build

# Self-contained Prisma CLI for `prisma migrate deploy` at container start. Installed on its
# own (with its full dependency tree) instead of cherry-picking hoisted node_modules.
# It reads /app/prisma.config.ts (schema, migrations, URL from the environment).
FROM ${NODE_IMAGE} AS prisma-cli
WORKDIR /opt/prisma-cli
RUN apt-get update -y \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY package-lock.json /tmp/package-lock.json
RUN PRISMA_VERSION=$(node -p "require('/tmp/package-lock.json').packages['node_modules/prisma'].version") \
  && EFFECT_VERSION=$(node -p "require('/tmp/package-lock.json').packages['node_modules/effect'].version") \
  && printf '{"name":"prisma-cli","private":true,"dependencies":{"prisma":"%s"},"overrides":{"effect":"%s"}}\n' \
       "$PRISMA_VERSION" "$EFFECT_VERSION" > package.json \
  && npm install --omit=dev --no-audit --no-fund \
  && ./node_modules/.bin/prisma --version

FROM ${NODE_IMAGE} AS runner

ARG VERSION=dev
ARG REVISION=unknown
LABEL org.opencontainers.image.title="LexiSync" \
      org.opencontainers.image.description="LexiSync — self-hosted, open-source translation management (i18next / CDN / API)" \
      org.opencontainers.image.source="https://github.com/sanderpost/lexisync" \
      org.opencontainers.image.url="https://github.com/sanderpost/lexisync" \
      org.opencontainers.image.documentation="https://github.com/sanderpost/lexisync/blob/main/docker/README.md" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${REVISION}"

WORKDIR /app
# tini: proper PID 1 (signal forwarding, zombie reaping). No curl: healthcheck uses node.
RUN apt-get update -y \
  && apt-get install -y --no-install-recommends openssl ca-certificates tini \
  && rm -rf /var/lib/apt/lists/* \
  && groupadd --system --gid 1001 nextjs \
  && useradd --system --uid 1001 --gid nextjs --create-home --home-dir /home/nextjs nextjs

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    CHECKPOINT_DISABLE=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    CDN_STORAGE=fs \
    CDN_DATA_DIR=/data/cdn \
    LEXISYNC_VERSION=${VERSION} \
    LEXISYNC_REVISION=${REVISION} \
    PRISMA_CLI=/opt/prisma-cli/node_modules/.bin/prisma

# App files are root-owned and read-only for the runtime user; only /data and .next
# (image/ISR cache) are writable.
COPY --from=builder /app/public ./public
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/prisma.config.ts ./prisma.config.ts
# Prisma 7: the generated client is bundled into the Next.js build and the
# standalone output traces @prisma/client (query compiler) and pg itself.
COPY --from=builder /app/.next/standalone ./
COPY --from=prisma-cli /opt/prisma-cli /opt/prisma-cli
COPY --from=builder /app/.next/static ./.next/static
COPY --chmod=755 docker/entrypoint.sh /entrypoint.sh
COPY --chmod=755 docker/healthcheck.js /healthcheck.js
RUN mkdir -p /data/cdn /app/.next/cache \
  && chown -R nextjs:nextjs /data /app/.next

USER nextjs
EXPOSE 3000
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD ["node", "/healthcheck.js"]
ENTRYPOINT ["/usr/bin/tini", "--", "/entrypoint.sh"]
CMD ["node", "server.js"]
