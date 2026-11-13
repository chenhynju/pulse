import 'dotenv/config';
import { spawnSync } from 'node:child_process';
// Compatibility command: policy definitions live in versioned migrations.
const result = spawnSync(process.execPath,[require.resolve('ts-node/dist/bin.js'),'scripts/migrate.ts'],{stdio:'inherit'});
process.exitCode=result.status ?? 1;
