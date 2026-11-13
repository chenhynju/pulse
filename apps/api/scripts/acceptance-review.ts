import 'dotenv/config';
import {PrismaClient} from '@prisma/client';import assert from 'node:assert/strict';import {writeFileSync} from 'node:fs';
const base=process.env.API_BASE??'http://localhost:3101/api/v1';
const admin=new PrismaClient({datasources:{db:{url:process.env.DATABASE_ADMIN_URL}}});
const checks:{name:string;status:string;error?:string}[]=[];
function check(name:string,value:unknown){checks.push({name,status:value?'PASSED':'FAILED'});assert.ok(value,name);console.log('PASS',name);}
async function call(path:string,token?:string,org?:string,method='GET',body?:unknown){const r=await fetch(base+path,{method,headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{}),...(org?{'x-organization-id':org}:{})},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,body:await r.json()};}
async function login(email:string){return (await call('/auth/login',undefined,undefined,'POST',{email,password:'Passw0rd!'})).body.accessToken;}
async function main(){
 if(!new URL(process.env.DATABASE_URL!).pathname.includes('pulse_review_'))throw new Error('Disposable review database required');
 const owner=await login('owner@acme.dev'),member=await login('member@acme.dev'),tenantAdmin=await login('admin@acme.dev');
 const profile=(await call('/users/me',owner)).body,org=profile.organizations[0].id;
 const contacts=await call('/conversations/contacts',member,org);
 check('ordinary member can select active tenant chat contacts',contacts.status===200 && contacts.body.some((u:any)=>u.email==='owner@acme.dev') && !contacts.body.some((u:any)=>u.email==='member@acme.dev' || u.email==='owner@globex.dev'));
 check('bad password returns a normal 401',(await call('/auth/login',undefined,undefined,'POST',{email:'owner@acme.dev',password:'wrong-password'})).status===401);
 for(const route of ['/monitor/online','/monitor/database','/monitor/jobs','/configs','/menus','/dict-types','/login-logs']) {
  check('tenant OWNER denied platform '+route,(await call(route,owner,org)).status===403);
  check('tenant ADMIN denied platform '+route,(await call(route,tenantAdmin,org)).status===403);
 }
 const superUser=await admin.user.findFirstOrThrow({where:{isPlatformAdmin:true}});const platform=await login(superUser.email);const platformOrg=(await call('/users/me',platform)).body.organizations[0].id;
 check('platform administrator retains platform access',(await call('/monitor/database',platform,platformOrg)).status===200);
 check('ordinary member cannot rename organization',(await call('/organizations',member,org,'PATCH',{name:'not-allowed'})).status===403);
 const memberships=await admin.membership.findMany({where:{organizationId:org},include:{user:true,roles:true}});
 const administrator=memberships.find(m=>m.user.email==='admin@acme.dev')!,reader=memberships.find(m=>m.user.email==='member@acme.dev')!;
 const ownerRole=await admin.role.findFirstOrThrow({where:{organizationId:org,key:'OWNER'}});
 check('ADMIN self-assignment to OWNER denied',(await call(`/members/${administrator.id}/roles`,tenantAdmin,org,'POST',{roleIds:[ownerRole.id]})).status===403);
 check('ADMIN cannot replace role grants',(await call(`/roles/${ownerRole.id}/menus`,tenantAdmin,org,'PUT',{menuIds:[]})).status===403);
 const notice=await call('/notices',owner,org,'POST',{title:'review draft',type:'NOTICE',content:'synthetic',status:'DISABLED'});
 check('disabled notice hidden from members',!(await call('/notices',member,org)).body.some((n:any)=>n.id===notice.body.id));
 check('disabled notice detail is hidden',(await call(`/notices/${notice.body.id}`,member,org)).status===404);await call(`/notices/${notice.body.id}`,owner,org,'DELETE');
 const target=(await call('/monitors/targets',owner,org,'POST',{name:'Review read-only target',type:'HTTP',endpoint:base+'/health/live',intervalSec:86400,headers:{Authorization:'synthetic-sensitive'},body:'synthetic-body'})).body;
 let roleId='';
 try {
  check('owner edit detail decrypts credentials',(await call(`/monitors/targets/${target.id}`,owner,org)).body.headers.Authorization==='synthetic-sensitive');
  const role=(await call('/roles',owner,org,'POST',{name:'Review reader',key:'REVIEW_READER'})).body;roleId=role.id;
  const menu=await admin.menu.findFirstOrThrow({where:{perms:'monitor:target:list'}});
  await call(`/roles/${roleId}/menus`,owner,org,'PUT',{menuIds:[menu.id]});
  await call(`/members/${reader.id}/roles`,owner,org,'POST',{roleIds:[roleId]});
  const detail=await call(`/monitors/targets/${target.id}`,member,org),overview=await call('/monitors/overview',member,org);
  check('read-only target detail omits credentials',detail.status===200&&!('headers' in detail.body)&&!('body' in detail.body));
  check('read-only overview omits credentials',overview.status===200&&overview.body.targets.every((t:any)=>!('headers' in t)&&!('body' in t)));
  check('read-only target mutation denied',(await call(`/monitors/targets/${target.id}`,member,org,'PATCH',{name:'denied'})).status===403);
  await call(`/monitors/targets/${target.id}/pause`,owner,org,'POST');
  await admin.probeResult.createMany({data:Array.from({length:1201},(_,i)=>({organizationId:org,targetId:target.id,time:new Date(Date.now()-7200000+i*1000),ok:true,status:'UP',latencyMs:10})) as any});
  const history=await call(`/monitors/targets/${target.id}/history?minutes=10080`,member,org);
  check('seven-day aggregate includes more than 1000 samples',history.status===200&&history.body.summary.probes>=1201&&history.body.points.length<=601);
 } finally {
  await admin.membershipRole.deleteMany({where:{membershipId:reader.id}});await admin.membershipRole.createMany({data:reader.roles.map(m=>({membershipId:reader.id,roleId:m.roleId}))});
  await call(`/monitors/targets/${target.id}/pause`,owner,org,'POST');await call(`/monitors/targets/${target.id}`,owner,org,'DELETE');if(roleId)await call(`/roles/${roleId}`,owner,org,'DELETE');
 }
 const swagger=await(await fetch(base.replace('/api/v1','')+'/api/docs-json')).json();check('Swagger paths include API prefix',!!swagger.paths['/api/v1/auth/login']);
 check('readiness has worker heartbeat',(await call('/health/ready')).body.checks.worker==='up');
}
main().catch(e=>{checks.push({name:'acceptance failure',status:'FAILED',error:e.message});console.error(e);process.exitCode=1}).finally(async()=>{writeFileSync('../../evidence/review-regressions-2026-10-31.json',JSON.stringify({environment:'isolated synthetic API + PostgreSQL',checks},null,2));await admin.$disconnect();});
