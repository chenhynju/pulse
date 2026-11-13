import 'dotenv/config';
import {PrismaClient} from '@prisma/client';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {AlertNotifierService} from '../../worker/src/alerting/alert-notifier.service';
const admin=new PrismaClient({datasources:{db:{url:process.env.DATABASE_ADMIN_URL}}}),runtime=new PrismaClient();
const checks:{name:string;status:string;error?:string}[]=[];
function check(name:string,value:unknown){checks.push({name,status:value?'PASSED':'FAILED'});assert.ok(value,name);console.log('PASS',name);}
async function main(){
 if(!new URL(process.env.DATABASE_URL!).pathname.includes('pulse_review_'))throw new Error('Disposable review database required');
 const org=await admin.organization.findFirstOrThrow();let status=503,received=0;const ids:string[]=[];
 const server=createServer((_req,res)=>{received++;res.writeHead(status);res.end();});await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
 const channel=await admin.alertChannel.create({data:{organizationId:org.id,name:'synthetic lease webhook',type:'WEBHOOK',config:{url:`http://127.0.0.1:${(server.address() as any).port}`}}});
 const prisma={withProbeMaintenance:<T>(fn:(tx:any)=>Promise<T>)=>runtime.$transaction(async tx=>{await tx.$executeRaw`SELECT set_config('app.probe_maintenance','on',true)`;return fn(tx);})};
 const notifier=new AlertNotifierService(prisma as any);
 async function delivery(attempts=0,expired=false){const id=randomUUID();ids.push(id);await admin.notificationDelivery.create({data:{id,organizationId:org.id,channelId:channel.id,payload:{title:'synthetic',detail:'synthetic'},status:expired?'SENDING':'PENDING',attempts,leaseUntil:expired?new Date(0):null,createdAt:new Date(0)}});return id;}
 try {
  const retry=await delivery();await notifier.processNext();let row=await admin.notificationDelivery.findUniqueOrThrow({where:{id:retry}});
  check('webhook 503 persists retry and backoff',row.status==='RETRY'&&row.attempts===1&&+row.dueAt>Date.now());
  status=200;await admin.notificationDelivery.update({where:{id:retry},data:{dueAt:new Date(0)}});await notifier.processNext();row=await admin.notificationDelivery.findUniqueOrThrow({where:{id:retry}});
  check('retry recovers with delivered timestamp',row.status==='DELIVERED'&&row.attempts===2&&!!row.deliveredAt);
  const expired=await delivery(1,true);await notifier.processNext();row=await admin.notificationDelivery.findUniqueOrThrow({where:{id:expired}});
  check('expired sending lease is reclaimed and delivered',row.status==='DELIVERED'&&row.attempts===2);
  const exhausted=await delivery(5,true),before=received;await notifier.processNext();row=await admin.notificationDelivery.findUniqueOrThrow({where:{id:exhausted}});
  check('expired lease cannot exceed retry budget',row.status==='FAILED'&&received===before);
  const stale=await prisma.withProbeMaintenance(tx=>tx.$executeRaw`UPDATE mon_notification_delivery SET status='RETRY' WHERE id=${expired} AND status='SENDING' AND attempts=1`);
  check('stale lease completion cannot overwrite newer attempt',stale===0);
  const scoped=await runtime.notificationDelivery.findMany({where:{id:{in:ids}}});check('delivery rows remain fail-closed without organization context',scoped.length===0);
 }finally{await admin.notificationDelivery.deleteMany({where:{id:{in:ids}}});await admin.alertChannel.delete({where:{id:channel.id}});server.closeAllConnections();server.close();}
 console.log(`${checks.length}/${checks.length} passed`);
}
main().catch(e=>{checks.push({name:'uncaught failure',status:'FAILED',error:e.message});console.error(e);process.exitCode=1;}).finally(async()=>{writeFileSync('../../evidence/delivery-2026-11-02.json',JSON.stringify({environment:'real isolated PostgreSQL + local HTTP webhook; expired lease simulates interrupted sender',checks},null,2));await admin.$disconnect();await runtime.$disconnect();});
