import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '../generated/prisma';

// 事务内可用的 Prisma 客户端（单连接，保证 SET LOCAL 生效）
export type TxClient = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

/**
 * Worker 专用 PrismaService。
 *
 * 关键：worker 跨租户扫描 targets 并写 probe 结果，必须使用 RLS 维护上下文
 * app.probe_maintenance=on（对应 deploy 侧 enable-rls.ts 的 mon_* 策略）。
 * 该旁路仅在短事务内以 SET LOCAL 生效，事务结束即清除，fail-closed。
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  private partitionTimer?: NodeJS.Timeout;

  async onModuleInit() {
    if(!/^[0-9a-f]{64}$/i.test(process.env.TARGET_SECRET_KEY??'')) throw new Error('TARGET_SECRET_KEY must be a shared 32-byte hex key');
    await this.$connect();
    await this.$queryRaw`SELECT pulse_assert_runtime_security()::text`;
    await this.$queryRaw`SELECT id FROM mon_target LIMIT 0`;
    await this.preparePartitions();
    this.partitionTimer=setInterval(()=>void this.preparePartitions().catch(e=>this.logger.error(`PARTITION_MAINTENANCE_FAILED: ${e.message}`)), 3600_000);
    this.logger.log('Prisma connected (worker)');
  }

  async preparePartitions() { await this.$queryRaw`SELECT pulse_prepare_partitions()::text`; }

  async onModuleDestroy() {
    if(this.partitionTimer) clearInterval(this.partitionTimer);
    await this.$disconnect();
  }

  /**
   * 探测维护上下文：跨组织读取 mon_target、写入 mon_probe_result/mon_incident。
   * 仅用于 worker 探测流水线，禁止用于任何用户请求路径。
   */
  async withProbeMaintenance<T>(fn: (tx: TxClient) => Promise<T>): Promise<T> {
    return this.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.probe_maintenance', 'on', true)`;
        return fn(tx);
      },
      { timeout: 30000, maxWait: 10000 },
    );
  }
}
