import { Controller,Get,Post,Patch,Delete,Body,Param,Query,Req,UseGuards,BadRequestException,NotFoundException,ConflictException } from '@nestjs/common';
import { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { OrgContextGuard } from '../../common/guards/org-context.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { CurrentOrg,OrgContext } from '../../common/decorators/current-org.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { SettingsDto } from './settings.dto';
import { summarizeSla } from './sla';
const {seal}=require('../../../../../packages/target-secrets');
const models:Record<string,string>={rules:'alertRule',channels:'alertChannel',maintenance:'maintenanceWindow',pages:'statusPage'};
function model(tx:any,kind:string){if(!Object.prototype.hasOwnProperty.call(models,kind))throw new NotFoundException();return tx[models[kind]];}
function project(kind:string,row:any){if(kind==='channels'){const {config,...safe}=row;return {...safe,configured:!!config};}return row;}
function invalid(message:string):never{throw new BadRequestException(message);}
function channelConfig(type:string,c:Record<string,unknown>){
  if(type==='EMAIL'){if(!Array.isArray(c.to)||!c.to.length||c.to.length>20||!c.to.every(x=>typeof x==='string'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)))invalid('请输入1–20个有效收件邮箱');return {to:c.to};}
  const key=type==='SLACK'?'webhookUrl':'url';let u:URL;try{u=new URL(String(c[key]));}catch{invalid('通知地址必须为完整URL');}
  if(!['http:','https:'].includes(u!.protocol)||u!.username||u!.password)invalid('通知地址仅支持无内嵌凭据的HTTP/HTTPS');
  if(c.secret!==undefined&&(typeof c.secret!=='string'||c.secret.length>500))invalid('签名密钥无效');
  return {[key]:u!.href,...(type==='WEBHOOK'&&c.secret?{secret:c.secret}:{})};
}
@Controller('monitors')
@UseGuards(OrgContextGuard,PermissionsGuard)
export class MonitorSettingsController {
 constructor(private readonly prisma:PrismaService,private readonly audit:AuditService){}
 @Get('settings/:kind') @RequirePermissions('monitor:target:list')
 list(@Param('kind') kind:string,@CurrentOrg() org:OrgContext){return this.prisma.withOrg(org.organizationId,async tx=>{
   const rows=await model(tx,kind).findMany({where:{organizationId:org.organizationId},take:100,orderBy:{createdAt:'desc'}});
   if(kind==='pages')for(const row of rows)row.targetIds=(await tx.statusPageTarget.findMany({where:{organizationId:org.organizationId,statusPageId:row.id},select:{targetId:true}})).map(x=>x.targetId);
   return rows.map((r:any)=>project(kind,r));
 });}
 @Post('settings/:kind') @RequirePermissions('monitor:target:edit')
 create(@Param('kind') kind:string,@Body() dto:SettingsDto,@CurrentOrg() org:OrgContext,@CurrentUser() me:{id:string},@Req() req:Request){return this.save(kind,undefined,dto,org,me,req);}
 @Patch('settings/:kind/:id') @RequirePermissions('monitor:target:edit')
 update(@Param('kind') kind:string,@Param('id') id:string,@Body() dto:SettingsDto,@CurrentOrg() org:OrgContext,@CurrentUser() me:{id:string},@Req() req:Request){return this.save(kind,id,dto,org,me,req);}
 private save(kind:string,id:string|undefined,dto:SettingsDto,org:OrgContext,me:{id:string},req:Request){return this.prisma.withOrg(org.organizationId,async tx=>{
   const repo=model(tx,kind);await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${org.organizationId+':monitor-settings'}))`;
   const before=id?await repo.findFirst({where:{id,organizationId:org.organizationId}}):null;if(id&&!before)throw new NotFoundException();
   if(!id&&await repo.count({where:{organizationId:org.organizationId}})>=100)invalid('每类配置最多100条');
   const v={...before,...dto};let data:any={};
   if(kind==='rules'){
     if(!v.name||!v.targetId||!['FAILURE_CONSECUTIVE','LATENCY_P95','UPTIME_PERCENT','STATUS_CHANGE','CERT_EXPIRY'].includes(v.type))invalid('规则名称、目标和类型必填');
     if(['FAILURE_CONSECUTIVE','STATUS_CHANGE'].includes(v.type)&&!(v.consecutive>0))invalid('连续次数必填');
     if(!['FAILURE_CONSECUTIVE','STATUS_CHANGE'].includes(v.type)&&v.threshold==null)invalid('阈值必填');
     if(v.type==='UPTIME_PERCENT'&&v.threshold>10000)invalid('样本可用率阈值为0–10000基点');
     data={name:v.name,type:v.type,targetId:v.targetId,enabled:v.enabled??true,threshold:v.threshold??null,consecutive:v.consecutive??null,windowMin:v.windowMin??5,cooldownMin:v.cooldownMin??30};
   } else if(kind==='channels') {
     if(!v.name||!['SLACK','WEBHOOK','EMAIL'].includes(v.type))invalid('渠道名称与类型必填');
     if(before&&dto.type&&dto.type!==before.type&&!dto.config)invalid('切换类型时必须重新提供配置');
     if(!before&&!dto.config)invalid('渠道配置必填');
     data={name:v.name,type:v.type,enabled:v.enabled??true,...(dto.config?{config:{$pulseSecret:seal(channelConfig(v.type,dto.config))}}:{})};
   } else if(kind==='maintenance') {
     if(!v.startsAt||!v.endsAt||+new Date(v.endsAt)<=+new Date(v.startsAt))invalid('维护结束时间必须晚于开始时间');
     data={targetId:dto.targetId===''?null:v.targetId??null,startsAt:new Date(v.startsAt),endsAt:new Date(v.endsAt),reason:v.reason??null,...(!id?{createdById:me.id}:{})};
   } else {
     if(!v.title||!v.slug||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v.slug))invalid('标题必填；标识仅限小写字母、数字与连字符');
     data={title:v.title,slug:v.slug,description:v.description??null,visibility:v.visibility??'PUBLIC',enabled:v.enabled??true};
     const ids=[...new Set(dto.targetIds??[])];if(!id&&!ids.length)invalid('请选择至少一个发布组件');
     if(dto.targetIds&&ids.length!==await tx.monitorTarget.count({where:{organizationId:org.organizationId,id:{in:ids}}}))invalid('发布目标必须属于当前组织');
   }
   if(data.targetId&&!await tx.monitorTarget.findFirst({where:{id:data.targetId,organizationId:org.organizationId},select:{id:true}}))throw new NotFoundException('目标不存在');
   const row=id?await repo.update({where:{id},data}):await repo.create({data:{...data,organizationId:org.organizationId}});
   if(kind==='pages'&&dto.targetIds){await tx.statusPageTarget.deleteMany({where:{organizationId:org.organizationId,statusPageId:row.id}});await tx.statusPageTarget.createMany({data:[...new Set(dto.targetIds)].map(targetId=>({organizationId:org.organizationId,statusPageId:row.id,targetId}))});}
   await this.audit.record(tx,{organizationId:org.organizationId,actorId:me.id,title:'监控配置',action:'monitor:settings:write',resourceType:kind,resourceId:row.id,before:kind==='channels'?project(kind,before??{}):before,after:project(kind,row),traceId:req.traceId});
   return project(kind,row);
 }).catch(error=>{if(error.code==='P2002')throw new ConflictException('此状态页标识已被使用');throw error;});}
 @Delete('settings/:kind/:id') @RequirePermissions('monitor:target:edit')
 remove(@Param('kind') kind:string,@Param('id') id:string,@CurrentOrg() org:OrgContext,@CurrentUser() me:{id:string},@Req() req:Request){return this.prisma.withOrg(org.organizationId,async tx=>{
   const repo=model(tx,kind),before=await repo.findFirst({where:{id,organizationId:org.organizationId}});if(!before)throw new NotFoundException();
   if(kind==='pages')await tx.statusPageTarget.deleteMany({where:{organizationId:org.organizationId,statusPageId:id}});
   await repo.delete({where:{id}});await this.audit.record(tx,{organizationId:org.organizationId,actorId:me.id,title:'监控配置',action:'monitor:settings:delete',resourceType:kind,resourceId:id,before:project(kind,before),traceId:req.traceId});return {deleted:true};
 });}
 @Get('targets/:id/sla') @RequirePermissions('monitor:target:list')
 sla(@Param('id') id:string,@CurrentOrg() org:OrgContext,@Query('hours') raw='24'){const hours=Number(raw);if(!Number.isInteger(hours)||hours<1||hours>2160)invalid('报表范围为1–2160小时');return this.prisma.withOrg(org.organizationId,async tx=>{
   const target=await tx.monitorTarget.findFirst({where:{id,organizationId:org.organizationId}});if(!target)throw new NotFoundException();
   const end=new Date(),start=new Date(Math.max(+target.createdAt,+end-hours*3600000));
   // Aggregate durations in PostgreSQL instead of transferring up to millions of samples.
   const rows=await tx.$queryRaw<{upMs:number;downMs:number;maintenanceMs:number}[]>`
    WITH maintenance AS (
     SELECT COALESCE(range_agg(tstzrange(GREATEST(starts_at AT TIME ZONE 'UTC',${start}::timestamptz),LEAST(ends_at AT TIME ZONE 'UTC',${end}::timestamptz),'[)')),'{}'::tstzmultirange) spans
     FROM mon_maintenance_window WHERE organization_id=${org.organizationId} AND (target_id=${id} OR target_id IS NULL) AND (starts_at AT TIME ZONE 'UTC')<${end} AND (ends_at AT TIME ZONE 'UTC')>${start}
    ), samples AS (
     SELECT time,ok,LEAST(lead(time,1,${end}::timestamptz) OVER(ORDER BY time,id),time+make_interval(secs=>${target.intervalSec*2}::double precision),${end}::timestamptz) finish
     FROM mon_probe_result WHERE organization_id=${org.organizationId} AND target_id=${id} AND time>=${new Date(+start-target.intervalSec*2000)} AND time<${end}
    ), clipped AS (SELECT GREATEST(time,${start}::timestamptz) begin_at,finish,ok FROM samples),
    observed AS (SELECT ok,unnest(tstzmultirange(tstzrange(begin_at,finish,'[)'))-spans) piece FROM clipped,maintenance WHERE begin_at<finish)
    SELECT COALESCE(sum(extract(epoch FROM upper(piece)-lower(piece))*1000) FILTER(WHERE ok),0)::double precision AS "upMs",
     COALESCE(sum(extract(epoch FROM upper(piece)-lower(piece))*1000) FILTER(WHERE NOT ok),0)::double precision AS "downMs",
     (SELECT COALESCE(sum(extract(epoch FROM upper(piece)-lower(piece))*1000),0)::double precision FROM maintenance,LATERAL unnest(spans) piece) AS "maintenanceMs"
    FROM observed`;
   const r=rows[0];return {targetId:id,name:target.name,...summarizeSla(r.upMs,r.downMs,r.maintenanceMs,start,end)};
 });}
}
@Controller('status-pages')
export class PublicStatusController {
 constructor(private readonly prisma:PrismaService){}
 @Public() @Get(':slug')
 async page(@Param('slug') slug:string){if(!/^[a-z0-9-]{3,80}$/.test(slug))throw new NotFoundException();
   const rows=await this.prisma.$queryRaw<{page:unknown}[]>`SELECT pulse_public_status(${slug}) AS page`;
   if(!rows[0]?.page)throw new NotFoundException();return rows[0].page;
 }
}
