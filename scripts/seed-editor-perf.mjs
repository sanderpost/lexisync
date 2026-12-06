#!/usr/bin/env node
// Editor v2 perf seed (ED-2): fills an existing project with a large catalog
// to check the grid by hand (10,000 keys × 10 languages by default (ED-20 budget), a mix of
// short, empty, multi-line, 400-character and placeholder values, plus key
// metadata). Writes only to the project you name, into `perf-*` namespaces.
//
// Usage:
//   DATABASE_URL=... PERF_PROJECT_ID=<project id> node scripts/seed-editor-perf.mjs
//   Optional: PERF_KEYS=10000 PERF_LANGS=en,nl,de,fr,es,it,pt,pl,sv,da PERF_NAMESPACES=20
// Re-running is safe (existing keys/translations are skipped).
// Measure in the browser: open /projects/<id> with NEXT_PUBLIC_EDITOR_V2=1,
// record a Performance profile while scrolling the grid; FPS should stay above 50.

import { PrismaClient } from '@prisma/client';

if (!process.env.POSTGRES_PRISMA_URL && process.env.DATABASE_URL) {
  process.env.POSTGRES_PRISMA_URL = process.env.DATABASE_URL;
}
if (!process.env.POSTGRES_URL_NON_POOLING && process.env.DATABASE_URL) {
  process.env.POSTGRES_URL_NON_POOLING = process.env.DATABASE_URL;
}

const projectId = process.env.PERF_PROJECT_ID;
if (!projectId) {
  console.error('PERF_PROJECT_ID must be set to an existing project id.');
  process.exit(1);
}
const KEYS = Number(process.env.PERF_KEYS || 10000);
const LANGS = (process.env.PERF_LANGS || 'en,nl,de,fr,es,it,pt,pl,sv,da')
  .split(',')
  .map((s) => s.trim());
const NAMESPACES = Number(process.env.PERF_NAMESPACES || 20);
const LONG = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. '.repeat(7).slice(0, 400);

function valueFor(i, lang, li) {
  if (li > 0 && (i + li) % 11 === 0) return null; // gap: untranslated
  if (i % 17 === 0) return `${lang} ${LONG}`;
  if (i % 13 === 0) return `${lang} line one ${i}\nline two\nline three\nline four`;
  if (i % 5 === 0) return `${lang}: Hello {{name}}, you have {count} items (${i})`;
  return `${lang} value ${i}`;
}

const prisma = new PrismaClient();

async function main() {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw new Error(`Project ${projectId} not found`);
  const source = project.referenceLng || LANGS[0];
  for (const code of LANGS) {
    await prisma.projectLanguage.upsert({
      where: { projectId_code: { projectId, code } },
      update: {},
      create: { projectId, code, name: code, isSource: code === source },
    });
  }
  let created = 0;
  for (let n = 0; n < NAMESPACES; n++) {
    const ns = await prisma.namespace.upsert({
      where: { projectId_name: { projectId, name: `perf-${n}` } },
      update: {},
      create: { projectId, name: `perf-${n}` },
    });
    const ids = [];
    for (let i = n; i < KEYS; i += NAMESPACES) ids.push(i);
    await prisma.key.createMany({
      skipDuplicates: true,
      data: ids.map((i) => ({
        namespaceId: ns.id,
        identifier: `perf.key_${String(i).padStart(5, '0')}`,
        description: i % 3 === 0 ? `Perf key ${i}: shown in the dashboard header` : null,
        maxLength: i % 7 === 0 ? 60 : null,
        tags: i % 4 === 0 ? ['perf', `group-${i % 8}`] : [],
      })),
    });
    const keys = await prisma.key.findMany({
      where: { namespaceId: ns.id, identifier: { startsWith: 'perf.key_' } },
      select: { id: true, identifier: true },
    });
    const data = [];
    for (const k of keys) {
      const i = Number(k.identifier.slice('perf.key_'.length));
      LANGS.forEach((lang, li) => {
        const value = valueFor(i, lang, lang === source ? 0 : li + 1);
        if (value !== null) {
          data.push({
            keyId: k.id,
            languageCode: lang,
            value,
            origin: lang === source ? 'sync' : 'human',
          });
        }
      });
    }
    const res = await prisma.translation.createMany({ data, skipDuplicates: true });
    created += res.count;
    process.stdout.write(`\rperf-${n}: ${keys.length} keys`);
  }
  console.log(
    `\n✓ ${KEYS} keys across ${NAMESPACES} namespaces, ${created} new translations, languages ${LANGS.join(', ')}`,
  );
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
