import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AlertNotifierService } from './alert-notifier.service';
import type { ProbeOutcome } from '../prober/prober.types';

interface RuleRow {
  id: string;
  organizationId: string;
  targetId: string;
  type: 'FAILURE_CONSECUTIVE' | 'LATENCY_P95' | 'UPTIME_PERCENT' | 'STATUS_CHANGE' | 'CERT_EXPIRY';
  threshold: number | null;
  windowMin: number | null;
  consecutive: number | null;
  cooldownMin: number;
}

type Verdict = 'FIRE' | 'RESOLVE' | null;

const SEVERITY: Record<RuleRow['type'], 'CRITICAL' | 'WARNING'> = {
  FAILURE_CONSECUTIVE: 'CRITICAL',
  CERT_EXPIRY: 'CRITICAL',
  LATENCY_P95: 'WARNING',
  UPTIME_PERCENT: 'WARNING',
  STATUS_CHANGE: 'WARNING',
};

/**
 * 规则评估器：probe 落库后逐条评估 target 的启用规则。
 *
 * 命中/恢复语义：
 *   FAILURE_CONSECUTIVE  连续 consecutive 次 DOWN → FIRE；最新一次 UP → RESOLVE
 *   LATENCY_P95          windowMin 内 p95 > threshold(ms) → FIRE；p95 回落 → RESOLVE
 *   UPTIME_PERCENT       windowMin 内可用率(万分比) < threshold → FIRE；回升 → RESOLVE
 *   STATUS_CHANGE        windowMin 内 UP/DOWN 翻转 ≥ consecutive → FIRE；翻转回落 → RESOLVE
 *   CERT_EXPIRY          证书剩余天数 ≤ threshold → FIRE；续期后剩余天数 > threshold → RESOLVE
 *
 * 生命周期：
 *   FIRE   → 按 dedupeKey=org|rule|target upsert AlertEvent(FIRING)，首次/重燃时
 *            联动 Incident（无未关单则建 INVESTIGATING）并投递渠道；
 *            cooldownMin 内 RESOLVED→FIRING 的重燃被抑制，纯 FIRING 期间静默。
 *   RESOLVE→ AlertEvent 置 RESOLVED；该 target 无其他 FIRING 时关闭 Incident。
 *
 * 评估链路自带异常兜底：任何失败只记日志，不影响探测主链路。
 */
@Injectable()
export class AlertEvaluatorService {
  private readonly logger = new Logger(AlertEvaluatorService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifier: AlertNotifierService,
  ) {}

  async evaluateOutcome(targetId: string, organizationId: string, outcome: ProbeOutcome): Promise<void> {
    try {
      const [rules, target] = await this.prisma.withProbeMaintenance((tx) =>
        Promise.all([
          tx.alertRule.findMany({
            where: { targetId, organizationId, enabled: true },
            select: {
              id: true, organizationId: true, targetId: true, type: true,
              threshold: true, windowMin: true, consecutive: true, cooldownMin: true,
            },
          }),
          tx.monitorTarget.findUnique({
            where: { id: targetId },
            select: { name: true, endpoint: true },
          }),
        ]),
      );
      if (!target) return;

      for (const rule of rules) {
        const verdict = await this.assess(rule as RuleRow, targetId, outcome);
        if (verdict === 'FIRE') {
          await this.fire(rule as RuleRow, target, outcome);
        } else if (verdict === 'RESOLVE') {
          await this.resolve(rule as RuleRow, target, outcome);
        }
      }
    } catch (err) {
      this.logger.error(`alert evaluation failed target=${targetId}: ${(err as Error).message}`);
    }
  }

  // ---------- 规则判定（只读，独立短事务） ----------

  private async assess(rule: RuleRow, targetId: string, outcome: ProbeOutcome): Promise<Verdict> {
    return this.prisma.withProbeMaintenance(async (tx) => {
      switch (rule.type) {
        case 'FAILURE_CONSECUTIVE': {
          const n = Math.max(1, rule.consecutive ?? 3);
          const recent = await tx.probeResult.findMany({
            where: { targetId, organizationId: rule.organizationId, maintenance:false, time:{gte:new Date(Date.now()-(rule.windowMin??5)*60_000)} },
            orderBy: { time: 'desc' },
            take: n,
            select: { ok: true },
          });
          if (recent.length < n) return null;
          if (recent.every((r) => !r.ok)) return 'FIRE';
          return outcome.ok ? 'RESOLVE' : null;
        }
        case 'LATENCY_P95': {
          const threshold = rule.threshold;
          if (threshold == null || outcome.latencyMs == null) return null;
          const win = new Date(Date.now() - (rule.windowMin ?? 5) * 60_000);
          const rows = await tx.probeResult.findMany({
            where: { targetId, organizationId: rule.organizationId, maintenance:false, time: { gte: win }, latencyMs: { not: null } },
            orderBy: { time: 'desc' },
            take: 500,
            select: { latencyMs: true },
          });
          if (rows.length === 0) return null;
          const p95 = percentile(rows.map((r) => r.latencyMs as number), 0.95);
          return p95 > threshold ? 'FIRE' : 'RESOLVE';
        }
        case 'UPTIME_PERCENT': {
          const threshold = rule.threshold ?? 9900;
          const win = new Date(Date.now() - (rule.windowMin ?? 5) * 60_000);
          const rows = await tx.probeResult.findMany({
            where: { targetId, organizationId: rule.organizationId, maintenance:false, time: { gte: win } },
            orderBy: { time: 'desc' },
            take: 1000,
            select: { ok: true },
          });
          if (rows.length === 0) return null;
          const bps = Math.round((rows.filter((r) => r.ok).length / rows.length) * 10_000);
          return bps < threshold ? 'FIRE' : 'RESOLVE';
        }
        case 'STATUS_CHANGE': {
          const n = Math.max(2, rule.consecutive ?? 4);
          const win = new Date(Date.now() - (rule.windowMin ?? 10) * 60_000);
          const rows = await tx.probeResult.findMany({
            where: { targetId, organizationId: rule.organizationId, maintenance:false, time: { gte: win } },
            orderBy: { time: 'desc' },
            take: 60,
            select: { status: true },
          });
          if (rows.length < 2) return null;
          let flips = 0;
          for (let i = 1; i < rows.length; i += 1) {
            if (rows[i].status !== rows[i - 1].status) flips += 1;
          }
          return flips >= n ? 'FIRE' : 'RESOLVE';
        }
        case 'CERT_EXPIRY': {
          const thresholdDays = rule.threshold ?? 14;
          const expiresAt = outcome.certExpiresAt ?? (await this.latestCertExpiry(tx, targetId));
          if (!expiresAt) return null;
          const daysLeft = (expiresAt.getTime() - Date.now()) / 86_400_000;
          return daysLeft <= thresholdDays ? 'FIRE' : 'RESOLVE';
        }
        default:
          return null;
      }
    });
  }

  private async latestCertExpiry(
    tx: Parameters<Parameters<PrismaService['$transaction']>[0]>[0],
    targetId: string,
  ): Promise<Date | null> {
    // HTTP 探测暂不能提取证书，TLS 类型写 cert_expires_at；回看最近 24h 一条
    const since = new Date(Date.now() - 24 * 3600_000);
    const row = await tx.probeResult.findFirst({
      where: { targetId, certExpiresAt: { not: null }, time: { gte: since } },
      orderBy: { time: 'desc' },
      select: { certExpiresAt: true },
    });
    return row?.certExpiresAt ?? null;
  }

  // ---------- 事件与故障单（写，独立短事务） ----------

  private async fire(
    rule: RuleRow,
    target: { name: string; endpoint: string },
    outcome: ProbeOutcome,
  ): Promise<void> {
    const dedupeKey = `${rule.organizationId}|${rule.id}|${rule.targetId}`;
    const severity = SEVERITY[rule.type];
    const payload = this.buildPayload(rule, target, outcome);

    const { notified, event } = await this.prisma.withProbeMaintenance(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${rule.organizationId + ':' + rule.targetId}, 0))`;
      const existing = await tx.alertEvent.findUnique({ where: { dedupeKey } });
      const now = new Date();

      if (!existing) {
        const incident = await this.ensureIncident(tx, rule, target, severity, outcome);
        const created = await tx.alertEvent.create({
          data: {
            organizationId: rule.organizationId,
            ruleId: rule.id,
            targetId: rule.targetId,
            incidentId: incident?.id ?? null,
            dedupeKey,
            status: 'FIRING',
            firedAt: now,
            payload,
          },
        });
        await this.notifier.enqueue(tx,rule.organizationId,{title:`[${severity}] ${target.name} FIRING`,detail:`incident=${created.incidentId}`,targetName:target.name,ruleType:rule.type,severity,state:'FIRING'});
        return { notified: true, event: created };
      }

      if (existing.status === 'FIRING') {
        // 告警持续中：仅刷新 payload，不重复投递
        const updated = await tx.alertEvent.update({
          where: { id: existing.id },
          data: { payload },
        });
        return { notified: false, event: updated };
      }

      // RESOLVED → 重燃：受 cooldown 抑制
      const cooldownMs = rule.cooldownMin * 60_000;
      if (existing.resolvedAt && Date.now() - existing.resolvedAt.getTime() < cooldownMs) {
        this.logger.debug(`alert re-fire suppressed by cooldown dedupeKey=${dedupeKey}`);
        return { notified: false, event: existing };
      }

      const incident = await this.ensureIncident(tx, rule, target, severity, outcome);
      const reopened = await tx.alertEvent.update({
        where: { id: existing.id },
        data: {
          status: 'FIRING',
          firedAt: now,
          resolvedAt: null,
          incidentId: incident?.id ?? existing.incidentId,
          payload,
        },
      });
      await this.notifier.enqueue(tx,rule.organizationId,{title:`[${severity}] ${target.name} FIRING`,detail:`incident=${reopened.incidentId}`,targetName:target.name,ruleType:rule.type,severity,state:'FIRING'});
      return { notified: true, event: reopened };
    });

  }

  private async resolve(
    rule: RuleRow,
    target: { name: string; endpoint: string },
    outcome: ProbeOutcome,
  ): Promise<void> {
    const dedupeKey = `${rule.organizationId}|${rule.id}|${rule.targetId}`;

    const resolved = await this.prisma.withProbeMaintenance(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${rule.organizationId + ':' + rule.targetId}, 0))`;
      const event = await tx.alertEvent.findUnique({ where: { dedupeKey } });
      if (!event || event.status !== 'FIRING') return false;

      await tx.alertEvent.update({
        where: { id: event.id },
        data: { status: 'RESOLVED', resolvedAt: new Date(), payload: this.buildPayload(rule, target, outcome) },
      });

      // 该 target 已无任何 FIRING 告警 → 自动关单
      const firingLeft = await tx.alertEvent.count({ where: { targetId: rule.targetId, organizationId: rule.organizationId, status: 'FIRING' } });
      if (firingLeft === 0) {
        const incident = await tx.incident.findFirst({
          where: { targetId: rule.targetId, organizationId: rule.organizationId, status: { not: 'RESOLVED' } },
          orderBy: { startedAt: 'desc' },
          select: { id: true, status: true },
        });
        if (incident) {
          const now = new Date();
          await tx.incident.update({
            where: { id: incident.id },
            data: { status: 'RESOLVED', resolvedAt: now },
          });
          await tx.incidentUpdate.create({
            data: {
              organizationId: rule.organizationId,
              incidentId: incident.id,
              status: 'RESOLVED',
              message: `Auto-resolved by rule "${rule.id}" (${rule.type}): probe back to UP`,
            },
          });
        }
      }
      await this.notifier.enqueue(tx,rule.organizationId,{title:`[RESOLVED] ${target.name}`,detail:`latest latency=${outcome.latencyMs ?? '-'}ms`,targetName:target.name,ruleType:rule.type,severity:SEVERITY[rule.type],state:'RESOLVED'});
      return true;
    });

  }

  /** 找未关单 incident，无则创建 INVESTIGATING 并写一条系统 update。 */
  private async ensureIncident(
    tx: Parameters<Parameters<PrismaService['$transaction']>[0]>[0],
    rule: RuleRow,
    target: { name: string; endpoint: string },
    severity: 'CRITICAL' | 'WARNING',
    outcome: ProbeOutcome,
  ) {
    const open = await tx.incident.findFirst({
      where: { targetId: rule.targetId, organizationId: rule.organizationId, status: { not: 'RESOLVED' } },
      orderBy: { startedAt: 'desc' },
      select: { id: true },
    });
    if (open) return open;

    const created = await tx.incident.create({
      data: {
        organizationId: rule.organizationId,
        targetId: rule.targetId,
        status: 'INVESTIGATING',
        severity,
        triggerRuleId: rule.id,
        rootCause: outcome.errorCode ?? null,
      },
    });
    await tx.incidentUpdate.create({
      data: {
        organizationId: rule.organizationId,
        incidentId: created.id,
        status: 'INVESTIGATING',
        message: `Alert "${rule.type}" fired for ${target.name} (${target.endpoint}): ${
          outcome.errorCode ?? outcome.status
        }`,
      },
    });
    return created;
  }

  private buildPayload(
    rule: RuleRow,
    target: { name: string; endpoint: string },
    outcome: ProbeOutcome,
  ) {
    return {
      targetName: target.name,
      endpoint: target.endpoint,
      ruleType: rule.type,
      threshold: rule.threshold,
      windowMin: rule.windowMin,
      consecutive: rule.consecutive,
      latest: {
        status: outcome.status,
        latencyMs: outcome.latencyMs,
        httpStatus: outcome.httpStatus,
        errorCode: outcome.errorCode,
        errorMessage: outcome.errorMessage,
        certExpiresAt: outcome.certExpiresAt?.toISOString() ?? null,
      },
    };
  }
}

function percentile(values: number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.max(0, Math.ceil(q * sorted.length) - 1);
  return sorted[idx];
}
