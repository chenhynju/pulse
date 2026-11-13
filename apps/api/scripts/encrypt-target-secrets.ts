import 'dotenv/config';
import {PrismaClient,Prisma} from '@prisma/client';
const {seal}=require('../../../packages/target-secrets');
if(!process.env.DATABASE_ADMIN_URL)throw new Error('DATABASE_ADMIN_URL is required');
const p=new PrismaClient({datasources:{db:{url:process.env.DATABASE_ADMIN_URL}}});
async function main(){let changed=0;for(const t of await p.monitorTarget.findMany()){
 const headers=t.headers && !('$pulseSecret' in (t.headers as object)) ? {$pulseSecret:seal(t.headers)} : t.headers;
 const body=t.body && !t.body.startsWith('pulse:v1:') ? seal(t.body) : t.body;
 if(headers!==t.headers || body!==t.body){await p.monitorTarget.update({where:{id:t.id},data:{headers:headers??Prisma.DbNull,body}});changed++;}
}console.log('Encrypted target records:',changed);
let channels=0;for(const channel of await p.alertChannel.findMany()){
 if(channel.config&&typeof channel.config==='object'&&!('$pulseSecret' in channel.config)){
  await p.alertChannel.update({where:{id:channel.id},data:{config:{$pulseSecret:seal(channel.config)}}});channels++;
 }
}console.log('Encrypted channel records:',channels);}
main().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>p.$disconnect());
