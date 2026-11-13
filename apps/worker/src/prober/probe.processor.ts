const {reveal}=require('../../../../packages/target-secrets');
import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { Worker, Job } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { probeConcurrency, PROBE_QUEUE, redisConnection } from '../queue/queue.constants';
import { probeHttp } from './http.prober';
import { probeTcp } from './tcp.prober';
import { probeDns } from './dns.prober';
import { probeTls } from './tls.prober';
import { AlertEvaluatorService } from '../alerting/alert-evaluator.service';
import type { ProbeOutcome, ProbeTargetSpec } from './prober.types';

export interface ProbeJobData {
  targetId: string;
}

const PROBERS: Record<ProbeTargetSpec['type'], (t: ProbeTargetSpec) => Promise<ProbeOutcome>> = {
  HTTP: probeHttp,
  TCP: probeTcp,
  DNS: probeDns,
  TLS: probeTls,
};

@Injectable()
export class ProbeProcessor implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(ProbeProcessor.name);
  private worker?: Worker<ProbeJobData>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly alerts: AlertEvaluatorService,
  ) {}

  onApplicationBootstrap() {
    this.worker = new Worker<ProbeJobData>(
      PROBE_QUEUE,
      (job) => this.handle(job),
      { connection: redisConnection(), concurrency: probeConcurrency() },
    );
    this.worker.on('error', err=>this.logger.error(`WORKER_ERROR: ${err.message}`));
    this.worker.on('failed', (job, err) => {
      this.logger.error(`probe job failed target=${job?.data?.targetId}: ${err.message}`);
    });
    this.logger.log(`ProbeProcessor started (concurrency=${probeConcurrency()})`);
  }

  async onApplicationShutdown() {
    await this.worker?.close();
  }

  private async handle(job: Job<ProbeJobData>): Promise<void> {
    const { targetId } = job.data;

    // 1) 短事务读取目标规格 + 维护窗口（RLS probe_maintenance 旁路）
    const ctx = await this.loadTargetContext(targetId);
    if (!ctx) {
      this.logger.warn(`target ${targetId} vanished, skipping`);
      return;
    }
    if (ctx.spec.status !== 'ACTIVE') {
      return;
    }

    // 2) 事务外执行探测——网络长尾延迟绝不能占用数据库连接
    const sampledAt=new Date();
    const prober = PROBERS[ctx.spec.type];
    const outcome = await prober(ctx.spec as ProbeTargetSpec);

    // 3) 短事务写入时序结果 + 刷新 target 最近状态缓存
    const persisted = await this.persist(ctx.spec.organizationId, targetId, outcome, sampledAt, ctx.inMaintenance);
    if (!persisted || ctx.inMaintenance) return;

    // 4) 规则评估（内部自带异常兜底，失败不影响探测主链路）
    await this.alerts.evaluateOutcome(targetId, ctx.spec.organizationId, outcome);
  }

  private async loadTargetContext(targetId: string) {
    return this.prisma.withProbeMaintenance(async (tx) => {
      const spec = await tx.monitorTarget.findUnique({
        where: { id: targetId },
        select: {
          id: true, type: true, endpoint: true, method: true, headers: true, body: true,
          followRedirects: true, timeoutMs: true, expectedStatuses: true, expectedText: true,
          status: true, organizationId: true,
        },
      });
      if (!spec) return null;

      const now = new Date();
      const window = await tx.maintenanceWindow.findFirst({
        where: {
          organizationId: spec.organizationId,
          startsAt: { lte: now },
          endsAt: { gte: now },
          OR: [{ targetId }, { targetId: null }],
        },
        select: { id: true },
      });

      return { spec:reveal(spec), inMaintenance: window !== null };
    });
  }

  private async persist(organizationId: string, targetId: string, o: ProbeOutcome, at = new Date(), maintenance = false): Promise<boolean> {
    return this.prisma.withProbeMaintenance(async (tx) => {
      // Recheck after network I/O: a paused/deleted target must not be resurrected.
      const changed = await tx.monitorTarget.updateMany({
        where: { id: targetId, organizationId, status: 'ACTIVE', OR:[{lastCheckedAt:null},{lastCheckedAt:{lt:at}}] },
        data: { lastCheckedAt: at, lastStatus: o.status, lastLatencyMs: o.latencyMs, lastError: o.errorCode },
      });
      if (changed.count !== 1) return false;
      await tx.probeResult.create({
        data: {
          time: at,
          maintenance,
          organizationId,
          targetId,
          ok: o.ok,
          status: o.status,
          httpStatus: o.httpStatus ?? undefined,
          latencyMs: o.latencyMs ?? undefined,
          dnsLookupMs: o.dnsLookupMs ?? undefined,
          tcpConnectMs: o.tcpConnectMs ?? undefined,
          tlsHandshakeMs: o.tlsHandshakeMs ?? undefined,
          ttfbMs: o.ttfbMs ?? undefined,
          errorCode: o.errorCode ?? undefined,
          errorMessage: o.errorMessage ?? undefined,
          resolvedAddress: o.resolvedAddress ?? undefined,
          certExpiresAt: o.certExpiresAt ?? undefined,
          region: process.env.PROBE_REGION ?? 'local',
        },
      });
      return true;
    });
  }
}
