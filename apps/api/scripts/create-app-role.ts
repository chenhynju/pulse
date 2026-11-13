/** Bootstrap a non-owner application login from explicit environment URLs. */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
if (!process.env.DATABASE_ADMIN_URL || !process.env.DATABASE_URL) throw new Error('DATABASE_ADMIN_URL and DATABASE_URL are required');
const adminUrl = new URL(process.env.DATABASE_ADMIN_URL);
const appUrl = new URL(process.env.DATABASE_URL);
const role = decodeURIComponent(appUrl.username);
const owner = decodeURIComponent(adminUrl.username);
if (!role || role === owner) throw new Error('Application role must differ from database administrator');
const ident = (v:string) => '"' + v.replace(/"/g, '""') + '"';
const literal = (v:string) => "'" + v.replace(/'/g, "''") + "'";
const prisma = new PrismaClient({datasources:{db:{url:process.env.DATABASE_ADMIN_URL}}});
async function main() {
  const existing = await prisma.$queryRaw<{rolname:string}[]>`SELECT rolname FROM pg_roles WHERE rolname=${role}`;
  const password = decodeURIComponent(appUrl.password);
  if (!password) throw new Error('Application password must be provided in DATABASE_URL');
  await prisma.$executeRawUnsafe(`${existing.length ? 'ALTER' : 'CREATE'} ROLE ${ident(role)} LOGIN PASSWORD ${literal(password)} NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE INHERIT`);
  await prisma.$executeRawUnsafe(`GRANT pulse_runtime TO ${ident(role)} WITH INHERIT TRUE`);
  await prisma.$executeRawUnsafe(`REVOKE CREATE ON SCHEMA public FROM ${ident(role)}`);
  await prisma.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO ${ident(role)}`);
  await prisma.$executeRawUnsafe(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${ident(role)}`);
  await prisma.$executeRawUnsafe(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${ident(role)}`);
  await prisma.$executeRawUnsafe(`ALTER DEFAULT PRIVILEGES FOR ROLE ${ident(owner)} IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${ident(role)}`);
  await prisma.$executeRawUnsafe(`ALTER DEFAULT PRIVILEGES FOR ROLE ${ident(owner)} IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ${ident(role)}`);
  console.log('Application database role prepared; run enable-rls before starting the API.');
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>prisma.$disconnect());
