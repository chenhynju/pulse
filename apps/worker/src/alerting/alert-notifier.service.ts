import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * 告警渠道投递器（P1：fire-and-forget 直投 + 日志留痕）。
 *
 * SLACK / WEBHOOK 用 fetch POST（5s 超时），EMAIL 暂只记日志。
 * 可靠投递（Outbox 消费 + 重试退避）留到后续轮次，接口签名保持不变。
 */
@Injectable()
export class AlertNotifierService {
  private readonly logger = new Logger(AlertNotifierService.name);

  constructor(private readonly prisma: PrismaService) {}

  async dispatch(organizationId: string, message: {
    title: string;
    detail: string;
    targetName: string;
    endpoint: string;
    ruleType: string;
    severity: 'CRITICAL' | 'WARNING';
    state: 'FIRING' | 'RESOLVED';
  }): Promise<void> {
    let channels: { id: string; type: string; name: string; config: unknown }[] = [];
    try {
      channels = await this.prisma.withProbeMaintenance((tx) =>
        tx.alertChannel.findMany({
          where: { organizationId, enabled: true },
          select: { id: true, type: true, name: true, config: true },
        }),
      );
    } catch (err) {
      this.logger.error(`load alert channels failed: ${(err as Error).message}`);
      return;
    }

    await Promise.allSettled(channels.map((ch) => this.send(ch, message)));
  }

  private async send(
    channel: { id: string; type: string; name: string; config: unknown },
    message: { title: string; detail: string },
  ): Promise<void> {
    const cfg = (channel.config ?? {}) as Record<string, unknown>;
    try {
      switch (channel.type) {
        case 'SLACK': {
          const webhookUrl = cfg.webhookUrl;
          if (typeof webhookUrl !== 'string') throw new Error('missing config.webhookUrl');
          await this.post(webhookUrl, {
            text: `*${message.title}*\n${message.detail}`,
          });
          break;
        }
        case 'WEBHOOK': {
          const url = cfg.url;
          if (typeof url !== 'string') throw new Error('missing config.url');
          // TODO(security): config.secret 的 HMAC 签名随 KMS 改造一起落地
          await this.post(url, message);
          break;
        }
        case 'EMAIL': {
          this.logger.log(`[email:${cfg.to ? JSON.stringify(cfg.to) : 'unset'}] ${message.title} — ${message.detail}`);
          break;
        }
        default:
          this.logger.warn(`unknown channel type=${channel.type} name=${channel.name}`);
      }
    } catch (err) {
      this.logger.error(`notify channel=${channel.name} type=${channel.type} failed: ${(err as Error).message}`);
    }
  }

  private async post(url: string, body: unknown): Promise<void> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } finally {
      clearTimeout(timer);
    }
  }
}
