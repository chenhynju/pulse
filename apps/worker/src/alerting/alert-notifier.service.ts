import { randomUUID, createHmac } from 'node:crypto';
import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
const {open}=require('../../../../packages/target-secrets');

/**
 * Persistent at-least-once delivery with leases and bounded retry.
 */
@Injectable()
export class AlertNotifierService implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer?:NodeJS.Timeout;
  private processing?:Promise<void>;
  private readonly logger = new Logger(AlertNotifierService.name);

  constructor(private readonly prisma: PrismaService) {}

  onApplicationBootstrap() {
    this.timer=setInterval(()=> {
      if(!this.processing) this.processing=this.processNext().catch(e=>this.logger.error(`DELIVERY_WORKER_ERROR: ${e.message}`)).finally(()=>{this.processing=undefined;});
    },2000);
  }
  async onApplicationShutdown() {if(this.timer)clearInterval(this.timer);await this.processing;}

  /** Insert delivery intents in the same transaction as the alert transition. */
  async enqueue(tx: any, organizationId:string, message:unknown):Promise<void> {
    const prefix=randomUUID();
    await tx.$executeRaw`INSERT INTO mon_notification_delivery(id,organization_id,channel_id,payload)
      SELECT ${prefix}||':'||id,organization_id,id,${JSON.stringify(message)}::jsonb
      FROM mon_alert_channel WHERE organization_id=${organizationId} AND enabled=true`;
  }

  async processNext():Promise<void> {
    await this.prisma.withProbeMaintenance(tx=>tx.$executeRaw`UPDATE mon_notification_delivery SET status='FAILED',lease_until=NULL,last_error='delivery retry budget exhausted' WHERE attempts>=5 AND ((status='SENDING' AND lease_until<now()) OR status IN ('PENDING','RETRY'))`);
    const rows=await this.prisma.withProbeMaintenance(tx=>tx.$queryRaw<any[]>`
      UPDATE mon_notification_delivery SET status='SENDING',attempts=attempts+1,lease_until=now()+interval '30 seconds'
      WHERE id=(SELECT id FROM mon_notification_delivery
       WHERE attempts<5 AND ((status IN ('PENDING','RETRY') AND due_at<=now()) OR (status='SENDING' AND lease_until<now()))
       ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1)
      RETURNING id,organization_id,channel_id,payload,attempts`);
    const delivery=rows[0];if(!delivery)return;
    const channel=await this.prisma.withProbeMaintenance(tx=>tx.alertChannel.findFirst({where:{id:delivery.channel_id,organizationId:delivery.organization_id,enabled:true}}));
    let status='DELIVERED',error:string|null=null;
    try {
      if(!channel) status='SKIPPED';
      else if(channel.type==='EMAIL'&&(process.env.EMAIL_DELIVERY_ENABLED!=='true'||!process.env.RESEND_API_KEY||!process.env.EMAIL_FROM)) {status='UNSUPPORTED';error='EMAIL delivery is disabled or provider credentials are missing';}
      else await this.send(channel,{...delivery.payload,deliveryId:delivery.id});
    } catch(e) {status=delivery.attempts>=5?'FAILED':'RETRY';error=(e as Error).message.slice(0,200);}
    const delay=Math.min(300,2**delivery.attempts);
    await this.prisma.withProbeMaintenance(tx=>tx.$executeRaw`
      UPDATE mon_notification_delivery SET status=${status},last_error=${error},lease_until=NULL,
       due_at=now()+make_interval(secs=>${delay}::double precision),delivered_at=CASE WHEN ${status}='DELIVERED' THEN now() ELSE NULL END
      WHERE id=${delivery.id} AND status='SENDING' AND attempts=${delivery.attempts}`);
  }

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

    await Promise.allSettled(channels.map(async ch=> {
      for(let attempt=1;attempt<=3;attempt++) {
        try { await this.send(ch,message); return; }
        catch(e) { if(attempt===3) this.logger.error(`NOTIFICATION_FAILED channel=${ch.id} attempts=3`); else await new Promise(r=>setTimeout(r,attempt*250)); }
      }
    }));
  }

  private async send(
    channel: { id: string; type: string; name: string; config: unknown },
    message: { title: string; detail: string },
  ): Promise<void> {
    const cfg = (open(channel.config) ?? {}) as Record<string, unknown>;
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
          await this.post(url, message,typeof cfg.secret==='string'?cfg.secret:undefined);
          break;
        }
        case 'EMAIL': {
          if(process.env.EMAIL_DELIVERY_ENABLED!=='true'||!process.env.RESEND_API_KEY||!process.env.EMAIL_FROM)throw new Error('EMAIL delivery not configured');
          if(!Array.isArray(cfg.to)||!cfg.to.length)throw new Error('EMAIL recipients missing');
          const deliveryId=(message as {deliveryId?:string}).deliveryId;
          const result=await fetch('https://api.resend.com/emails',{
            method:'POST',headers:{authorization:`Bearer ${process.env.RESEND_API_KEY}`,'content-type':'application/json',...(deliveryId?{'Idempotency-Key':deliveryId}:{})},
            body:JSON.stringify({from:process.env.EMAIL_FROM,to:cfg.to,subject:message.title,text:message.detail}),signal:AbortSignal.timeout(5000),
          });
          if(!result.ok)throw new Error(`EMAIL provider HTTP ${result.status}`);
          break;
        }
        default:
          this.logger.warn(`unknown channel type=${channel.type} name=${channel.name}`);
      }
    } catch (err) {
      throw err;
    }
  }

  private async post(url: string, body: unknown, secret?: string): Promise<void> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json',...(secret?{'x-pulse-signature':createHmac('sha256',secret).update(JSON.stringify(body)).digest('hex')}:{}) },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } finally {
      clearTimeout(timer);
    }
  }
}
