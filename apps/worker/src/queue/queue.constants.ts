/** 探测队列名：API 与 worker 共享的唯一契约点。 */
export const PROBE_QUEUE = 'pulse-probes';

/** 队列全量校正 repeatable jobs 的间隔（毫秒）。 */
export const SCHEDULER_RESYNC_INTERVAL_MS = 60_000;

/** 单进程探测并发上限；多区域/多进程水平扩展时按 worker 副本数下调。 */
export function probeConcurrency(): number {
  const value = Number(process.env.PROBE_CONCURRENCY ?? 20);
  if (!Number.isInteger(value) || value < 1 || value > 1000) throw new Error('PROBE_CONCURRENCY must be an integer between 1 and 1000');
  return value;
}

/**
 * 从 REDIS_URL 解析 BullMQ/ioredis 连接项。
 * BullMQ 要求 maxRetriesPerRequest 为 null，否则阻塞命令会抛异常。
 */
export function redisConnection() {
  const raw = process.env.REDIS_URL ?? 'redis://localhost:6379';
  const u = new URL(raw);
  return {
    host: u.hostname.replace(/^\[|\]$/g,''),
    port: u.port ? Number(u.port) : 6379,
    username: u.username ? decodeURIComponent(u.username) : undefined,
    password: u.password ? decodeURIComponent(u.password) : undefined,
    db: u.pathname.length > 1 ? Number(u.pathname.slice(1)) : 0,
    ...(u.protocol === 'rediss:' ? { tls: {} } : {}),
    maxRetriesPerRequest: null,
  } as const;
}
