import 'reflect-metadata';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BillingLifecycleService} from '../src/modules/billing/billing-lifecycle.service';
import {HealthController} from '../src/modules/health/health.controller';
import {PlatformAdminGuard} from '../src/common/guards/platform-admin.guard';
import {MembershipsController} from '../src/modules/memberships/memberships.controller';
import {MonitorsService} from '../src/modules/monitors/monitors.service';
import {MonitorController} from '../src/modules/monitor/monitor.controller';
import {ConfigController} from '../src/modules/system/config.controller';
import {maskSensitive} from '../src/common/util/mask';

test('PAST_DUE retains grace across repeated scans',async()=>{
 let status='ACTIVE',updates=0;
 const tx:any={subscription:{findMany:async()=>[{id:'sub',organizationId:'org',status,currentPeriodEnd:new Date(Date.now()-86400000),cancelAtPeriodEnd:false}],update:async({data}:any)=>{status=data.status;updates++;}}};
 const service=new BillingLifecycleService({withBillingMaintenance:async(fn:any)=>fn(tx)} as any,{record:async()=>{}} as any,{emitToOrg:()=>{}} as any);
 await service.run();await service.run();assert.equal(status,'PAST_DUE');assert.equal(updates,1);
});
test('readiness returns 503 on degraded dependencies',async()=>{
 const controller=new HealthController({check:async()=>({status:'degraded'})} as any);
 await assert.rejects(()=>controller.ready(),{status:503});
});
test('tenant OWNER is not a platform administrator',async()=>{
 const guard=new PlatformAdminGuard({withUser:async(_:any,fn:any)=>fn({user:{findFirst:async()=>null}})} as any);
 await assert.rejects(()=>guard.canActivate({switchToHttp:()=>({getRequest:()=>({user:{id:'owner'},orgContext:{roleKeys:['OWNER']}})})} as any),{status:403});
});
test('platform controllers require PlatformAdminGuard',()=>{
 for(const controller of [MonitorController,ConfigController]) assert.ok(Reflect.getMetadata('__guards__',controller).includes(PlatformAdminGuard));
});
test('ADMIN cannot assign OWNER or exceed own grants',async()=>{
 for(const role of [{key:'OWNER',menus:[]},{key:'CUSTOM',menus:[{menu:{perms:'billing:change'}}]}]) {
 const tx:any={$executeRaw:async()=>0,membership:{findFirst:async()=>({roles:[]})},role:{findMany:async()=>[role]}};
 const controller=new MembershipsController({withOrg:async(_:any,fn:any)=>fn(tx)} as any,{} as any,{} as any);
 await assert.rejects(()=>controller.assignRoles('member',{roleIds:['role']},{organizationId:'org',roleKeys:['ADMIN'],perms:['member:assign-role']} as any,{id:'actor'},{} as any),{status:403});
 }
});
test('read-only target projections omit credentials',async()=>{
 const target={id:'target',headers:{Authorization:'example'},body:'example'};
 const tx:any={monitorTarget:{findMany:async()=>[target]},alertEvent:{findMany:async()=>[]},incident:{findMany:async()=>[]}};
 const service=new MonitorsService({withOrg:async(_:any,fn:any)=>fn(tx)} as any,{} as any);
 for(const value of [await service.list({organizationId:'org'} as any),(await service.overview({organizationId:'org'} as any)).targets]) {
 assert.equal('headers' in value[0],false);assert.equal('body' in value[0],false);
 }
});
test('key-value configuration audits mask sensitive values',()=>{
 assert.deepEqual(maskSensitive({key:'provider.api_key',value:'example'}),{key:'provider.api_key',value:'***'});
});

const targetSecrets=require('../../../packages/target-secrets');
test('target credentials are authenticated ciphertext at rest',()=>{
 const previous=process.env.TARGET_SECRET_KEY;process.env.TARGET_SECRET_KEY='0123456789abcdef'.repeat(4);
 try {const encrypted=targetSecrets.protect({headers:{Authorization:'sensitive-example'},body:'sensitive-body'});assert.ok(!JSON.stringify(encrypted).includes('sensitive'));assert.deepEqual(targetSecrets.reveal(encrypted),{headers:{Authorization:'sensitive-example'},body:'sensitive-body'});const tampered=encrypted.body.slice(0,-6)+'AAAAAA';assert.throws(()=>targetSecrets.open(tampered));}
 finally {if(previous===undefined)delete process.env.TARGET_SECRET_KEY;else process.env.TARGET_SECRET_KEY=previous;}
});
