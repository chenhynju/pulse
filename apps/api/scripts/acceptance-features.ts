import 'dotenv/config';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {PrismaClient} from '@prisma/client';
const admin=new PrismaClient({datasources:{db:{url:process.env.DATABASE_ADMIN_URL}}}),runtime=new PrismaClient();
const base=process.env.API_BASE??'http://localhost:3101/api/v1';
const checks:{name:string;status:string;error?:string}[]=[];
function check(name:string,value:unknown){checks.push({name,status:value?'PASSED':'FAILED'});assert.ok(value,name);console.log('PASS',name);}
async function call(path:string,token?:string,org?:string,method='GET',body?:unknown){const response=await fetch(base+path,{method,headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{}),...(org?{'x-organization-id':org}:{})},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,body:await response.json()};}
async function login(email:string){return (await call('/auth/login',undefined,undefined,'POST',{email,password:'Passw0rd!'})).body.accessToken;}
async function main(){
 if(!new URL(process.env.DATABASE_URL!).pathname.includes('pulse_review_'))throw new Error('Disposable review database required');
 const owner=await login('owner@acme.dev'),member=await login('member@acme.dev'),foreign=await login('owner@globex.dev');
 const org=(await call('/users/me',owner)).body.organizations[0].id,other=(await call('/users/me',foreign)).body.organizations[0].id;
 const superUser=await admin.user.findFirstOrThrow({where:{isPlatformAdmin:true}}),platform=await login(superUser.email);
 check('platform reads global config without tenant header',(await call('/configs',platform)).status===200);
 check('tenant owner cannot read platform audit',(await call('/platform/audit',owner,org)).status===403);
 check('platform identity alone does not grant tenant membership',(await call('/monitors/targets',platform,org)).status===403);
 const globalConfig=await call('/configs',platform,undefined,'POST',{name:'Synthetic platform audit',key:'review.feature.'+Date.now(),value:'synthetic'});
 check('platform writes without tenant membership authority',globalConfig.status===201);
 const globalAudit=await call('/platform/audit',platform);
 check('global action persists in separate platform audit',globalAudit.status===200&&globalAudit.body.some((r:any)=>r.resource_id===globalConfig.body.id));
 await call('/configs/'+globalConfig.body.id,platform,undefined,'DELETE');
 const adminRole=await admin.role.findFirstOrThrow({where:{organizationId:org,key:'ADMIN'}}),globalMenu=await admin.menu.findFirstOrThrow({where:{perms:'config:list'}});
 check('tenant owner cannot grant platform permission to tenant role',(await call(`/roles/${adminRole.id}/menus`,owner,org,'PUT',{menuIds:[globalMenu.id]})).status===403);
 check('tenant role options omit platform permission keys',!JSON.stringify((await call('/roles/menu-options',owner,org)).body).includes('config:list'));
 const target=(await call('/monitors/targets',owner,org,'POST',{name:'Feature test private endpoint',type:'HTTP',endpoint:'http://127.0.0.1:3101/api/v1/health/live',intervalSec:3600})).body;
 const foreignTarget=(await call('/monitors/targets',foreign,other,'POST',{name:'foreign private',type:'HTTP',endpoint:'http://127.0.0.1:3101/api/v1/health/live',intervalSec:86400})).body;
 const created:{kind:string;id:string}[]=[];
 try {
  const configs:any={rules:{name:'Synthetic rule',targetId:target.id,type:'FAILURE_CONSECUTIVE',consecutive:3,enabled:false},channels:{name:'Synthetic webhook',type:'WEBHOOK',enabled:false,config:{url:'http://127.0.0.1:3101/not-sent',secret:'synthetic-channel-secret'}},maintenance:{targetId:target.id,startsAt:'2027-01-01T00:00:00Z',endsAt:'2027-01-01T01:00:00Z',reason:'synthetic maintenance'},pages:{title:'Synthetic service status',slug:'feature-'+Date.now(),enabled:true,targetIds:[target.id]}};
  for(const kind of Object.keys(configs)){
   check('member denied '+kind+' write',(await call('/monitors/settings/'+kind,member,org,'POST',configs[kind])).status===403);
   const result=await call('/monitors/settings/'+kind,owner,org,'POST',configs[kind]);check(kind+' create persists',result.status===201&&!!result.body.id);created.push({kind,id:result.body.id});
   check(kind+' list contains created row',(await call('/monitors/settings/'+kind,owner,org)).body.some((r:any)=>r.id===result.body.id));
   check(kind+' cross-tenant update denied',(await call(`/monitors/settings/${kind}/${result.body.id}`,foreign,other,'PATCH',configs[kind])).status===404);
   check(kind+' update persists',(await call(`/monitors/settings/${kind}/${result.body.id}`,owner,org,'PATCH',configs[kind])).status===200);
  }
  const channel=created.find(x=>x.kind==='channels')!;
  const channelDb=await admin.alertChannel.findUniqueOrThrow({where:{id:channel.id}});
  check('channel secrets encrypted at rest',JSON.stringify(channelDb.config).includes('$pulseSecret')&&!JSON.stringify(channelDb.config).includes('synthetic-channel-secret'));
  check('channel list never returns secret configuration',!(await call('/monitors/settings/channels',owner,org)).body.some((x:any)=>x.config));
  check('foreign target cannot be used in a rule',(await call('/monitors/settings/rules',owner,org,'POST',{...configs.rules,targetId:foreignTarget.id})).status===404);
  check('maintenance reversed range rejected',(await call('/monitors/settings/maintenance',owner,org,'POST',{...configs.maintenance,endsAt:'2026-01-01T00:00:00Z'})).status===400);
  check('page cannot publish foreign targets',(await call('/monitors/settings/pages',owner,org,'POST',{...configs.pages,slug:'foreign-'+Date.now(),targetIds:[foreignTarget.id]})).status===400);
  const published=await call('/status-pages/'+configs.pages.slug);
  check('published status page accessible without login',published.status===200&&published.body.components.length===1);
  check('public projection omits endpoints, credentials and org IDs',!JSON.stringify(published.body).includes('127.0.0.1')&&!JSON.stringify(published.body).includes(org)&&!JSON.stringify(published.body).includes('headers'));
  await runtime.$queryRaw`SELECT pulse_public_status(${configs.pages.slug})`;
  check('public helper scope cannot leak into subsequent tenant reads',(await runtime.monitorTarget.findMany({where:{id:target.id}})).length===0);
  check('duplicate public slug returns conflict',(await call('/monitors/settings/pages',owner,org,'POST',configs.pages)).status===409);
  const page=created.find(x=>x.kind==='pages')!;
  await call(`/monitors/settings/pages/${page.id}`,owner,org,'PATCH',{enabled:false});
  check('disabled page immediately becomes 404',(await call('/status-pages/'+configs.pages.slug)).status===404);
  const now=Date.now();await admin.monitorTarget.update({where:{id:target.id},data:{createdAt:new Date(now-7200000)}});
  await admin.probeResult.createMany({data:[{targetId:target.id,organizationId:org,time:new Date(now-3600000),ok:true,status:'UP'},{targetId:target.id,organizationId:org,time:new Date(now-1800000),ok:false,status:'DOWN'}]});
  const report=await call(`/monitors/targets/${target.id}/sla?hours=2`,owner,org);
  check('time-weighted SLA counts elapsed time and unknown',report.status===200&&report.body.unknownMs>3500000&&report.body.uptimePercent>24&&report.body.uptimePercent<26);
  const window=created.find(x=>x.kind==='maintenance')!;
  await call(`/monitors/settings/maintenance/${window.id}`,owner,org,'PATCH',{startsAt:new Date(now-900000).toISOString(),endsAt:new Date(now+900000).toISOString()});
  const maintained=await call(`/monitors/targets/${target.id}/sla?hours=2`,owner,org);
  check('UTC maintenance exclusion is correct on Asia/Shanghai database',maintained.body.maintenanceMs>=900000&&maintained.body.maintenanceMs<920000);
  const overlap=await call('/monitors/settings/maintenance',owner,org,'POST',{targetId:target.id,startsAt:new Date(now-600000).toISOString(),endsAt:new Date(now+600000).toISOString()});
  created.push({kind:'maintenance',id:overlap.body.id});
  const union=await call(`/monitors/targets/${target.id}/sla?hours=2`,owner,org);
  check('overlapping maintenance is excluded only once',union.body.maintenanceMs>=900000&&union.body.maintenanceMs<940000);
  await call(`/monitors/settings/pages/${page.id}`,owner,org,'PATCH',{enabled:true});
  const current=await call('/status-pages/'+configs.pages.slug);
  check('public page marks actual UTC maintenance',current.body.components[0].status==='MAINTENANCE');
  check('SLA cross-tenant target denied',(await call(`/monitors/targets/${target.id}/sla`,foreign,other)).status===404);
  check('invalid report range rejected',(await call(`/monitors/targets/${target.id}/sla?hours=999999`,owner,org)).status===400);
  check('settings changes produce actor and trace audit',await admin.operLog.count({where:{organizationId:org,actorId:{not:null},resourceId:channel.id,traceId:{not:''}}})>0);
 } finally {
  for(const row of created.reverse()){const r=await call(`/monitors/settings/${row.kind}/${row.id}`,owner,org,'DELETE');check(row.kind+' delete succeeds',r.status===200);}
  for(const [t,token,orgId] of [[target,owner,org],[foreignTarget,foreign,other]] as const){await call(`/monitors/targets/${t.id}/pause`,token,orgId,'POST');await call(`/monitors/targets/${t.id}`,token,orgId,'DELETE');}
 }
 console.log(`${checks.length}/${checks.length} passed`);
}
main().catch(e=>{checks.push({name:'uncaught failure',status:'FAILED',error:e.message});console.error(e);process.exitCode=1;}).finally(async()=>{writeFileSync('../../evidence/features-2026-11-02.json',JSON.stringify({environment:'isolated synthetic PostgreSQL, real local API, no external delivery',checks},null,2));await admin.$disconnect();await runtime.$disconnect();});
