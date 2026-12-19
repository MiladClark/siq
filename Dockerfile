# NODE_IMAGE and NPM_REGISTRY let a host that cannot reach Docker Hub or npm build
# through mirrors (see docker-compose.coolify.yml). The defaults use the public registries.
ARG NODE_IMAGE=node:22-alpine

FROM ${NODE_IMAGE} AS base
ARG NPM_REGISTRY=https://registry.npmjs.org
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
ENV COREPACK_NPM_REGISTRY=${NPM_REGISTRY}
ENV npm_config_registry=${NPM_REGISTRY}
RUN corepack enable

FROM base AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json ./apps/web/package.json
COPY packages/shared/package.json ./packages/shared/package.json
COPY packages/shared/scripts/sync-public-assets.mjs ./packages/shared/scripts/sync-public-assets.mjs
RUN pnpm --filter siq --filter @siq/web... install --frozen-lockfile

# One-shot job: creates the database tables on an empty database (drizzle-kit push).
FROM deps AS migrate
WORKDIR /app
COPY apps/web/drizzle.config.ts ./apps/web/drizzle.config.ts
COPY apps/web/src/db ./apps/web/src/db
COPY apps/web/scripts/db-bootstrap.mjs ./apps/web/scripts/db-bootstrap.mjs
WORKDIR /app/apps/web
CMD ["node", "scripts/db-bootstrap.mjs"]

FROM deps AS builder
WORKDIR /app
COPY . .
ARG NEXT_PUBLIC_LIVEKIT_URL=""
ENV NEXT_PUBLIC_LIVEKIT_URL=${NEXT_PUBLIC_LIVEKIT_URL}
ENV BUILD_STANDALONE=true
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm build

FROM base AS runner
WORKDIR /app
RUN apk add --no-cache ffmpeg
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=builder /app/apps/web/.next/standalone ./
COPY --from=builder /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder /app/apps/web/public ./apps/web/public
EXPOSE 3100
ENV PORT=3100
ENV HOSTNAME="0.0.0.0"
CMD ["node", "apps/web/server.js"]
