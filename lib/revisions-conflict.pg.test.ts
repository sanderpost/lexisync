/**
 * ED-8 against a real Postgres (opt-in): concurrent guarded writes with the
 * same baseRevisionId — exactly one wins, the other gets a conflict, and no
 * write is lost. Run with LEXISYNC_PG_TEST_URL pointing at a throwaway,
 * migrated database; skipped otherwise (CI unit job).
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@/generated/prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { RevisionConflictError, writeTranslationValue } from './revisions';

const url = process.env.LEXISYNC_PG_TEST_URL;

describe.skipIf(!url)('ED-8 conflicts on Postgres', () => {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  afterAll(async () => {
    await db.$disconnect();
  });

  it('two concurrent saves from the same base: one wins, one conflicts, nothing is overwritten', async () => {
    const tag = `ed8-${Date.now()}`;
    const org = await db.organization.create({ data: { name: tag, slug: tag } });
    const project = await db.project.create({ data: { name: tag, organizationId: org.id } });
    const ns = await db.namespace.create({ data: { name: 'common', projectId: project.id } });
    const key = await db.key.create({ data: { identifier: 'hello', namespaceId: ns.id } });
    const input = (value: string, baseRevisionId: string | null, email: string) => ({
      projectId: project.id,
      keyId: key.id,
      languageCode: 'nl',
      value,
      origin: 'human' as const,
      referenceLng: 'en',
      actor: { email },
      baseRevisionId,
    });
    const write = (value: string, base: string | null, email: string) =>
      db
        .$transaction((tx) => writeTranslationValue(input(value, base, email), tx))
        .then(
          () => 'ok' as const,
          (e) => (e instanceof RevisionConflictError ? ('conflict' as const) : Promise.reject(e)),
        );
    try {
      await write('Hallo', null, 'setup@example.com');
      for (let round = 0; round < 10; round++) {
        const head = await db.translation.findUniqueOrThrow({
          where: { keyId_languageCode: { keyId: key.id, languageCode: 'nl' } },
        });
        const results = await Promise.all([
          write(`A${round}`, head.currentRevisionId, 'anna@example.com'),
          write(`B${round}`, head.currentRevisionId, 'bram@example.com'),
        ]);
        expect(results.sort()).toEqual(['conflict', 'ok']);
        const after = await db.translation.findUniqueOrThrow({ where: { id: head.id } });
        expect([`A${round}`, `B${round}`]).toContain(after.value);
        const revs = await db.translationRevision.count({ where: { translationId: head.id } });
        expect(revs).toBe(round + 2);
      }
    } finally {
      await db.organization.delete({ where: { id: org.id } });
    }
  }, 30_000);
});
