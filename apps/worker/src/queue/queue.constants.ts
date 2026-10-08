/** 探测队列名：API 与 worker 共享的唯一契约点。 */
export const PROBE_QUEUE = 'pulse:probes';

/** 队列全量校正 repeatable jobs 的间隔（毫秒）。 */
export const SCHEDULER_RESYNC_INTERVAL_MS = 60_000;

/** 单进程探测并发上限；多区域/多进程水平扩展时按 worker 副本数下调。 */
export const PROBE_CONCURRENCY = Number(process.env.PROBE_CONCURRENCY ?? 20);

/**
 * 从 REDIS_URL 解析 BullMQ/ioredis 连接项。
 * BullMQ 要求 maxRetriesPerRequest 为 null，否则阻塞命令会抛异常。
 */
export function redisConnection() {
  const raw = process.env.REDIS_URL ?? 'redis://localhost:6379';
  const u = new URL(raw);
  return {
    host: u.hostname,
    port: u.port ? Number(u.port) : 6379,
    password: u.password || undefined,
    maxRetriesPerRequest: null,
  } as const;
}
