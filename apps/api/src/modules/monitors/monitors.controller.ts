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
} from '@nestjs/common';
import { Request } from 'express';
import { MonitorsService } from './monitors.service';
import { OrgContextGuard } from '../../common/guards/org-context.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { CurrentOrg, OrgContext } from '../../common/decorators/current-org.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { CreateTargetDto, UpdateTargetDto } from './dto/monitor.dto';

@Controller('monitors')
@UseGuards(OrgContextGuard, PermissionsGuard)
export class MonitorsController {
  constructor(private readonly monitors: MonitorsService) {}

  @Get('targets')
  @RequirePermissions('monitor:target:list')
  list(@CurrentOrg() org: OrgContext, @Query('status') status?: string) {
    return this.monitors.list(org, status);
  }

  @Get('targets/:id')
  @RequirePermissions('monitor:target:query', 'monitor:target:list')
  detail(@Param('id') id: string, @CurrentOrg() org: OrgContext) {
    return this.monitors.detail(id, org);
  }

  @Post('targets')
  @RequirePermissions('monitor:target:add')
  create(@Body() dto: CreateTargetDto, @CurrentOrg() org: OrgContext,
    @CurrentUser() me: { id: string }, @Req() req: Request) {
    return this.monitors.create(dto, org, me, req);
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
    return this.monitors.update(id, dto, org, me, req);
  }

  @Delete('targets/:id')
  @RequirePermissions('monitor:target:remove')
  remove(
    @Param('id') id: string,
    @CurrentOrg() org: OrgContext,
    @CurrentUser() me: { id: string },
    @Req() req: Request,
  ) {
    return this.monitors.remove(id, org, me, req);
  }

  @Post('targets/:id/pause')
  @RequirePermissions('monitor:target:edit')
  pause(
    @Param('id') id: string,
    @CurrentOrg() org: OrgContext,
    @CurrentUser() me: { id: string },
    @Req() req: Request,
  ) {
    return this.monitors.pause(id, org, me, req);
  }

  @Post('targets/:id/resume')
  @RequirePermissions('monitor:target:edit')
  resume(
    @Param('id') id: string,
    @CurrentOrg() org: OrgContext,
    @CurrentUser() me: { id: string },
    @Req() req: Request,
  ) {
    return this.monitors.resume(id, org, me, req);
  }

  @Get('targets/:id/results')
  @RequirePermissions('monitor:target:query', 'monitor:target:list')
  results(
    @Param('id') id: string,
    @CurrentOrg() org: OrgContext,
    @Query('minutes') minutes?: string,
    @Query('limit') limit?: string,
  ) {
    return this.monitors.results(id, org, minutes, limit);
  }

  @Get('targets/:id/history')
  @RequirePermissions('monitor:target:list','monitor:target:query')
  history(@Param('id') id:string,@CurrentOrg() org:OrgContext,@Query('minutes') minutes?:string) {
    return this.monitors.history(id,org,minutes);
  }

  @Get('deliveries')
  @RequirePermissions('monitor:target:list')
  deliveries(@CurrentOrg() org:OrgContext) { return this.monitors.deliveries(org); }

  @Get('overview')
  @RequirePermissions('monitor:target:list')
  overview(@CurrentOrg() org: OrgContext) {
    return this.monitors.overview(org);
  }
}
