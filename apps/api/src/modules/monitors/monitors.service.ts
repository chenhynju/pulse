const {protect,reveal}=require('../../../../../packages/target-secrets');
import { hasPermission } from '../../common/util/perms';
import { Injectable, ConflictException, BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma, TargetStatus } from '@prisma/client';
import type { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import { OrgContext } from '../../common/decorators/current-org.decorator';
import { AuditService, BusinessType } from '../audit/audit.service';
import { validateTarget, auditTarget } from './target-policy';
import { CreateTargetDto, UpdateTargetDto } from './dto/monitor.dto';
/**
 * 监控目标与探测数据 API。
 * 权限码：monitor:target:list/query/add/edit/remove（OWNER 通配即可用；
 * 普通角色经角色管理配置 'monitor:*' 或具体码）。
 */
@Injectable()
export class MonitorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---------- Target CRUD ----------

  private publicTarget<T extends {headers?:unknown;body?:unknown}>(target:T) { const {headers,body,...safe}=target; return safe; }

  async list(org: OrgContext, status?: string) {
    if (status && !['ACTIVE', 'PAUSED'].includes(status)) throw new BadRequestException('无效监控状态');
    const targets = await this.prisma.withOrg(org.organizationId, (tx) =>
      tx.monitorTarget.findMany({
        where: {
          organizationId: org.organizationId,
          ...(status ? { status: status as TargetStatus } : {}),
        },
        orderBy: { updatedAt: 'desc' },
      }),
    );
    return targets.map(t=>this.publicTarget(t));
  }

  async detail(id: string, org: OrgContext) {
    const target = await this.prisma.withOrg(org.organizationId, (tx) =>
      tx.monitorTarget.findFirst({
        where: { id, organizationId: org.organizationId },
      }),
    );
    if (!target) {
      throw new NotFoundException({ code: 'TARGET_NOT_FOUND', message: '监控目标不存在' });
    }
    return org.roleKeys?.includes('OWNER') || hasPermission(org.perms ?? [], 'monitor:target:edit') ? reveal(target) : this.publicTarget(target);
  }

  create(
    dto: CreateTargetDto,
    org: OrgContext,
    me: { id: string },
    req: Request,
  ) {
    validateTarget(dto.type, dto.endpoint, dto.headers);
    const credentials=protect({headers:dto.headers,body:dto.body});
    return this.prisma.withOrg(org.organizationId, async (tx) => {
      const target = await tx.monitorTarget.create({
        data: {
          organizationId: org.organizationId,
          name: dto.name,
          type: dto.type,
          endpoint: dto.endpoint,
          method: dto.method ?? null,
          headers: credentials.headers ?? undefined,
          body: credentials.body,
          followRedirects: dto.followRedirects ?? true,
          intervalSec: dto.intervalSec ?? 60,
          timeoutMs: dto.timeoutMs ?? 10000,
          expectedStatuses: dto.expectedStatuses ?? [],
          expectedText: dto.expectedText,
          createdById: me.id,
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actorId: me.id,
        title: '监控目标',
        businessType: BusinessType.INSERT,
        action: 'monitor:target:add',
        resourceType: 'MonitorTarget',
        resourceId: target.id,
        after: auditTarget(target),
        traceId: req.traceId,
        ip: req.ip,
        requestMethod: 'POST',
      });
      return reveal(target);
    });
  }

  update(
    id: string,
    dto: UpdateTargetDto,
    org: OrgContext,
    me: { id: string },
    req: Request,
  ) {
    return this.prisma.withOrg(org.organizationId, async (tx) => {
      const before = await tx.monitorTarget.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!before) {
        throw new NotFoundException({ code: 'TARGET_NOT_FOUND', message: '监控目标不存在' });
      }
      validateTarget(before.type, dto.endpoint ?? before.endpoint, dto.headers);
      const credentials=protect({headers:dto.headers,body:dto.body});
      const updated = await tx.monitorTarget.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.endpoint !== undefined ? { endpoint: dto.endpoint } : {}),
          ...(dto.method !== undefined ? { method: dto.method } : {}),
          ...(dto.headers !== undefined ? { headers: credentials.headers ?? Prisma.DbNull } : {}),
          ...(dto.body !== undefined ? { body: credentials.body } : {}),
          ...(dto.followRedirects !== undefined ? { followRedirects: dto.followRedirects } : {}),
          ...(dto.intervalSec !== undefined ? { intervalSec: dto.intervalSec } : {}),
          ...(dto.timeoutMs !== undefined ? { timeoutMs: dto.timeoutMs } : {}),
          ...(dto.expectedStatuses !== undefined ? { expectedStatuses: dto.expectedStatuses } : {}),
          ...(dto.expectedText !== undefined ? { expectedText: dto.expectedText } : {}),
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actorId: me.id,
        title: '监控目标',
        businessType: BusinessType.UPDATE,
        action: 'monitor:target:edit',
        resourceType: 'MonitorTarget',
        resourceId: id,
        before: auditTarget(before),
        after: auditTarget(updated),
        traceId: req.traceId,
        ip: req.ip,
        requestMethod: 'PATCH',
      });
      return reveal(updated);
    });
  }

  remove(
    id: string,
    org: OrgContext,
    me: { id: string },
    req: Request,
  ) {
    return this.prisma.withOrg(org.organizationId, async (tx) => {
      // Serialize delete with resume and late worker writes before checking PAUSED.
      await tx.$queryRaw`SELECT id FROM mon_target WHERE id = ${id} AND organization_id = ${org.organizationId} FOR UPDATE`;
      const before = await tx.monitorTarget.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!before) {
        throw new NotFoundException({ code: 'TARGET_NOT_FOUND', message: '监控目标不存在' });
      }
      if (before.status === 'ACTIVE') {
        throw new ConflictException({
          code: 'TARGET_ACTIVE',
          message: '请先暂停目标再删除',
        });
      }
      // 级联清理本域数据（incident/alertEvent 保留历史，标量 FK 不阻塞删除）
      await tx.probeResult.deleteMany({ where: { targetId: id, organizationId: org.organizationId } });
      await tx.alertRule.deleteMany({ where: { targetId: id, organizationId: org.organizationId } });
      await tx.maintenanceWindow.deleteMany({ where: { targetId: id, organizationId: org.organizationId } });
      await tx.statusPageTarget.deleteMany({ where: { targetId: id, organizationId: org.organizationId } });
      await tx.monitorTarget.delete({ where: { id } });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actorId: me.id,
        title: '监控目标',
        businessType: BusinessType.DELETE,
        action: 'monitor:target:remove',
        resourceType: 'MonitorTarget',
        resourceId: id,
        before: auditTarget(before),
        traceId: req.traceId,
        ip: req.ip,
        requestMethod: 'DELETE',
      });
      return { deleted: true, id };
    });
  }

  // ---------- 状态机 ----------

  pause(
    id: string,
    org: OrgContext,
    me: { id: string },
    req: Request,
  ) {
    return this.transition(id, org, me.id, req, { from: 'ACTIVE', to: 'PAUSED' });
  }

  resume(
    id: string,
    org: OrgContext,
    me: { id: string },
    req: Request,
  ) {
    return this.transition(id, org, me.id, req, { from: 'PAUSED', to: 'ACTIVE' });
  }

  // ---------- 探测数据 ----------

  /** 时序点（图表用）：默认最近 60 分钟，最多 1000 点 */
  results(
    id: string,
    org: OrgContext,
    minutes?: string,
    limit?: string,
  ) {
    const minutesNum = clampInt(minutes, 1, 60 * 24 * 7, 60);
    const limitNum = clampInt(limit, 1, 2000, 1000);
    return this.prisma.withOrg(org.organizationId, async (tx) => {
      const target = await tx.monitorTarget.findFirst({
        where: { id, organizationId: org.organizationId },
        select: { id: true },
      });
      if (!target) {
        throw new NotFoundException({ code: 'TARGET_NOT_FOUND', message: '监控目标不存在' });
      }
      const since = new Date(Date.now() - minutesNum * 60_000);
      const rows = await tx.probeResult.findMany({
        where: { targetId: id, organizationId: org.organizationId, time: { gte: since } },
        orderBy: [{ time: 'desc' }, { id: 'desc' }],
        take: limitNum,
      });
      return rows.reverse();
    });
  }

  deliveries(org:OrgContext) {
    return this.prisma.withOrg(org.organizationId,tx=>tx.$queryRaw`
      SELECT id,channel_id,status,attempts,due_at,last_error,created_at,delivered_at FROM mon_notification_delivery
      WHERE organization_id=${org.organizationId} ORDER BY created_at DESC LIMIT 100`);
  }

  async history(id:string, org:OrgContext, minutes?:string) {
    const span=clampInt(minutes,1,10080,60), now=new Date();
    const from=new Date(now.getTime()-span*60_000), bucketSec=Math.max(5,Math.ceil(span*60/600));
    return this.prisma.withOrg(org.organizationId,async tx=> {
      if(!await tx.monitorTarget.findFirst({where:{id,organizationId:org.organizationId}})) throw new NotFoundException('监控目标不存在');
      const points=await tx.$queryRaw<{time:Date;latencyMs:number|null;ok:boolean;probeCount:number;upCount:number}[]>`
        SELECT date_bin(make_interval(secs => ${bucketSec}::double precision),time,'1970-01-01'::timestamptz) AS time,
          round(avg(latency_ms))::int AS "latencyMs",bool_and(ok) AS ok,count(*)::int AS "probeCount",count(*) FILTER(WHERE ok)::int AS "upCount"
        FROM mon_probe_result WHERE target_id=${id} AND organization_id=${org.organizationId} AND time>=${from} AND time<=${now}
        GROUP BY 1 ORDER BY 1`;
      const [stats]=await tx.$queryRaw<{probes:number;uptimePct:number|null;p95:number|null}[]>`
        SELECT count(*)::int AS probes,100.0*count(*) FILTER(WHERE ok)/NULLIF(count(*),0) AS "uptimePct",
        percentile_cont(0.95) WITHIN GROUP(ORDER BY latency_ms) FILTER(WHERE latency_ms IS NOT NULL) AS p95
        FROM mon_probe_result WHERE target_id=${id} AND organization_id=${org.organizationId} AND time>=${from} AND time<=${now}`;
      return {points:points.map(p=>({...p,id:p.time.toISOString(),httpStatus:null})),summary:{probes:stats.probes,uptimePct:Number(stats.uptimePct??0).toFixed(2),p95:stats.p95==null?null:Math.round(stats.p95)},from,to:now,bucketSec};
    });
  }

  /** 仪表盘概览：targets 缓存态 + FIRING 告警 + 未关单故障 */
  overview(org: OrgContext) {
    return this.prisma.withOrg(org.organizationId, async (tx) => {
      const [targets, firingAlerts, openIncidents] = await Promise.all([
        tx.monitorTarget.findMany({
          where: { organizationId: org.organizationId },
          orderBy: { updatedAt: 'desc' },
        }),
        tx.alertEvent.findMany({
          where: { organizationId: org.organizationId, status: 'FIRING' },
          orderBy: { firedAt: 'desc' },
          take: 50,
        }),
        tx.incident.findMany({
          where: { organizationId: org.organizationId, status: { not: 'RESOLVED' } },
          orderBy: { startedAt: 'desc' },
          take: 50,
        }),
      ]);
      return { targets:targets.map(t=>this.publicTarget(t)), firingAlerts, openIncidents };
    });
  }

  private transition(
    id: string,
    org: OrgContext,
    actorId: string,
    req: Request,
    spec: { from: 'ACTIVE' | 'PAUSED'; to: 'ACTIVE' | 'PAUSED' },
  ) {
    return this.prisma.withOrg(org.organizationId, async (tx) => {
      const before = await tx.monitorTarget.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!before) {
        throw new NotFoundException({ code: 'TARGET_NOT_FOUND', message: '监控目标不存在' });
      }
      if (before.status !== spec.from) {
        throw new ConflictException({
          code: 'INVALID_TRANSITION',
          message: `目标当前状态 ${before.status} 不允许此操作（需 ${spec.from}）`,
        });
      }
      const changed = await tx.monitorTarget.updateMany({
        where: { id, organizationId: org.organizationId, status: spec.from },
        data: { status: spec.to },
      });
      if (changed.count !== 1) throw new ConflictException({ code: 'INVALID_TRANSITION', message: '状态已变更，请刷新后重试' });
      const updated = { ...before, status: spec.to };
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actorId,
        title: '监控目标',
        businessType: BusinessType.STATUS,
        action: spec.to === 'PAUSED' ? 'monitor:target:pause' : 'monitor:target:resume',
        resourceType: 'MonitorTarget',
        resourceId: id,
        before: { status: before.status },
        after: { status: updated.status },
        traceId: req.traceId,
        ip: req.ip,
        requestMethod: 'POST',
      });
      return reveal(updated);
    });
  }
}

function clampInt(raw: string | undefined, min: number, max: number, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}
