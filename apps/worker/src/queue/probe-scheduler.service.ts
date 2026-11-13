import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { Queue, RepeatOptions } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import {
  PROBE_QUEUE,
  SCHEDULER_RESYNC_INTERVAL_MS,
  redisConnection,
} from './queue.constants';
import type { ProbeJobData } from '../prober/probe.processor';

interface ActiveTargetRow {
  id: string;
  intervalSec: number;
}

/**
 * 每个 ACTIVE target 对应一个 BullMQ repeatable job（name = targetId）。
 * 周期性全量校正队列状态与数据库的差异：新建目标 / 间隔变更 / 暂停或删除。
 * API 侧后续可改为在 target CUD 时向 scheduler 队列发同步指令，去掉轮询。
 */
@Injectable()
export class ProbeSchedulerService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(ProbeSchedulerService.name);
  private queue?: Queue<ProbeJobData>;
  private timer?: NodeJS.Timeout;
  private syncing?: Promise<void>;

  constructor(private readonly prisma: PrismaService) {}

  onApplicationBootstrap() {
    this.queue = new Queue<ProbeJobData>(PROBE_QUEUE, { connection: redisConnection() });
    this.queue.on('error',err=>this.logger.error(`QUEUE_ERROR: ${err.message}`));
    this.timer = setInterval(() => {
      this.sync().catch((err) => this.logger.error(`scheduler sync failed: ${err.message}`));
    }, SCHEDULER_RESYNC_INTERVAL_MS);
    // 启动后立即校正一次，不必等首个轮询周期
    void this.sync().catch((err) => this.logger.error(`scheduler startup sync failed: ${err.message}`));
  }

  async onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
    await this.syncing;
    await this.queue?.close();
  }

  sync(): Promise<void> {
    if (!this.syncing) this.syncing = this.syncOnce().finally(() => { this.syncing = undefined; });
    return this.syncing;
  }

  private async syncOnce(): Promise<void> {
    if (!this.queue) return;

    const targets = await this.prisma.withProbeMaintenance((tx) =>
      tx.monitorTarget.findMany({
        where: { status: 'ACTIVE' },
        select: { id: true, intervalSec: true },
      }),
    );

    await this.prisma.preparePartitions();
    const client=await this.queue.client;
    await client.set('pulse:worker:heartbeat',new Date().toISOString(),{EX:120});
    const jobs = await this.queue.getRepeatableJobs();
    const byName = new Map(jobs.map((j) => [j.name, j]));
    const desired = new Map(targets.map((t) => [t.id, t]));

    let added = 0;
    let updated = 0;
    let removed = 0;

    // 新增 / 间隔变更
    for (const t of targets) {
      const every = Math.max(5, t.intervalSec) * 1000;
      const existing = byName.get(t.id);
      if (!existing) {
        await this.addRepeat(t, every, true);
        added += 1;
      } else if (Number(existing.every) !== every) {
        await this.queue.removeRepeatableByKey(existing.key);
        await this.addRepeat(t, every, true);
        updated += 1;
      } else {
        // Re-adding the same repeat definition is idempotent and repairs a missing next iteration.
        await this.addRepeat(t,every);
      }
    }

    // 已暂停/删除的 target：移除遗留 repeatable job
    for (const j of jobs) {
      if (!desired.has(j.name)) {
        await this.queue.removeRepeatableByKey(j.key);
        removed += 1;
      }
    }

    if (added || updated || removed) {
      this.logger.log(`repeatable jobs synced (+${added} ~${updated} -${removed}), active=${targets.length}`);
    }
  }

  private addRepeat(t: ActiveTargetRow, every: number, immediately = false) {
    return this.queue!.add(
      t.id,
      { targetId: t.id },
      {
        repeat: { every, jobId: t.id, immediately } as RepeatOptions,
        // 调度重启时避免错过窗口立刻打出一波惊群
        lifo: false,
        attempts: 3,
        backoff: {type:'exponential',delay:1000},
        removeOnComplete: true,
        removeOnFail: { count: 100 },
      },
    );
  }
}
