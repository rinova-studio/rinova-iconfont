# syntax=docker/dockerfile:1

ARG NODE_IMAGE=node:22-alpine
ARG PNPM_VERSION=11.18.0

FROM ${NODE_IMAGE} AS toolchain
ARG PNPM_VERSION
WORKDIR /app
RUN npm install -g pnpm@${PNPM_VERSION}
RUN apk add --no-cache python3 make g++

FROM toolchain AS builder
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/svg-engine/package.json packages/svg-engine/package.json
COPY packages/font-compiler/package.json packages/font-compiler/package.json
COPY test/unit/package.json test/unit/package.json
COPY test/e2e/package.json test/e2e/package.json
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM ${NODE_IMAGE} AS prod-deps
ARG PNPM_VERSION
WORKDIR /app
RUN npm install -g pnpm@${PNPM_VERSION}
RUN apk add --no-cache --virtual .build-deps python3 make g++
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/svg-engine/package.json packages/svg-engine/package.json
COPY packages/font-compiler/package.json packages/font-compiler/package.json
COPY test/unit/package.json test/unit/package.json
COPY test/e2e/package.json test/e2e/package.json
RUN pnpm install --prod --frozen-lockfile --filter @rinova/server...
RUN apk del .build-deps && npm uninstall -g pnpm

FROM ${NODE_IMAGE} AS runtime
LABEL org.opencontainers.image.version="1.1.0"
WORKDIR /app
COPY LICENSE ./LICENSE
ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    DATA_DIR=/data
RUN addgroup -S rinova && adduser -S -G rinova -H rinova \
    && mkdir -p /data && chown -R rinova:rinova /data

COPY --from=prod-deps --chown=rinova:rinova /app /app
COPY --from=builder --chown=rinova:rinova /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder --chown=rinova:rinova /app/packages/svg-engine/dist ./packages/svg-engine/dist
COPY --from=builder --chown=rinova:rinova /app/packages/font-compiler/dist ./packages/font-compiler/dist
COPY --from=builder --chown=rinova:rinova /app/apps/server/dist ./apps/server/dist
COPY --from=builder --chown=rinova:rinova /app/apps/server/drizzle ./apps/server/drizzle
COPY --from=builder --chown=rinova:rinova /app/apps/web/dist ./apps/web/dist

VOLUME ["/data"]
EXPOSE 3000
USER rinova

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "apps/server/dist/index.js"]
