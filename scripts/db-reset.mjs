#!/usr/bin/env node
// Drops the database and re-applies all Prisma migrations, leaving an empty schema
// (the same state as a fresh `prisma migrate deploy`). All data is lost.
//
// Usage: npm run db:reset            (reads .env.local)
//        npm run db:reset -- --allow-remote   (skip the localhost safety check)

import { spawnSync } from 'node:child_process';

if (!process.env.POSTGRES_PRISMA_URL && process.env.DATABASE_URL) {
  process.env.POSTGRES_PRISMA_URL = process.env.DATABASE_URL;
}
if (!process.env.POSTGRES_URL_NON_POOLING && process.env.DATABASE_URL) {
  process.env.POSTGRES_URL_NON_POOLING = process.env.DATABASE_URL;
}

const url = process.env.POSTGRES_URL_NON_POOLING || process.env.POSTGRES_PRISMA_URL;
if (!url) {
  console.error('No database URL found. Set DATABASE_URL (or POSTGRES_PRISMA_URL) in .env.local.');
  process.exit(1);
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', 'postgres', 'db']);
let host;
try {
  host = new URL(url).hostname;
} catch {
  console.error('Database URL is not a valid URL.');
  process.exit(1);
}

if (!LOCAL_HOSTS.has(host) && !process.argv.includes('--allow-remote')) {
  console.error(
    `Refusing to reset non-local database at "${host}". Pass --allow-remote to override.`,
  );
  process.exit(1);
}

console.log(`Resetting database at ${host}…`);
const result = spawnSync('npx', ['prisma', 'migrate', 'reset', '--force'], {
  stdio: 'inherit',
  env: process.env,
  shell: process.platform === 'win32',
});
process.exit(result.status ?? 1);
