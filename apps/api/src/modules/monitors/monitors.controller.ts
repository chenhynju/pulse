import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  Req,
  ConflictException,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import { OrgContextGuard } from '../../common/guards/org-context.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { CurrentOrg, OrgContext } from '../../common/decorators/current-org.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuditService, BusinessType } from '../audit/audit.service';
import { CreateTargetDto, UpdateTargetDto } from './dto/monitor.dto';

/**
 * 监控目标与探测数据 API。
 * 权限码：monitor:target:list/query/add/edit/remove（OWNER 通配即可用；
 * 普通角色经角色管理配置 'monitor:*' 或具体码）。
 */
@Controller('monitors')
@UseGuards(OrgContextGuard, PermissionsGuard)
export class MonitorsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---------- Target CRUD ----------

  @Get('targets')
  @RequirePermissions('monitor:target:list')
  list(@CurrentOrg() org: OrgContext, @Query('status') status?: string) {
    return this.prisma.withOrg(org.organizationId, (tx) =>
      tx.monitorTarget.findMany({
        where: {
          organizationId: org.organizationId,
          ...(status ? { status: status as any } : {}),
        },
        orderBy: { updatedAt: 'desc' },
      }),
    );
  }

  @Get('targets/:id')
  @RequirePermissions('monitor:target:query')
  async detail(@Param('id') id: string, @CurrentOrg() org: OrgContext) {
    const target = await this.prisma.withOrg(org.organizationId, (tx) =>
      tx.monitorTarget.findFirst({
        where: { id, organizationId: org.organizationId },
      }),
    );
    if (!target) {
      throw new NotFoundException({ code: 'TARGET_NOT_FOUND', message: '监控目标不存在' });
    }
    return target;
  }

  @Post('targets')
  @RequirePermissions('monitor:target:add')
  create(
    @Body() dto: CreateTargetDto,
    @CurrentOrg() org: OrgContext,
    @CurrentUser() me: { id: string },
    @Req() req: Request,
  ) {
    return this.prisma.withOrg(org.organizationId, async (tx) => {
      const target = await tx.monitorTarget.create({
        data: {
          organizationId: org.organizationId,
          name: dto.name,
          type: dto.type as any,
          endpoint: dto.endpoint,
          method: (dto.method ?? null) as any,
          headers: dto.headers ?? undefined,
          body: dto.body,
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
        after: { name: target.name, type: target.type, endpoint: target.endpoint },
        traceId: req.traceId,
        ip: req.ip,
        requestMethod: 'POST',
      });
      return target;
    });
  }

  @Patch('targets/:id')
  @RequirePermissions('monitor:target:edit')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateTargetDto,
    @CurrentOrg() org: OrgContext,
    @CurrentUser() me: { id: string },
    @Req() req: Request,
  ) {
    return this.prisma.withOrg(org.organizationId, async (tx) => {
      const before = await tx.monitorTarget.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!before) {
        throw new NotFoundException({ code: 'TARGET_NOT_FOUND', message: '监控目标不存在' });
      }
      const updated = await tx.monitorTarget.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.endpoint !== undefined ? { endpoint: dto.endpoint } : {}),
          ...(dto.method !== undefined ? { method: (dto.method ?? undefined) as any } : {}),
          ...(dto.headers !== undefined ? { headers: dto.headers ?? undefined } : {}),
          ...(dto.body !== undefined ? { body: dto.body ?? undefined } : {}),
          ...(dto.followRedirects !== undefined ? { followRedirects: dto.followRedirects } : {}),
          ...(dto.intervalSec !== undefined ? { intervalSec: dto.intervalSec } : {}),
          ...(dto.timeoutMs !== undefined ? { timeoutMs: dto.timeoutMs } : {}),
          ...(dto.expectedStatuses !== undefined ? { expectedStatuses: dto.expectedStatuses } : {}),
          ...(dto.expectedText !== undefined ? { expectedText: dto.expectedText ?? undefined } : {}),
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
        before: { endpoint: before.endpoint, intervalSec: before.intervalSec },
        after: { endpoint: updated.endpoint, intervalSec: updated.intervalSec },
        traceId: req.traceId,
        ip: req.ip,
        requestMethod: 'PATCH',
      });
      return updated;
    });
  }

  @Delete('targets/:id')
  @RequirePermissions('monitor:target:remove')
  remove(
    @Param('id') id: string,
    @CurrentOrg() org: OrgContext,
    @CurrentUser() me: { id: string },
    @Req() req: Request,
  ) {
    return this.prisma.withOrg(org.organizationId, async (tx) => {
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
      await tx.probeResult.deleteMany({ where: { targetId: id } });
      await tx.alertRule.deleteMany({ where: { targetId: id } });
      await tx.maintenanceWindow.deleteMany({ where: { targetId: id } });
      await tx.statusPageTarget.deleteMany({ where: { targetId: id } });
      await tx.monitorTarget.delete({ where: { id } });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actorId: me.id,
        title: '监控目标',
        businessType: BusinessType.DELETE,
        action: 'monitor:target:remove',
        resourceType: 'MonitorTarget',
        resourceId: id,
        before: { name: before.name, endpoint: before.endpoint },
        traceId: req.traceId,
        ip: req.ip,
        requestMethod: 'DELETE',
      });
      return { deleted: true, id };
    });
  }

  // ---------- 状态机 ----------

  @Post('targets/:id/pause')
  @RequirePermissions('monitor:target:edit')
  pause(
    @Param('id') id: string,
    @CurrentOrg() org: OrgContext,
    @CurrentUser() me: { id: string },
    @Req() req: Request,
  ) {
    return this.transition(id, org, me.id, req, { from: 'ACTIVE', to: 'PAUSED' });
  }

  @Post('targets/:id/resume')
  @RequirePermissions('monitor:target:edit')
  resume(
    @Param('id') id: string,
    @CurrentOrg() org: OrgContext,
    @CurrentUser() me: { id: string },
    @Req() req: Request,
  ) {
    return this.transition(id, org, me.id, req, { from: 'PAUSED', to: 'ACTIVE' });
  }

  // ---------- 探测数据 ----------

  /** 时序点（图表用）：默认最近 60 分钟，最多 1000 点 */
  @Get('targets/:id/results')
  @RequirePermissions('monitor:target:query')
  results(
    @Param('id') id: string,
    @CurrentOrg() org: OrgContext,
    @Query('minutes') minutes?: string,
    @Query('limit') limit?: string,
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
      return tx.probeResult.findMany({
        where: { targetId: id, organizationId: org.organizationId, time: { gte: since } },
        orderBy: { time: 'asc' },
        take: limitNum,
      });
    });
  }

  /** 仪表盘概览：targets 缓存态 + FIRING 告警 + 未关单故障 */
  @Get('overview')
  @RequirePermissions('monitor:target:list')
  overview(@CurrentOrg() org: OrgContext) {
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
      return { targets, firingAlerts, openIncidents };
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
        throw new BadRequestException({ code: 'NOT_FOUND', message: '监控目标不存在' });
      }
      if (before.status !== spec.from) {
        throw new ConflictException({
          code: 'INVALID_TRANSITION',
          message: `目标当前状态 ${before.status} 不允许此操作（需 ${spec.from}）`,
        });
      }
      const updated = await tx.monitorTarget.update({
        where: { id },
        data: { status: spec.to as any },
      });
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
      return updated;
    });
  }
}

function clampInt(raw: string | undefined, min: number, max: number, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}
