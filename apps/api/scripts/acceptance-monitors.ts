import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
const { Queue } = require('../../worker/node_modules/bullmq');
const base = process.env.API_BASE ?? 'http://localhost:3001/api/v1';
const prisma = new PrismaClient();
const admin = new PrismaClient({datasources:{db:{url:process.env.DATABASE_ADMIN_URL}}});
const checks: {name:string;status:string;error?:string}[]=[];
function check(name:string,value:unknown) { checks.push({name,status:value?'PASSED':'FAILED'}); assert.ok(value,name); console.log('PASS '+name); }
async function call(path:string, token?:string, org?:string, method='GET', body?:unknown) {
 const res=await fetch(base+path,{method,headers:{'content-type':'application/json',...(token?{authorization:`Bearer ${token}`} : {}),...(org?{'x-organization-id':org}:{})},body:body===undefined?undefined:JSON.stringify(body)});
 return {status:res.status,body:await res.json()};
}
async function login(email:string){const r=await call('/auth/login',undefined,undefined,'POST',{email,password:'Passw0rd!'}); assert.equal(r.status,201);return r.body.accessToken;}
async function waitFor<T>(fn:()=>Promise<T>, predicate:(v:T)=>boolean):Promise<T>{const until=Date.now()+20000;while(Date.now()<until){const v=await fn();if(predicate(v))return v;await new Promise(r=>setTimeout(r,250));}throw new Error('Timed out waiting for business state');}
async function main(){
 const token=await login('owner@acme.dev'), foreignToken=await login('owner@globex.dev'), memberToken=await login('member@acme.dev');
 const org=(await call('/users/me',token)).body.organizations[0].id;
 const foreignOrg=(await call('/users/me',foreignToken)).body.organizations[0].id;
 check('anonymous rejected',(await call('/monitors/targets')).status===401);
 check('foreign organization header rejected',(await call('/monitors/targets',foreignToken,org)).status===403);
 check('member lacks monitor permission',(await call('/monitors/targets',memberToken,org)).status===403);
 check('invalid status returns 400',(await call('/monitors/targets?status=bogus',token,org)).status===400);
 check('invalid HTTP scheme rejected',(await call('/monitors/targets',token,org,'POST',{name:'invalid',type:'HTTP',endpoint:'file:///etc/passwd'})).status===400);
 let status=200,notificationStatus=503;
 const notifications:any[]=[];
 const server=createServer((req,res)=>{if(req.url==='/notify'){let body='';req.on('data',chunk=>body+=chunk);req.on('end',()=>{notifications.push(JSON.parse(body));res.writeHead(notificationStatus);res.end();});return;}res.writeHead(status);res.end('pulse-fixture');});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
 const port=(server.address() as any).port;
 const queue=new Queue('pulse-probes',{connection:{host:'127.0.0.1',port:Number(process.env.PROBE_REDIS_PORT??6386),db:Number(new URL(process.env.REDIS_URL??'redis://localhost:6386').pathname.slice(1)||0),maxRetriesPerRequest:null}});
 let targetId='',channelId='';
 try {
 const created=await call('/monitors/targets',token,org,'POST',{name:`Acceptance ${Date.now()}`,type:'HTTP',endpoint:`http://127.0.0.1:${port}`,intervalSec:86400,expectedText:'pulse-fixture',headers:{'X-Test':'demo'},body:'legacy'});
 check('create persisted',created.status===201 && !!created.body.id);targetId=created.body.id;
 check('credentials encrypted in database',String((await admin.monitorTarget.findUnique({where:{id:targetId}}))?.body).startsWith('pulse:v1:'));
 check('detail persisted',(await call(`/monitors/targets/${targetId}`,token,org)).body.expectedText==='pulse-fixture');
 check('foreign resource hidden',(await call(`/monitors/targets/${targetId}`,foreignToken,foreignOrg)).status===404);
 check('foreign results hidden',(await call(`/monitors/targets/${targetId}/results`,foreignToken,foreignOrg)).status===404);
 check('active delete rejected',(await call(`/monitors/targets/${targetId}`,token,org,'DELETE')).status===409);
 check('type mutation rejected',(await call(`/monitors/targets/${targetId}`,token,org,'PATCH',{type:'TCP'})).status===400);
 const cleared=await call(`/monitors/targets/${targetId}`,token,org,'PATCH',{expectedText:null,headers:null,body:null});
 check('clear optional configuration persisted',cleared.status===200 && cleared.body.expectedText===null && cleared.body.headers===null && cleared.body.body===null);
 check('RLS fail closed',(await prisma.monitorTarget.count())===0);
 const foreignCount=await prisma.$transaction(async tx=>{await tx.$executeRaw`SELECT set_config('app.current_org_id',${foreignOrg},true)`;return tx.monitorTarget.count({where:{id:targetId}});});
 check('RLS foreign target hidden',foreignCount===0);
 const channel=await admin.alertChannel.create({data:{organizationId:org,name:'Acceptance retry channel',type:'WEBHOOK',config:{url:`http://127.0.0.1:${port}/notify`}}});channelId=channel.id;
 const rule=await admin.alertRule.create({data:{organizationId:org,targetId,name:'Acceptance failure rule',type:'FAILURE_CONSECUTIVE',consecutive:1,cooldownMin:0}});
 const probe=async()=>{await queue.add(targetId,{targetId},{removeOnComplete:true,removeOnFail:10});};
 await probe();
 await waitFor(()=>call(`/monitors/targets/${targetId}`,token,org),r=>r.body.lastStatus==='UP');check('worker real HTTP UP persisted',true);
 const children=await admin.$queryRaw<{name:string}[]>`SELECT c.relname as name FROM pg_inherits i JOIN pg_class c ON c.oid=i.inhrelid WHERE inhparent='mon_probe_result'::regclass`;
 for(const {name} of children){
   assert.match(name,/^mon_probe_result_(?:[0-9]{4}_[0-9]{2}|gap_[0-9]{8}_[0-9]{6})$/);
   const runtimeRole=decodeURIComponent(new URL(process.env.DATABASE_URL!).username);
   await admin.$executeRawUnsafe(`GRANT SELECT ON "${name}" TO "${runtimeRole.replace(/"/g,'""')}"`);
   const rows=await prisma.$queryRawUnsafe<any[]>(`SELECT count(*)::int as count FROM "${name}"`);
   check('direct partition RLS (SELECT privilege granted) '+name,rows[0].count===0);
 }


 const maintenance=await admin.maintenanceWindow.create({data:{organizationId:org,targetId,reason:'Acceptance maintenance',startsAt:new Date(Date.now()-1000),endsAt:new Date(Date.now()+60000)}});
 status=503;await probe();
 await waitFor(()=>call(`/monitors/targets/${targetId}`,token,org),r=>r.body.lastStatus==='DOWN');
 check('maintenance preserves samples and mutes alerts',(await admin.alertEvent.count({where:{ruleId:rule.id}}))===0);
 await admin.maintenanceWindow.delete({where:{id:maintenance.id}});
 status=503;await probe();
 await waitFor(()=>call('/monitors/overview',token,org),r=>r.body.firingAlerts.some((e:any)=>e.ruleId===rule.id));check('failure creates FIRING alert and incident',true);
 const incident=await admin.incident.findFirst({where:{targetId,status:'INVESTIGATING'}});check('incident persisted',!!incident);
 await waitFor(()=>admin.$queryRawUnsafe<any[]>('SELECT attempts,status FROM mon_notification_delivery WHERE channel_id=$1',channelId),r=>r.some(d=>d.attempts>=1));
 check('notification failure remains durably queued',true);notificationStatus=200;
 status=200;await probe();
 await waitFor(()=>admin.alertEvent.findFirst({where:{ruleId:rule.id}}),r=>r?.status==='RESOLVED');
 await waitFor(()=>admin.$queryRawUnsafe<any[]>("SELECT status FROM mon_notification_delivery WHERE channel_id=$1",channelId),r=>r.length===2&&r.every(d=>d.status==='DELIVERED'));
 check('durable notification retry and recovery delivery',notifications.some(n=>n.state==='FIRING')&&notifications.some(n=>n.state==='RESOLVED'&&n.severity==='CRITICAL'));
 check('recovery resolves incident',(await admin.incident.findUnique({where:{id:incident!.id}}))?.status==='RESOLVED');
 const results=await call(`/monitors/targets/${targetId}/results?limit=2`,token,org);check('latest samples chronological',results.body.length===2 && results.body[0].httpStatus===503 && results.body[1].httpStatus===200);
 const pauses=await Promise.all([call(`/monitors/targets/${targetId}/pause`,token,org,'POST'),call(`/monitors/targets/${targetId}/pause`,token,org,'POST')]);
 check('concurrent transitions exactly one winner',pauses.filter(r=>r.status===201).length===1 && pauses.filter(r=>r.status===409).length===1);
 const before=await admin.probeResult.count({where:{targetId}});await probe();await new Promise(r=>setTimeout(r,800));check('paused job does not write probes',(await admin.probeResult.count({where:{targetId}}))===before);
 const history=await call(`/monitors/targets/${targetId}/history?minutes=10080`,token,org);check('full-window history returns actual total',history.status===200 && history.body.summary.probes>=4);
 check('resume works',(await call(`/monitors/targets/${targetId}/resume`,token,org,'POST')).status===201);
 await call(`/monitors/targets/${targetId}/pause`,token,org,'POST');
 check('paused delete succeeds',(await call(`/monitors/targets/${targetId}`,token,org,'DELETE')).status===200);
 check('target and probes removed',!(await admin.monitorTarget.findUnique({where:{id:targetId}})) && (await admin.probeResult.count({where:{targetId}}))===0);
 check('audit actor trace and resource persisted',(await admin.operLog.count({where:{resourceId:targetId,actorId:{not:null},traceId:{not:''}}}))>=5);
 const membership=await admin.membership.findFirst({where:{organizationId:org,user:{email:'owner@acme.dev'}}});
 check('last owner removal rejected',(await call(`/members/${membership!.id}`,token,org,'DELETE')).status===409);
 const ownerRole=await admin.role.findFirst({where:{organizationId:org,key:'OWNER'}});
 check('OWNER role disable rejected',(await call(`/roles/${ownerRole!.id}`,token,org,'PATCH',{status:'DISABLED'})).status===409);
 const second=await admin.membership.findFirst({where:{organizationId:org,user:{email:'admin@acme.dev'}}});
 const adminToken=await login('admin@acme.dev');
 await admin.membershipRole.create({data:{membershipId:second!.id,roleId:ownerRole!.id}});
 try {
  await Promise.all([call(`/members/${membership!.id}`,token,org,'DELETE'),call(`/members/${second!.id}`,adminToken,org,'DELETE')]);
  check('concurrent owner removals retain one active owner',(await admin.membership.count({where:{organizationId:org,status:'ACTIVE',roles:{some:{role:{key:'OWNER',status:'NORMAL'}}}}}))===1);
 } finally {
  await admin.membership.updateMany({where:{id:{in:[membership!.id,second!.id]}},data:{status:'ACTIVE'}});
  await admin.membershipRole.deleteMany({where:{membershipId:second!.id,roleId:ownerRole!.id}});
 }

 } finally { if(channelId) await admin.alertChannel.deleteMany({where:{id:channelId}}); if(targetId) { await call(`/monitors/targets/${targetId}/pause`,token,org,'POST'); await call(`/monitors/targets/${targetId}`,token,org,'DELETE'); } await queue.close();server.closeAllConnections();server.close();}
 writeFileSync('../../evidence/acceptance-monitors.json',JSON.stringify({environment:'local synthetic PostgreSQL + native Redis 7 + real worker',checks},null,2));
 console.log(`${checks.length}/${checks.length} passed`);
}
main().catch(e=>{checks.push({name:'uncaught acceptance failure',status:'FAILED',error:e.message});console.error(e);process.exitCode=1;}).finally(async()=>{writeFileSync('../../evidence/acceptance-monitors.json',JSON.stringify({environment:'local synthetic real PostgreSQL/Redis/worker',checks},null,2));await prisma.$disconnect();await admin.$disconnect();});
