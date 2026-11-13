import 'dotenv/config';
import { spawnSync } from 'node:child_process';
if (!process.env.DATABASE_ADMIN_URL) throw new Error('DATABASE_ADMIN_URL is required; runtime DATABASE_URL must remain unprivileged');
const command = process.argv.includes('--dev') ? 'dev' : 'deploy';
const result = spawnSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', command], {
  stdio: 'inherit', env: {...process.env, DATABASE_URL: process.env.DATABASE_ADMIN_URL},
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
