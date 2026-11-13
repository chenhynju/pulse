import 'dotenv/config';
import {PrismaClient} from '@prisma/client';
if(!process.env.DATABASE_ADMIN_URL)throw new Error('Administrator URL required');
const p=new PrismaClient({datasources:{db:{url:process.env.DATABASE_ADMIN_URL}}});
p.$queryRaw`SELECT pulse_prepare_partitions()::text`.then(()=>console.log('Current/future partitions and timezone gaps prepared')).catch(e=>{console.error(e);process.exitCode=1}).finally(()=>p.$disconnect());
