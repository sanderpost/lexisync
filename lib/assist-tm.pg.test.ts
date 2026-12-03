/**
 * ED-9 perf against a real Postgres with pg_trgm (opt-in): 50,000 TM
 * entries, suggestions (exact + fuzzy) under 300 ms p95. Run with
 * LEXISYNC_PG_TEST_URL pointing at a throwaway, migrated database (the
 * same URL must be in POSTGRES_PRISMA_URL); skipped otherwise.
 */
import { createHash } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';

const url = process.env.LEXISYNC_PG_TEST_URL;

const WORDS = (
  'save file open close project settings account user team invite delete ' +
  'update create search filter export import language translation key value ' +
  'publish release draft review approve reject comment share copy paste ' +
  'billing plan invoice payment card address name email password login logout'
).split(' ');

function phrase(i: number): string {
  // Deterministic pseudo-random 3–8 word phrases.
  let x = (i * 2654435761) >>> 0;
  const n = 3 + (x % 6);
  const out: string[] = [];
  for (let k = 0; k < n; k++) {
    x = (x * 1103515245 + 12345) >>> 0;
    out.push(WORDS[x % WORDS.length]);
  }
  return `${out.join(' ')} ${i % 97}`;
}

describe.skipIf(!url)('ED-9 TM suggestions on Postgres (50k entries)', () => {
  let cleanup: (() => Promise<void>) | null = null;
  afterAll(async () => {
    await cleanup?.();
  });

  it('p95 under 300 ms; fuzzy matches found', async () => {
    const { default: prisma } = await import('@/lib/prisma');
    const { tmSuggestions } = await import('./assist-tm');
    const { hashTmSource, normalizeTmSource } = await import('./i18n-intelligence/tm');
    const tag = `ed9-${Date.now()}`;
    const org = await prisma.organization.create({ data: { name: tag, slug: tag } });
    const project = await prisma.project.create({ data: { name: tag, organizationId: org.id } });
    cleanup = async () => {
      await prisma.organization.delete({ where: { id: org.id } });
      await prisma.$disconnect();
    };
    const N = 50_000;
    for (let start = 0; start < N; start += 5000) {
      await prisma.translationMemoryEntry.createMany({
        data: Array.from({ length: 5000 }, (_, j) => {
          const src = phrase(start + j);
          return {
            organizationId: org.id,
            projectId: (start + j) % 2 ? project.id : null,
            sourceLanguage: 'en',
            targetLanguage: 'nl',
            sourceText: src,
            sourceNormalized: normalizeTmSource(src),
            sourceHash: hashTmSource(src),
            targetText: `nl ${src}`,
            targetHash: createHash('sha256').update(src).digest('hex').slice(0, 32),
          };
        }),
      });
    }
    await prisma.$executeRawUnsafe('ANALYZE "TranslationMemoryEntry"');

    const times: number[] = [];
    let fuzzyHits = 0;
    for (let i = 0; i < 60; i++) {
      // Half exact sources, half slightly changed ones.
      const base = phrase((i * 7919) % N);
      const sourceText = i % 2 ? base : base.replace(/ \d+$/, ' extra');
      const t0 = performance.now();
      const r = await tmSuggestions({
        organizationId: org.id,
        projectId: project.id,
        sourceLanguage: 'en',
        targetLanguage: 'nl',
        sourceText,
      });
      times.push(performance.now() - t0);
      expect(r.fuzzyAvailable).toBe(true);
      fuzzyHits += r.hits.filter((h) => h.match === 'fuzzy').length;
    }
    times.sort((a, b) => a - b);
    const p95 = times[Math.floor(times.length * 0.95) - 1];
    // eslint-disable-next-line no-console
    console.log(
      `[ED-9 perf] 50k TM, 60 lookups: p50 ${times[30].toFixed(1)} ms, p95 ${p95.toFixed(1)} ms, fuzzy hits ${fuzzyHits}`,
    );
    expect(p95).toBeLessThan(300);
    expect(fuzzyHits).toBeGreaterThan(0);
  }, 120_000);
});
