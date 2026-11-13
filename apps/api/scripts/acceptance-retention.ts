import 'dotenv/config';
import {PrismaClient} from '@prisma/client';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
const p=new PrismaClient({datasources:{db:{url:process.env.DATABASE_ADMIN_URL}}}),runtime=new PrismaClient();
const checks:{name:string;status:string;error?:string}[]=[];
function check(name:string,value:unknown){checks.push({name,status:value?'PASSED':'FAILED'});assert.ok(value,name);console.log('PASS',name);}
async function main(){
 if(!new URL(process.env.DATABASE_URL!).pathname.includes('pulse_review_'))throw new Error('Disposable review database required');
 const bounds=await p.$queryRaw<{end_at:Date}[]>`SELECT (regexp_match(pg_get_expr(c.relpartbound,c.oid),$rx$TO [(]'([^']+)'$rx$))[1]::timestamptz AS end_at FROM pg_inherits i JOIN pg_class c ON c.oid=i.inhrelid WHERE i.inhparent='mon_probe_result'::regclass`;
 check('retention parses actual timezone-bearing partition bounds',bounds.length>=3&&bounds.every(b=>b.end_at&&Number.isFinite(+b.end_at)));
 check('fixture cutoff has no existing eligible partitions',bounds.every(b=>+b.end_at>+new Date('2000-03-01Z')));
 try {
  await p.$transaction(async tx=>{
   await tx.$executeRawUnsafe("CREATE TABLE public.mon_probe_result_retention_test PARTITION OF public.mon_probe_result FOR VALUES FROM ('2000-01-01T00:00:00Z') TO ('2000-02-01T00:00:00Z')");
   const result=await tx.$queryRaw<{n:number}[]>`SELECT pulse_drop_partitions_before('2000-03-01Z'::timestamptz) AS n`;
   check('cleanup drops exactly the owned empty expired fixture',result[0].n===1);
   throw new Error('ROLLBACK_RETENTION_FIXTURE');
  });
 }catch(e){if((e as Error).message!=='ROLLBACK_RETENTION_FIXTURE')throw e;}
 const after=await p.$queryRaw<{name:string|null}[]>`SELECT to_regclass('public.mon_probe_result_retention_test')::text AS name`;
 check('fixture transaction rolls back without leaving a partition',after[0].name===null);
 await assert.rejects(()=>runtime.$queryRaw`SELECT pulse_drop_partitions_before('2000-03-01Z'::timestamptz)`);check('runtime cannot execute destructive retention',true);
 await assert.rejects(()=>p.$queryRaw`SELECT pulse_drop_partitions_before('2099-01-01Z'::timestamptz)`);check('retention refuses unsafe future cutoff',true);
}
main().catch(e=>{checks.push({name:'uncaught failure',status:'FAILED',error:e.message});console.error(e);process.exitCode=1;}).finally(async()=>{writeFileSync('../../evidence/retention-2026-11-02.json',JSON.stringify({environment:'isolated synthetic DB; empty owned partition, DDL rolled back; no existing data deleted',checks},null,2));await p.$disconnect();await runtime.$disconnect();});
