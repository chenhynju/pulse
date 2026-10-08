# syntax=docker/dockerfile:1
# Pulse Worker — BullMQ 探测进程（pnpm workspace 内构建，无 HTTP 端口）
FROM node:20-alpine AS deps
WORKDIR /repo
RUN corepack enable
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
RUN pnpm install --frozen-lockfile --filter @pulse/worker...

FROM deps AS build
# schema 在 api app 内（单一事实来源），worker generator 输出到 worker 源码树
COPY apps/api/prisma ./apps/api/prisma
COPY apps/worker ./apps/worker
RUN pnpm --filter @pulse/worker exec prisma generate --schema ../../api/prisma/schema.prisma \
 && pnpm --filter @pulse/worker run build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN addgroup -S app && adduser -S app -G app
COPY --from=build /repo/apps/worker/dist ./dist
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/apps/worker/node_modules ./apps-worker-node_modules
# 合并 pnpm 提升的依赖到顶层解析路径
RUN cp -rn apps-worker-node_modules/* node_modules/ 2>/dev/null || true && rm -rf apps-worker-node_modules
USER app
# worker 无 HTTP 端口，容器存活等价于事件循环存活，docker 用进程状态即可
CMD ["node", "dist/main.js"]
