import {Controller,Get,UseGuards} from '@nestjs/common';
import {PlatformAdminGuard} from '../../common/guards/platform-admin.guard';
import {PrismaService} from '../../prisma/prisma.service';
@Controller('platform/audit')
@UseGuards(PlatformAdminGuard)
export class PlatformAuditController {
 constructor(private readonly prisma:PrismaService){}
 @Get() list(){return this.prisma.$transaction(async tx=>{
  await tx.$executeRaw`SELECT set_config('app.platform_admin','on',true)`;
  return tx.$queryRaw`SELECT id::text,actor_id,action,resource_type,resource_id,before_value,after_value,trace_id,created_at FROM sys_platform_oper_log ORDER BY id DESC LIMIT 100`;
 });}
}
