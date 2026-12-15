#!/usr/bin/env node
// P1-05: creates the "Perf 10k" project in the e2e database (next to the seeded demo
// project, same organisation) and fills it with the 10,000 keys x 10 languages catalog
// from scripts/seed-editor-perf.mjs. Idempotent. CI runs it after scripts/seed-ux-review.mjs;
// locally prefer CI for this seed (it is heavy).
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.ts';

const url = process.env.POSTGRES_PRISMA_URL || process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL must be set.');
  process.exit(1);
}
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

try {
  const demo = await prisma.project.findFirst({ where: { name: 'UX Review Demo' } });
  if (!demo) throw new Error('Run scripts/seed-ux-review.mjs first (UX Review Demo not found).');
  const name = 'Perf 10k';
  let project = await prisma.project.findFirst({
    where: { name, organizationId: demo.organizationId },
  });
  if (!project) {
    project = await prisma.project.create({
      data: { name, organizationId: demo.organizationId, referenceLng: 'en', sourceLanguage: 'en' },
    });
  }
  console.log('Perf project: ' + project.id);
  const seed = path.resolve(import.meta.dirname, '..', 'scripts', 'seed-editor-perf.mjs');
  const res = spawnSync(process.execPath, [seed], {
    stdio: 'inherit',
    env: { ...process.env, PERF_PROJECT_ID: project.id },
  });
  if (res.status !== 0) process.exit(res.status ?? 1);
} finally {
  await prisma.$disconnect();
}
