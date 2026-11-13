import 'dotenv/config';
import {PrismaClient} from '@prisma/client';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
const app=new PrismaClient(),admin=new PrismaClient({datasources:{db:{url:process.env.DATABASE_ADMIN_URL}}});
const checks:{name:string;status:string;error?:string}[]=[];
async function check(name:string,fn:()=>Promise<unknown>) {try {await fn();checks.push({name,status:'PASSED'});console.log('PASS',name);}catch(e){checks.push({name,status:'FAILED',error:(e as Error).message});throw e;}}
async function main(){
 if(!new URL(process.env.DATABASE_URL!).pathname.includes('pulse_review_'))throw new Error('Only disposable pulse_review_ databases allowed');
 await check('runtime security startup contract',async()=>{await app.$queryRaw`SELECT pulse_assert_runtime_security()::text`;});
 await check('runtime cannot disable RLS',async()=>{await assert.rejects(()=>app.$executeRawUnsafe('ALTER TABLE mon_target DISABLE ROW LEVEL SECURITY'));});
 await check('runtime cannot create arbitrary tables',async()=>{await assert.rejects(()=>app.$executeRawUnsafe('CREATE TABLE public.unsafe_test(id int)'));});
 await check('runtime automatically prepares current + future partitions',async()=>{await app.$queryRaw`SELECT pulse_prepare_partitions()::text`;const rows=await admin.$queryRaw<any[]>`SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity FROM pg_inherits i JOIN pg_class c ON c.oid=i.inhrelid WHERE inhparent='mon_probe_result'::regclass`;assert.ok(rows.length>=3);assert.ok(rows.every(r=>r.relrowsecurity&&r.relforcerowsecurity));});
 const role=decodeURIComponent(new URL(process.env.DATABASE_URL!).username);
 const org=await admin.organization.findFirstOrThrow();
 const at=new Date();
 await admin.probeResult.create({data:{organizationId:org.id,targetId:'rls-positive-control',time:at,ok:true,status:'UP'}});
 const children=await admin.$queryRaw<{name:string}[]>`SELECT c.relname as name FROM pg_inherits i JOIN pg_class c ON c.oid=i.inhrelid WHERE inhparent='mon_probe_result'::regclass`;
 for(const {name} of children){assert.match(name,/^mon_probe_result_(?:[0-9]{4}_[0-9]{2}|gap_[0-9]{8}_[0-9]{6})$/);await admin.$executeRawUnsafe(`GRANT SELECT ON "${name}" TO "${role.replace(/"/g,'""')}"`);
 await check('partition RLS with explicit SELECT: '+name,async()=>{const result=await app.$queryRawUnsafe<any[]>(`SELECT count(*)::int AS count FROM "${name}"`);assert.equal(result[0].count,0);});}
 await check('RLS positive control: authorized context sees own row',async()=>{const count=await app.$transaction(async tx=>{await tx.$executeRaw`SELECT set_config('app.current_org_id',${org.id},true)`;return tx.probeResult.count({where:{targetId:'rls-positive-control'}});});assert.ok(count>=1);});
 await check('UTC boundary writes route without a timezone gap',async()=>{
 const now=new Date(),time=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+2,1)-6*3600_000);
 await app.$transaction(async tx=>{await tx.$executeRaw`SELECT set_config('app.current_org_id',${org.id},true)`;const row=await tx.probeResult.create({data:{organizationId:org.id,targetId:'boundary-positive-control',time,ok:true,status:'UP'}});assert.equal(row.ok,true);await tx.probeResult.deleteMany({where:{id:row.id,time}});});
 });
 await check('startup fails if a migrated table loses RLS',async()=>{await admin.$executeRawUnsafe('ALTER TABLE mon_target DISABLE ROW LEVEL SECURITY');try{await assert.rejects(()=>app.$queryRaw`SELECT pulse_assert_runtime_security()::text`);}finally{await admin.$executeRawUnsafe('ALTER TABLE mon_target ENABLE ROW LEVEL SECURITY');}});
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{writeFileSync('../../evidence/security-2026-10-31.json',JSON.stringify({database:'isolated fresh migration + synthetic seed',checks},null,2));await app.$disconnect();await admin.$disconnect();});
