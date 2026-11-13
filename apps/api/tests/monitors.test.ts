import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ValidationPipe } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CreateTargetDto, UpdateTargetDto } from '../src/modules/monitors/dto/monitor.dto';
import { validateTarget } from '../src/modules/monitors/target-policy';
import { MonitorsService } from '../src/modules/monitors/monitors.service';
const org:any={organizationId:'org'};
const req:any={traceId:'test'};
for (const [type,endpoint] of [['HTTP','https://example.com/health'],['TCP','db.internal:5432'],['TLS','example.com'],['DNS','localhost'],['TCP','[::1]:80']]) test(`valid ${type} ${endpoint}`,()=>validateTarget(type,endpoint));
for (const [type,endpoint] of [['HTTP','file:///etc/passwd'],['HTTP','http://user:pass@host'],['TCP','host'],['TCP','[::1]:99999'],['DNS','https://host'],['DNS','host:53'],['TLS','  ']]) test(`reject ${type} ${endpoint}`,()=>assert.throws(()=>validateTarget(type,endpoint)));
test('reject malformed headers',()=>{assert.throws(()=>validateTarget('HTTP','https://example.com',{'X-Test':42}));assert.throws(()=>validateTarget('HTTP','https://example.com',{'X-Test':'a\r\nb'}));});
test('DTO rejects unknown fields and invalid status codes', async()=>{
 const pipe=new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true});
 for(const body of [{type:'HTTP'},{intervalSec:0},{timeoutMs:1},{expectedStatuses:[999]},{name:null},{endpoint:null},{intervalSec:null}]) await assert.rejects(()=>pipe.transform(body,{type:'body',metatype:UpdateTargetDto}));
 await pipe.transform({expectedText:null,headers:null,body:null},{type:'body',metatype:UpdateTargetDto});
 await pipe.transform({name:'test',type:'HTTP',endpoint:'http://localhost'},{type:'body',metatype:CreateTargetDto});
});
test('service clears nullable fields, tenant scopes queries and records audit',async()=>{
 let write:any; let audit:any;
 const tx:any={monitorTarget:{findFirst:async(args:any)=>{assert.equal(args.where.organizationId,'org');return {id:'target',type:'HTTP',endpoint:'http://localhost',intervalSec:60};},update:async(args:any)=>{write=args.data;return args.data;}}};
 const service=new MonitorsService({withOrg:async(id:string,fn:any)=>{assert.equal(id,'org');return fn(tx);}} as any,{record:async(_:any,v:any)=>{audit=v;}} as any);
 await service.update('target',{headers:null,body:null,expectedText:null},org,{id:'actor'},req);
 assert.equal(write.headers,Prisma.DbNull);assert.equal(write.body,null);assert.equal(write.expectedText,null);assert.equal(audit.traceId,'test');
});
test('results select newest bounded sample and return chronological data',async()=>{
 const tx:any={monitorTarget:{findFirst:async()=>({id:'target'})},probeResult:{findMany:async(args:any)=>{assert.equal(args.orderBy[0].time,'desc');assert.equal(args.where.organizationId,'org');assert.equal(args.take,2000);return [{id:'new'},{id:'old'}];}}};
 const service=new MonitorsService({withOrg:async(_:any,fn:any)=>fn(tx)} as any,{} as any);
 assert.deepEqual(await service.results('target',org,'60','9999'),[{id:'old'},{id:'new'}]);
});
test('foreign/missing target rejected; active target cannot be deleted',async()=>{
 let target:any=null;
 const service=new MonitorsService({withOrg:async(_:any,fn:any)=>fn({$queryRaw:async()=>[],monitorTarget:{findFirst:async()=>target}})} as any,{} as any);
 await assert.rejects(()=>service.detail('foreign',org),{status:404});
 target={status:'ACTIVE'};
 await assert.rejects(()=>service.remove('target',org,{id:'actor'},req),{status:409});
});

import { targetPayload, errorMessage } from '../../web/src/lib/monitors';
test('web form omits immutable type and explicitly clears optional fields',()=>{
 const form={name:' test ',type:'HTTP',endpoint:' http://localhost ',method:'GET',intervalSec:60,timeoutMs:1000,expectedText:'',headers:'',body:''};
 const value=targetPayload(form,true);assert.equal('type' in value,false);assert.equal(value.headers,null);assert.equal(value.expectedText,null);assert.equal(value.body,null);assert.equal(value.endpoint,'http://localhost');
 assert.equal(targetPayload(form,false).type,'HTTP');
 for(const headers of ['[]','null','{"x":42}','bad']) assert.throws(()=>targetPayload({...form,headers},true));
 assert.equal(errorMessage({response:{data:{message:['one','two']}}},'fallback'),'one；two');
});

import { auditTarget } from '../src/modules/monitors/target-policy';
test('audit redacts credentials in URL query, headers, body and text assertions',()=>{
 const value=JSON.stringify(auditTarget({endpoint:'https://example.com/?key=secret#private',headers:{Authorization:'token'},body:'private',expectedText:'sensitive'}));
 for(const secret of ['secret','token','private','sensitive']) assert.equal(value.includes(secret),false);
});
