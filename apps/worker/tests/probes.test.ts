import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import {gzipSync} from 'node:zlib';
import { probeHttp } from '../src/prober/http.prober';
import { probeTcp, parseHostPort } from '../src/prober/tcp.prober';
import { probeTls } from '../src/prober/tls.prober';
import { probeDns } from '../src/prober/dns.prober';
import { redisConnection, PROBE_QUEUE, probeConcurrency } from '../src/queue/queue.constants';
import { AlertEvaluatorService } from '../src/alerting/alert-evaluator.service';
const spec = (endpoint: string, extra = {}): any => ({ endpoint, type: 'HTTP', timeoutMs: 2000, followRedirects: false, expectedStatuses: [], ...extra });
test('queue contract and Redis ACL/TLS/database', () => {
  assert.ok(!PROBE_QUEUE.includes(':'));
  const previousConcurrency = process.env.PROBE_CONCURRENCY;
  try { process.env.PROBE_CONCURRENCY='3'; assert.equal(probeConcurrency(),3); process.env.PROBE_CONCURRENCY='0'; assert.throws(probeConcurrency); }
  finally { if(previousConcurrency === undefined) delete process.env.PROBE_CONCURRENCY; else process.env.PROBE_CONCURRENCY=previousConcurrency; }
  const previous = process.env.REDIS_URL;
  process.env.REDIS_URL = 'rediss://worker:p%40ss@localhost:6380/3';
  try { assert.deepEqual(redisConnection(), {host:'localhost',port:6380,username:'worker',password:'p@ss',db:3,tls:{},maxRetriesPerRequest:null}); }
  finally { if (previous === undefined) delete process.env.REDIS_URL; else process.env.REDIS_URL = previous; }
});
test('HTTP real socket: success, mismatch, text, redirect, timeout, default GET', async (t) => {
  const server = createServer((req, res) => {
    if (req.url === '/slow') return;
    if (req.url === '/redirect') { res.writeHead(302,{location:'/ok'}); res.end(); return; }
    res.writeHead(req.url === '/fail' ? 503 : 200); res.end('healthy');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  for (const [name, path, extra, expected] of [
    ['UP','/ok',{},null], ['bad status','/fail',{},'STATUS_MISMATCH'],
    ['custom status','/fail',{expectedStatuses:[503]},null],
    ['text match','/ok',{expectedText:'healthy'},null], ['text mismatch','/ok',{expectedText:'missing'},'TEXT_MISMATCH'],
    ['redirect','/redirect',{followRedirects:true},null], ['timeout','/slow',{timeoutMs:50},'TIMEOUT'],
    ['default GET ignores stored body','/ok',{body:'old body'},null],
    ['HEAD ignores expected text','/ok',{method:'HEAD',expectedText:'not present'},null],
  ] as const) await t.test(name, async () => { const result = await probeHttp(spec(base+path,extra)); assert.equal(result.errorCode,expected); assert.equal(result.ok,expected===null); assert.equal(typeof result.latencyMs,'number'); });
  await t.test('TCP UP',async()=>assert.equal((await probeTcp(spec(`127.0.0.1:${(server.address() as any).port}`))).ok,true));
  await t.test('TLS protocol error',async()=>assert.equal((await probeTls(spec(`127.0.0.1:${(server.address() as any).port}`))).ok,false));
});
test('TCP invalid endpoints and DNS resolution', async () => {
  assert.equal(parseHostPort('host:0'),null); assert.equal(parseHostPort('host:65536'),null);
  assert.deepEqual(parseHostPort('[::1]:443'),{host:'::1',port:443});
  assert.equal((await probeTcp(spec('missing-port'))).errorCode,'BAD_ENDPOINT');
  assert.equal((await probeDns(spec('localhost'))).ok,true);
  assert.equal((await probeDns(spec('[::1]'))).resolvedAddress,'::1');
});

test('HTTP phase timings and cross-origin redirects do not forward credentials',async(t)=>{
 let received:unknown;
 const destination=createServer((req,res)=>{received=req.headers.authorization;setTimeout(()=>res.end('ok'),20);});
 await new Promise<void>(r=>destination.listen(0,'127.0.0.1',r));
 const source=createServer((_req,res)=>{res.writeHead(302,{location:`http://127.0.0.1:${(destination.address() as any).port}`});res.end();});
 await new Promise<void>(r=>source.listen(0,'127.0.0.1',r));
 t.after(()=>{source.closeAllConnections();source.close();destination.closeAllConnections();destination.close();});
 const result=await probeHttp(spec(`http://localhost:${(source.address() as any).port}`,{followRedirects:true,headers:{Authorization:'synthetic-private'},expectedText:'ok'}));
 assert.equal(result.ok,true);assert.equal(received,undefined);assert.equal(typeof result.tcpConnectMs,'number');assert.ok(result.ttfbMs!>=15);assert.equal(result.tlsHandshakeMs,null);assert.equal(result.certExpiresAt,null);
});

test('HTTP bounded text assertion rejects oversized body',async(t)=>{
 const server=createServer((_req,res)=>res.end('x'.repeat(1024*1024+1)));await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close();});
 assert.equal((await probeHttp(spec(`http://127.0.0.1:${(server.address() as any).port}`,{expectedText:'missing'}))).errorCode,'BODY_TOO_LARGE');
});
test('HTTP assertions decode compressed text with a bounded output',async(t)=>{
 const server=createServer((_req,res)=>{res.setHeader('content-encoding','gzip');res.end(gzipSync('healthy'));});await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close();});
 assert.equal((await probeHttp(spec(`http://127.0.0.1:${(server.address() as any).port}`,{expectedText:'healthy'}))).ok,true);
});
test('recovery notification is emitted only on actual FIRING → RESOLVED transition', async () => {
  let state = 'FIRING', sent = 0;
  const tx: any = { $executeRaw:async()=>0, alertEvent: { findUnique: async()=>({id:'event',status:state}),update:async()=>{state='RESOLVED';},count:async()=>0 },incident:{findFirst:async()=>null} };
  const evaluator = new AlertEvaluatorService({withProbeMaintenance:async(fn:any)=>fn(tx)} as any,{enqueue:async()=>{sent++;},dispatch:async()=>{sent++;}} as any);
  const rule:any={id:'rule',organizationId:'org',targetId:'target',type:'FAILURE_CONSECUTIVE'};
  await (evaluator as any).resolve(rule,{name:'test',endpoint:'local'},{});
  await (evaluator as any).resolve(rule,{name:'test',endpoint:'local'},{});
  assert.equal(sent,1);
});

for (const [type, rows, outcome, threshold, expected] of [
 ['FAILURE_CONSECUTIVE',[{ok:false},{ok:false}],{ok:false},null,'FIRE'],
 ['FAILURE_CONSECUTIVE',[{ok:true},{ok:false}],{ok:true},null,'RESOLVE'],
 ['FAILURE_CONSECUTIVE',[],{ok:false},null,null],
 ['LATENCY_P95',[{latencyMs:200},{latencyMs:5}],{latencyMs:200},100,'FIRE'],
 ['LATENCY_P95',[{latencyMs:5}],{latencyMs:5},100,'RESOLVE'],
 ['UPTIME_PERCENT',[{ok:false},{ok:true}],{},9900,'FIRE'],
 ['UPTIME_PERCENT',[{ok:true}],{},9900,'RESOLVE'],
 ['STATUS_CHANGE',[{status:'UP'},{status:'DOWN'},{status:'UP'}],{},null,'FIRE'],
 ['STATUS_CHANGE',[{status:'UP'},{status:'UP'}],{},null,'RESOLVE'],
 ['CERT_EXPIRY',[],{certExpiresAt:new Date(Date.now()+86400000)},14,'FIRE'],
 ['CERT_EXPIRY',[],{certExpiresAt:new Date(Date.now()+90*86400000)},14,'RESOLVE'],
] as const) test(`rule ${type} → ${expected} (${JSON.stringify(rows)})`,async()=>{
 const evaluator=new AlertEvaluatorService({withProbeMaintenance:async(fn:any)=>fn({probeResult:{findMany:async()=>rows}})} as any,{} as any);
 assert.equal(await (evaluator as any).assess({type,threshold,consecutive:2,organizationId:'org'},'target',outcome),expected);
});

import { ProbeProcessor } from '../src/prober/probe.processor';
import { ProbeSchedulerService } from '../src/queue/probe-scheduler.service';
test('late result after pause/delete is discarded',async()=>{
 let writes=0;
 const processor=new ProbeProcessor({withProbeMaintenance:async(fn:any)=>fn({monitorTarget:{updateMany:async(args:any)=>{assert.equal(args.where.organizationId,'org');assert.equal(args.where.status,'ACTIVE');return {count:0};}},probeResult:{create:async()=>{writes++;}}})} as any,{} as any);
 assert.equal(await (processor as any).persist('org','target',{}),false);assert.equal(writes,0);
});
test('maintenance keeps observations but suppresses alert evaluation',async()=>{
 let saved=0,alerts=0;
 const server=createServer((_,res)=>res.end('ok'));await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
 try {
  const processor:any=new ProbeProcessor({} as any,{evaluateOutcome:async()=>{alerts++;}} as any);
  processor.loadTargetContext=async()=>({spec:{...spec(`http://127.0.0.1:${(server.address() as any).port}`),status:'ACTIVE',organizationId:'org'},inMaintenance:true});
  processor.persist=async()=>{saved++;return true;};
  await processor.handle({data:{targetId:'target'}});assert.equal(saved,1);assert.equal(alerts,0);
 } finally {server.closeAllConnections();server.close();}
});
test('scheduler adds new targets, updates intervals and removes obsolete jobs',async()=>{
 const added:any[]=[],removed:any[]=[];
 const scheduler:any=new ProbeSchedulerService({preparePartitions:async()=>{},withProbeMaintenance:async(fn:any)=>fn({monitorTarget:{findMany:async()=>[{id:'new',intervalSec:5},{id:'changed',intervalSec:10}]}})} as any);
 scheduler.queue={client:Promise.resolve({set:async()=>{},expire:async()=>{}}),getRepeatableJobs:async()=>[{name:'changed',every:5000,key:'old-interval'},{name:'deleted',every:5000,key:'obsolete'}],add:async(...args:any[])=>{added.push(args);},removeRepeatableByKey:async(key:any)=>{removed.push(key);}};
 await Promise.all([scheduler.sync(),scheduler.sync()]);assert.equal(added.length,2);assert.deepEqual(removed,['old-interval','obsolete']);assert.equal(added[1][2].repeat.every,10000);
});
for(const state of ['FIRING','RESOLVED']) test(`alert dedupe/cooldown ${state}`,async()=>{
 let sent=0;
 const tx:any={$executeRaw:async()=>0,alertEvent:{findUnique:async()=>({id:'event',status:state,resolvedAt:new Date()}),update:async()=>({id:'event'})}};
 const evaluator:any=new AlertEvaluatorService({withProbeMaintenance:async(fn:any)=>fn(tx)} as any,{enqueue:async()=>{sent++;},dispatch:async()=>{sent++;}} as any);
 await evaluator.fire({organizationId:'org',targetId:'target',id:'rule',type:'FAILURE_CONSECUTIVE',cooldownMin:5},{name:'test',endpoint:'local'},{});assert.equal(sent,0);
});
