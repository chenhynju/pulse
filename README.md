# Pulse — Multi-tenant Uptime Monitoring & Alerting

当前操作见 [FEATURES.md](FEATURES.md)；最新八项交付状态与验证边界见 [2026-11-02报告](evidence/DELIVERY-2026-11-02.md)。

Pulse is a hosted availability monitoring platform: schedule HTTP/API/TCP/DNS/TLS
probes against your endpoints, store high-cardinality time series, visualize sampled availability
metrics on a dashboard, and evaluate alerts with dedupe and cooldown. Slack and
generic webhook dispatch use a durable retry outbox. Public status pages, configuration UI,
elapsed-time SLA reports, HTTP phase timings and an opt-in Resend adapter are implemented locally;
real provider delivery and production deployment require separate acceptance.

It ships as a pnpm monorepo on a NestJS + Next.js + PostgreSQL + Redis stack,
with multi-tenancy, RBAC, auth, billing, and audit scaffolding inherited from
the TeamSpace base project (see "Lineage" at the bottom).

## Why this project

Reliability tooling is paid for: organizations pay a premium for measurable
SLA, alert hygiene (suppression/dedupe), and incident traceability. Pulse
delivers all three as a runnable product while demonstrating full-stack plus
DevOps depth:

- quantifiable uptime SLA from time-series aggregates
- alert governance with `dedupeKey + cooldown` to prevent alert storms
- incident lifecycle with recovery history and explicitly published status pages
- self-hosted time-series partitioning and retention (drop-partition, not
  row-by-row DELETE)
- the prober eats its own dog food: the platform's system metrics flow through
  the same Postgres/Redis observability stack

## Architecture

```
                        ┌──────────────┐
Targets  HTTP/API  ───► │ Prober       │── write ──► mon_probe_result (monthly RANGE partitions)
(per-tenant)            │ Worker (Nest)│            mon_target (last-state cache)
                        │ BullMQ cron  │
                        └──────┬───────┘
                               │ evaluate (P1)
                               ▼
   Next.js ──► NestJS API ──► PostgreSQL  ◄── Rule engine + AlertEvent (FIRING/RESOLVED)
  (dashboard,   (REST, RLS,   (Prisma)         │
   status page)  RBAC, JWT)                   ▼
                               Redis        Slack / Email / Webhook
                               (BullMQ queue, socket.io adapter)
```

Three independently deployable processes:

| Process | Directory | Role |
| --- | --- | --- |
| `@pulse/api` | [apps/api](apps/api) | NestJS REST API, auth/RBAC, tenant RLS, billing, WebSocket gateway |
| `@pulse/web` | [apps/web](apps/web) | Next.js 14 dashboard, monitoring configuration, SLA diagnostics, public status page |
| `@pulse/worker` | [apps/worker](apps/worker) | Standalone NestJS context (no HTTP), BullMQ scheduler + probe processors |

Data layer:

- **PostgreSQL 16** as the single source of truth. `mon_probe_result` is a
  declarative **RANGE-partitioned table by month** (composite PK `(time, id)`),
  with administrator-prepared partitions and a drop-partition retention function — see
  [apps/api/prisma/sql/probe_result_partitioning.sql](apps/api/prisma/sql/probe_result_partitioning.sql).
  Phase 2 swaps in TimescaleDB hypertables/continuous aggregates behind the
  same Prisma model.
- **Redis 7** powers BullMQ (durable cron, concurrency caps, retry) and the
  socket.io Redis adapter for realtime dashboard updates.
- **RLS**: every tenant table is `ENABLE` + `FORCE` row-level security with a
  fail-closed `organization_id = current_setting('app.current_org_id')` policy.
  The worker crosses tenants only inside short transactions that set
  `app.probe_maintenance=on` via `SET LOCAL`; the public status page gets a
  read-only `app.status_page_lookup` bypass.

## Monitor domain model

| Table | Purpose |
| --- | --- |
| `mon_target` | Probe target: type (HTTP/TCP/DNS/TLS), endpoint, interval, timeout, assertions, last-state cache |
| `mon_probe_result` | Append-only time series, monthly partitions; per-phase timings + error classification |
| `mon_incident` / `mon_incident_update` | Incident lifecycle: INVESTIGATING → IDENTIFIED → MONITORING → RESOLVED |
| `mon_alert_rule` | FAILURE_CONSECUTIVE, LATENCY_P95, UPTIME_PERCENT, STATUS_CHANGE, CERT_EXPIRY |
| `mon_alert_channel` | Slack / Email / Webhook delivery config |
| `mon_alert_event` | FIRING/RESOLVED with unique `dedupeKey` + cooldown suppression |
| `mon_status_page` / `mon_status_page_target` | Public per-org status page |
| `mon_maintenance_window` | Mutes alerts per target or per org during a window |

Isolation discipline: the monitor domain references scaffolding identities
(`Organization`/`User` ids) only via scalar columns — no Prisma relations back
into the legacy collaboration tables (`prj_*`, `im_*`, `sys_dept`, `sys_post`),
so the legacy domain can be deleted wholesale later without touching monitors.

## 使用与本地启动

当前产品是**多租户可用性监控**；历史协作模块保留，完整使用说明见 [USAGE.md](USAGE.md)。
本轮盘点、重构、测试覆盖和未验证项见 [最新验收报告](evidence/REVIEW-2026-10-31.md)。

需要 Node >=20、pnpm、持久 PostgreSQL 16、Redis >=6.2（建议 7）。Windows 可使用原生 PostgreSQL 与 WSL Redis；Docker 是可选方案，已有服务不要重复初始化。

```powershell
pnpm install --frozen-lockfile
Copy-Item apps/api/.env.example apps/api/.env
Copy-Item apps/worker/.env.example apps/worker/.env
# 编辑两份环境文件：同一个 DATABASE_URL（非超级用户）、REDIS_URL、TARGET_SECRET_KEY。
# TARGET_SECRET_KEY 是32字节随机hex；API/worker必须相同，已有安装不得随意替换。
# API 另设 DATABASE_ADMIN_URL，仅管理脚本读取；WEB_URL=http://localhost:3000。
pnpm db:generate
pnpm db:deploy
# 首次建立应用账号：管理员先建数据库，再执行以下脚本，密码取自环境文件。
pnpm --filter @pulse/api exec ts-node scripts/create-app-role.ts
pnpm db:rls
pnpm --filter @pulse/api exec ts-node scripts/seed-monitor-menus.ts
pnpm db:prepare-partitions
pnpm db:encrypt-targets
# 可选：仅一次性演示库使用。此操作会清空旧脚手架数据，不能用于已有安装。
$env:PULSE_RESET_DEMO='true'
pnpm db:seed
Remove-Item Env:PULSE_RESET_DEMO
pnpm dev
```

打开 [本地 Pulse](http://localhost:3000)。合成种子管理员 `owner@acme.dev / Passw0rd!`；仅适用于演示库。
登录 → 监控目标 → 新建 HTTP/TCP/DNS/TLS 目标 → 等待调度同步（最多约 60 秒）和一次探测 → 可用性总览。
暂停后可恢复，删除前必须暂停。窗口统计覆盖该窗口全部探测样本，图表按时间桶聚合；仍不是时间加权 SLA。

```powershell
pnpm typecheck
pnpm lint
pnpm test
pnpm build
# 需运行 API、worker、演示数据；专项脚本使用本地 6386 Redis，可通过 PROBE_REDIS_PORT 覆盖。
pnpm test:acceptance:monitors
```

迁移内安装完整RLS、受控分区维护函数及持久通知表；API/worker启动会拒绝不安全角色或缺失RLS。worker启动和每次调度同步预建当前月+未来两月，管理员也可执行 `pnpm db:prepare-partitions`。旧时区边界空档由独立RLS分区补齐，保留已有数据。
PostgreSQL 在插入触发器之前完成分区路由，因此不能依赖 BEFORE INSERT 自动补建缺失分区。
应用连接不能使用超级用户或 BYPASSRLS。当前 worker 维护上下文允许跨组织，必须部署在受信任进程和受控网络中。

## Roadmap

- [x] Repo re-platformed from TeamSpace; monitor schema + RLS policies in place
- [x] Worker skeleton: BullMQ repeatable jobs per target, HTTP prober, partitioned writes
- [x] TCP / DNS / TLS-cert probers behind the same `ProbeOutcome` contract
- [x] Rule engine: five rule types, dedupe + cooldown, notifier service
- [x] API + web: target CRUD, live dashboard (Recharts)
- [ ] Per-phase timing (DNS/TCP/TLS/TTFB) via undici diagnostics channel
- [x] Slack/Webhook durable delivery intents + bounded retry + incident auto-open/resolve
- [ ] Email delivery (currently log-only), rule/channel/maintenance configuration UI
- [ ] Public status page
- [ ] Grafana datasource + provisioned dashboard JSON (dual-track dashboards)
- [ ] TimescaleDB hypertable migration + continuous aggregates (1m/5m/1h)

## Lineage

Forked from the TeamSpace multi-tenant B2B SaaS base (project F-U01). Identity,
tenancy, RBAC (RuoYi-style menus/roles), invitations, billing, audit, outbox,
and deployment (Docker/Compose, Terraform/ECS, GitHub Actions) are reused
verbatim. Legacy business modules (projects/tasks/files/IM/departments) remain
in the codebase during the transition by deliberate decision ("add first,
delete later") and are not referenced by the monitor domain.

## Tech stack

NestJS 10 · Next.js 14 (App Router) · Prisma 5 · PostgreSQL 16 · Redis 7 ·
BullMQ 5 · socket.io · Tailwind + shadcn-style components · Recharts ·
Docker/Compose · Terraform (AWS ECS) · GitHub Actions

## 2026-10-31 Review 修复

平台运维、全局菜单/字典/参数/登录日志只对平台超管开放；组织 OWNER 不等于平台超管。角色定义/授权由 OWNER 管理，ADMIN 分配角色不得超过自身权限且不能授予或撤销 OWNER。

目标凭据使用 AES-256-GCM 加密，列表和总览不返回 Headers/Body，只读详情也不返回；有编辑权限的详情才解密。通知通过数据库持久投递表执行，支持重试和过期租约恢复，属于至少一次语义，接收方按 deliveryId 去重。EMAIL 尚未实现，显示 UNSUPPORTED。保留期清理默认关闭，不会自动删除已有数据。

数据库已做备份后在本地应用安全迁移。Docker/ECS源码已修复并通过Terraform validate；本机无Docker，镜像和云部署仍需在CI/目标环境验收。
