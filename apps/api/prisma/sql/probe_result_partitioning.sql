-- ============================================================================
-- Pulse: mon_probe_result 按月 RANGE 分区 DDL
--
-- 用法：
--   Prisma 不原生支持分区表。执行 `prisma migrate dev --create-only
--   --name add_monitor_domain` 生成迁移后，用本文件中「父表 + 分区」的
--   CREATE TABLE 语句替换迁移里 Prisma 生成的普通建表语句（列定义保持一致），
--   再 `prisma migrate dev` 应用。
--
-- 设计：
--   - 父表 PARTITION BY RANGE ("time")，主键必须包含分区键：(time, id)
--   - 首次部署预建当月 + 下月分区
--   - BEFORE INSERT 行级触发器按需自动建分区（分区已存在时仅一次 catalog
--     查询，开销可接受；写入 QPS 极高时再改为 pg_cron/调度器预建）
--   - 保留期清理：调用 pulse_drop_partitions_before(before_date)，DROP 分区
--     比逐行 DELETE 快几个数量级，且不产生大量 WAL
--
-- 参考：PostgreSQL 16 declarative partitioning
-- ============================================================================

-- 1) 父表（列必须与 schema.prisma 的 ProbeResult 完全一致） -------------------

CREATE TABLE "mon_probe_result" (
    "id"               TEXT NOT NULL,
    "time"             TIMESTAMPTZ(3) NOT NULL,
    "organization_id"  TEXT NOT NULL,
    "target_id"        TEXT NOT NULL,
    "ok"               BOOLEAN NOT NULL,
    "status"           "ProbeStatus" NOT NULL,
    "http_status"      INTEGER,
    "latency_ms"       INTEGER,
    "dns_lookup_ms"    INTEGER,
    "tcp_connect_ms"   INTEGER,
    "tls_handshake_ms" INTEGER,
    "ttfb_ms"          INTEGER,
    "error_code"       TEXT,
    "error_message"    TEXT,
    "resolved_address" TEXT,
    "cert_expires_at"  TIMESTAMPTZ(3),
    "region"           TEXT NOT NULL DEFAULT 'local',
    CONSTRAINT "mon_probe_result_pkey" PRIMARY KEY ("time", "id")
) PARTITION BY RANGE ("time");

-- 父表上的索引会自动传播到所有子分区
CREATE INDEX "mon_probe_result_target_id_time_idx"
    ON "mon_probe_result" ("target_id", "time" DESC);
CREATE INDEX "mon_probe_result_organization_id_time_idx"
    ON "mon_probe_result" ("organization_id", "time" DESC);

-- 2) 自动按月建分区 ------------------------------------------------------------

CREATE OR REPLACE FUNCTION pulse_create_monthly_partition(target_time TIMESTAMPTZ)
RETURNS TEXT
LANGUAGE plpgsql
AS $$
DECLARE
    partition_name TEXT;
    month_start    TIMESTAMPTZ;
    next_start     TIMESTAMPTZ;
BEGIN
    month_start := date_trunc('month', target_time);
    next_start  := month_start + INTERVAL '1 month';
    partition_name := 'mon_probe_result_' || to_char(month_start, 'YYYY_MM');

    IF EXISTS (
        SELECT 1 FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = current_schema() AND c.relname = partition_name
    ) THEN
        RETURN partition_name;
    END IF;

    EXECUTE format(
        'CREATE TABLE IF NOT EXISTS %I PARTITION OF mon_probe_result FOR VALUES FROM (%L) TO (%L)',
        partition_name, month_start, next_start
    );

    RETURN partition_name;
END;
$$;

CREATE OR REPLACE FUNCTION pulse_probe_result_partition_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    PERFORM pulse_create_monthly_partition(NEW."time");
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_probe_result_partition
    BEFORE INSERT ON mon_probe_result
    FOR EACH ROW
    EXECUTE FUNCTION pulse_probe_result_partition_trigger();

-- 3) 预建当月与下月分区 ---------------------------------------------------------

SELECT pulse_create_monthly_partition(date_trunc('month', now()));
SELECT pulse_create_monthly_partition(date_trunc('month', now() + INTERVAL '1 month'));

-- 4) 保留期：删除指定月份之前的分区（建议由 worker/调度每月调用一次） -----------
-- 例：仅保留最近 6 个月
-- SELECT pulse_drop_partitions_before(date_trunc('month', now() - INTERVAL '6 months'));

CREATE OR REPLACE FUNCTION pulse_drop_partitions_before(before_time TIMESTAMPTZ)
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
    rec            RECORD;
    dropped_count  INTEGER := 0;
    month_start    TIMESTAMPTZ;
BEGIN
    -- 分区命名固定为 mon_probe_result_YYYY_MM，直接从名字解析月份，
    -- 上界 = 该月 1 号 + 1 month；上界 <= before_time 即可整分区删除。
    FOR rec IN
        SELECT c.relname AS name,
               substring(c.relname from '^mon_probe_result_(\d{4}_\d{2})$') AS ym
        FROM pg_class c
        JOIN pg_inherits i ON i.inhrelid = c.oid
        JOIN pg_class p ON p.oid = i.inhparent
        WHERE p.relname = 'mon_probe_result'
    LOOP
        CONTINUE WHEN rec.ym IS NULL;

        month_start := to_date(rec.ym, 'YYYY_MM')::TIMESTAMPTZ;

        IF month_start + INTERVAL '1 month' <= before_time THEN
            EXECUTE format('DROP TABLE %I', rec.name);
            dropped_count := dropped_count + 1;
        END IF;
    END LOOP;

    RETURN dropped_count;
END;
$$;
