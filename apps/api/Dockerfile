# syntax=docker/dockerfile:1
FROM node:20-alpine AS build
WORKDIR /repo
RUN apk add --no-cache openssl
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json ./
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile --filter @pulse/api...
COPY packages/target-secrets packages/target-secrets
COPY apps/api apps/api
RUN pnpm --filter @pulse/api exec prisma generate && pnpm --filter @pulse/api build
FROM build AS runner
ENV NODE_ENV=production
RUN addgroup -S app && adduser -S app -G app && mkdir -p /repo/apps/api/.uploads && chown app:app /repo/apps/api/.uploads
WORKDIR /repo/apps/api
USER app
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD wget -qO- http://localhost:3001/api/v1/health/ready >/dev/null 2>&1 || exit 1
CMD ["node","dist/main.js"]
