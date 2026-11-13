# syntax=docker/dockerfile:1
FROM node:20-alpine AS build
WORKDIR /repo
RUN apk add --no-cache openssl
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
RUN pnpm install --frozen-lockfile --filter @pulse/worker...
COPY packages/target-secrets packages/target-secrets
COPY apps/api/prisma apps/api/prisma
COPY apps/worker apps/worker
RUN pnpm --filter @pulse/worker prisma:generate && pnpm --filter @pulse/worker build
FROM build AS runner
ENV NODE_ENV=production
RUN addgroup -S app && adduser -S app -G app
WORKDIR /repo/apps/worker
USER app
CMD ["node","dist/main.js"]
