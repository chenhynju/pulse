import 'dotenv/config';
import {PrismaClient} from '@prisma/client';
if(!process.env.DATABASE_ADMIN_URL)throw new Error('Administrator URL required');
const p=new PrismaClient({datasources:{db:{url:process.env.DATABASE_ADMIN_URL}}});
async function main(){const raw=process.env.PROBE_RETENTION_MONTHS;if(!raw){console.log('Retention disabled: no configured policy');return;}const months=Number(raw);if(!Number.isInteger(months)||months<1||months>120)throw new Error('Retention months must be 1..120');
const cutoff=new Date();cutoff.setUTCDate(1);cutoff.setUTCHours(0,0,0,0);cutoff.setUTCMonth(cutoff.getUTCMonth()-months);
const candidates=await p.$queryRaw<{name:string;end_at:Date}[]>`SELECT c.relname AS name,(regexp_match(pg_get_expr(c.relpartbound,c.oid),$rx$TO [(]'([^']+)'$rx$))[1]::timestamptz AS end_at FROM pg_inherits i JOIN pg_class c ON c.oid=i.inhrelid WHERE i.inhparent='mon_probe_result'::regclass`;
if(candidates.some(c=>!c.end_at||!Number.isFinite(+c.end_at)))throw new Error('Cannot parse partition boundary; refusing cleanup');
console.log('Candidate partitions:',JSON.stringify(candidates.filter(c=>+c.end_at<=+cutoff)));
if(process.env.PULSE_RETENTION_DROP_APPROVED!=='true'){console.log('DRY_RUN: retain at least '+months+' months; cutoff='+cutoff.toISOString());return;}
console.log(await p.$queryRaw`SELECT pulse_drop_partitions_before(${cutoff}::timestamptz)`);}
let running=false;
async function run(){if(running)return;running=true;try{await main();}catch(e){console.error((e as Error).message);if(!process.argv.includes('--watch'))process.exitCode=1;}finally{await p.$disconnect();running=false;}}
void run();
if(process.argv.includes('--watch')){const timer=setInterval(()=>void run(),86400000);for(const signal of ['SIGTERM','SIGINT'] as const)process.once(signal,()=>{clearInterval(timer);void p.$disconnect().then(()=>process.exit(0));});}
