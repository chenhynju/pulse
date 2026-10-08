import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { ProbeOutcome } from '../prober/prober.types';

/**
 * 规则评估器（P1 骨架）。
 *
 * 下一轮职责：
 *  1. 每次 probe 落库后评估 target 绑定的 AlertRule：
 *     - FAILURE_CONSECUTIVE：滚动窗口内连续 DOWN 次数 ≥ consecutive
 *     - LATENCY_P95：windowMin 内 p95 latency > threshold(ms)
 *     - UPTIME_PERCENT：windowMin 内可用率 < threshold(万分比)
 *     - STATUS_CHANGE：窗口内 UP/DOWN 翻转 ≥ consecutive（flapping）
 *     - CERT_EXPIRY：证书剩余天数 ≤ threshold
 *  2. 命中后按 dedupeKey=org|rule|target upsert AlertEvent（FIRING），
 *     cooldownMin 内不重复投递；恢复时写 RESOLVED + Incident.resolvedAt。
 *  3. 生命周期联动：首次 FIRING 创建 Incident(INVESTIGATING)，RESOLVED 关单；
 *     通知投递走 Outbox（复用脚手架 sys_outbox），渠道 Slack/Email/Webhook。
 *
 * 骨架阶段不接入 ProbeProcessor，避免空评估产生无意义事务。
 */
@Injectable()
export class AlertEvaluatorService {
  private readonly logger = new Logger(AlertEvaluatorService.name);

  constructor(private readonly prisma: PrismaService) {}

  async evaluateOutcome(_targetId: string, _organizationId: string, _outcome: ProbeOutcome): Promise<void> {
    this.logger.debug('alert evaluation not implemented yet (P1)');
  }
}
