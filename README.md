# Pulse — Multi-tenant Uptime Monitoring & Alerting

Pulse is a hosted availability monitoring platform: schedule HTTP/API/TCP/DNS/TLS
probes against your endpoints, store high-cardinality time series, visualize SLA
metrics on a dashboard and a public status page, and route alerts to Slack,
email, and generic webhooks with dedupe and cooldown.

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
- public status page with an incident timeline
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
| `@pulse/web` | [apps/web](apps/web) | Next.js 14 App Router dashboard + public status page (Recharts) |
| `@pulse/worker` | [apps/worker](apps/worker) | Standalone NestJS context (no HTTP), BullMQ scheduler + probe processors |

Data layer:

- **PostgreSQL 16** as the single source of truth. `mon_probe_result` is a
  declarative **RANGE-partitioned table by month** (composite PK `(time, id)`),
  with an auto-partition trigger and a drop-partition retention function — see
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

## Quick start

Prerequisites: Node >= 20, pnpm 9, Docker (for local Postgres/Redis).

```bash
# 1. Install workspace deps (also links the new @pulse/worker package)
pnpm install

# 2. Start infra (Postgres :5432 in Docker, or use apps/api/scripts embedded-postgres on :5434)
docker compose up -d

# 3. Generate both Prisma clients (api default + worker-specific output)
pnpm --filter @pulse/api exec prisma generate
pnpm --filter @pulse/worker exec prisma generate --schema ../../api/prisma/schema.prisma

# 4. Apply migrations, then convert mon_probe_result to a partitioned table
pnpm db:migrate
#    create-only the monitor migration and replace the generated CREATE TABLE
#    with apps/api/prisma/sql/probe_result_partitioning.sql, then apply

# 5. Seed + enforce RLS
pnpm db:seed
pnpm --filter @pulse/api exec ts-node scripts/enable-rls.ts

# 6. Run all three processes
pnpm dev            # api :3001, web :3000, worker (no port)
```

## Roadmap

- [x] Repo re-platformed from TeamSpace; monitor schema + RLS policies in place
- [x] Worker skeleton: BullMQ repeatable jobs per target, HTTP prober, partitioned writes
- [ ] TCP / DNS / TLS-cert probers behind the same `ProbeOutcome` contract
- [ ] Per-phase timing (DNS/TCP/TLS/TTFB) via undici diagnostics channel
- [ ] Rule engine: five rule types, dedupe + cooldown, Outbox-based delivery
- [ ] Slack / Email / Webhook dispatchers and incident auto-open/resolve
- [ ] API + web: target CRUD, live dashboard (Recharts), public status page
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
