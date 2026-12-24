import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * ED-11: an editor selection creates one job with exactly the selected
 * (key × language) pairs, writes Drafts and passes key context through.
 */
vi.mock('@/lib/ai-settings', () => ({ getAiSettings: async () => ({ enabled: true }) }));

const handlers: Record<string, Record<string, (args: any) => unknown>> = {};
const calls: { model: string; op: string; args: any }[] = [];
vi.mock('@/lib/prisma', () => ({
  default: new Proxy(
    {},
    {
      get: (_t, model: string) =>
        new Proxy(
          {},
          {
            get: (_t2, op: string) => async (args: unknown) => {
              calls.push({ model, op, args });
              const h = handlers[model]?.[op];
              if (!h) throw new Error(`unexpected prisma.${model}.${op}`);
              return h(args);
            },
          },
        ),
    },
  ),
}));
const writeTranslationValue = vi.fn(async (_o: unknown) => undefined);
vi.mock('@/lib/revisions', () => ({
  writeTranslationValue: (o: unknown) => writeTranslationValue(o),
}));
vi.mock('@/lib/outbox', () => ({ enqueueOutbox: vi.fn(async () => undefined) }));
const lookupTm = vi.fn();
vi.mock('./tm-store', () => ({
  lookupTm: (o: unknown) => lookupTm(o),
  bumpTmHitCount: async () => null,
  upsertTmFromApproved: async () => undefined,
}));
const translate = vi.fn();
vi.mock('./providers/registry', () => ({
  getProvider: () => ({ id: 'ai-gateway', translate, isTransientError: () => false }),
}));

import { createTranslateJob, processTranslateSegment } from './jobs';

// 20 keys × 3 target languages in the project; the user selects 30 pairs.
const KEYS = Array.from({ length: 20 }, (_, i) => ({ id: `k${i}`, identifier: `id${i}` }));
const LANGS = ['nl', 'de', 'fr'];
const selection = KEYS.slice(0, 15).flatMap((k) => [
  { keyId: k.id, languageCode: 'nl' },
  { keyId: k.id, languageCode: k.id === 'k0' ? 'fr' : 'de' },
]);

beforeEach(() => {
  calls.length = 0;
  writeTranslationValue.mockClear();
  translate.mockReset();
  lookupTm.mockReset();
  for (const k of Object.keys(handlers)) delete handlers[k];
});

describe('createTranslateJob with an editor selection', () => {
  it('30 selected pairs → one job with exactly those items, Draft flag set', async () => {
    let created: any[] = [];
    let job: any;
    Object.assign(handlers, {
      translateJob: {
        findUnique: () => null,
        create: (a: any) => (job = { id: 'job1', status: 'queued', ...a.data }),
      },
      project: {
        findUniqueOrThrow: () => ({
          id: 'p1',
          referenceLng: 'en',
          autoTranslateConfig: null,
          styleGuide: null,
          organizationId: 'o1',
        }),
      },
      projectLanguage: { findMany: () => ['en', ...LANGS].map((code) => ({ code })) },
      translation: {
        findMany: (a: any) =>
          a.distinct
            ? []
            : a.where.languageCode === 'en'
              ? a.where.keyId.in.map((id: string) => ({
                  keyId: id,
                  value: `Source ${id}`,
                  basedOnSourceRevisionId: null,
                }))
              : [],
      },
      key: {
        findMany: (a: any) => KEYS.filter((k) => !a.where.id || a.where.id.in.includes(k.id)),
      },
      translateJobItem: {
        createMany: (a: any) => {
          created = a.data;
          return { count: a.data.length };
        },
      },
    });
    // The inline first segment is best-effort; let it fail fast here.
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await createTranslateJob({
      organizationId: 'o1',
      projectId: 'p1',
      type: 'bulk',
      trigger: 'dashboard',
      idempotencyKey: 'sel-1',
      pairs: selection,
      writeAsDraft: true,
    });
    expect(res.itemCount).toBe(30);
    expect(created.map((c) => `${c.keyId}:${c.languageCode}`).sort()).toEqual(
      selection.map((p) => `${p.keyId}:${p.languageCode}`).sort(),
    );
    expect(job.policySnapshot.editorDraft).toBe(true);
    expect([...job.targetLanguages].sort()).toEqual(['de', 'fr', 'nl']);
    // Only the selected keys were loaded.
    const keyQuery = calls.find((c) => c.model === 'key' && c.op === 'findMany')!;
    expect(keyQuery.args.where.id.in).toHaveLength(15);
  });

  it('keyIds + languageCodes narrow without pairs', async () => {
    let created: any[] = [];
    Object.assign(handlers, {
      translateJob: {
        findUnique: () => null,
        create: (a: any) => ({ id: 'job2', status: 'queued', ...a.data }),
      },
      project: {
        findUniqueOrThrow: () => ({
          id: 'p1',
          referenceLng: 'en',
          autoTranslateConfig: null,
          styleGuide: null,
          organizationId: 'o1',
        }),
      },
      projectLanguage: { findMany: () => ['en', ...LANGS].map((code) => ({ code })) },
      translation: {
        findMany: (a: any) =>
          a.distinct
            ? []
            : a.where.languageCode === 'en'
              ? a.where.keyId.in.map((id: string) => ({ keyId: id, value: 'S' }))
              : [],
      },
      key: {
        findMany: (a: any) => KEYS.filter((k) => !a.where.id || a.where.id.in.includes(k.id)),
      },
      translateJobItem: {
        createMany: (a: any) => {
          created = a.data;
          return { count: a.data.length };
        },
      },
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await createTranslateJob({
      organizationId: 'o1',
      projectId: 'p1',
      idempotencyKey: 'sel-2',
      keyIds: ['k1', 'k2'],
      languageCodes: ['de'],
    });
    expect(res.itemCount).toBe(2);
    expect(created.map((c) => `${c.keyId}:${c.languageCode}`)).toEqual(['k1:de', 'k2:de']);
  });
});

describe('processTranslateSegment for a Draft job', () => {
  it('writes Drafts (TM and AI) and passes description/maxLength as context', async () => {
    Object.assign(handlers, {
      translateJob: {
        findUnique: () => ({
          id: 'job1',
          projectId: 'p1',
          organizationId: 'o1',
          status: 'queued',
          startedAt: null,
          policySnapshot: { editorDraft: true },
          project: { referenceLng: 'en', styleGuide: null, autoTranslateConfig: null },
        }),
        count: () => 0,
        update: () => ({}),
      },
      organization: { findUniqueOrThrow: () => ({ aiConcurrency: 1 }) },
      translateJobItem: {
        findMany: () => [
          { id: 'i1', keyId: 'k1', languageCode: 'nl', sourceText: 'Save', attempts: 0 },
          { id: 'i2', keyId: 'k2', languageCode: 'nl', sourceText: 'Open', attempts: 0 },
        ],
        update: () => ({}),
        groupBy: () => [{ status: 'written', _count: { _all: 2 } }],
      },
      glossaryTerm: { findMany: () => [] },
      qualityIssue: { updateMany: () => ({ count: 0 }) },
      key: {
        findMany: () => [
          {
            id: 'k2',
            identifier: 'open',
            description: 'Button in toolbar',
            maxLength: 12,
            namespace: { name: 'app' },
          },
        ],
      },
    });
    lookupTm.mockImplementation(async (o: any) =>
      o.sourceText === 'Save'
        ? { row: { id: 'tm1', targetText: 'Opslaan' }, match: 'exact' }
        : { row: null, match: null },
    );
    translate.mockResolvedValue({
      provider: 'ai-gateway',
      model: 'm',
      items: [{ id: 'i2', text: 'Openen', confidence: 'medium' }],
      usage: {},
    });
    await processTranslateSegment({ jobId: 'job1', offset: 0, limit: 10 });
    expect(
      writeTranslationValue.mock.calls.map((c: any) => [c[0].origin, c[0].contentStatus]),
    ).toEqual([
      ['memory', 'draft'],
      ['ai', 'draft'],
    ]);
    expect(translate.mock.calls[0][0].items).toEqual([
      {
        id: 'i2',
        source: 'Open',
        context:
          'key: open\nnamespace: app\ndescription: Button in toolbar\nmax length: 12 characters',
      },
    ]);
  });
});

describe('translate job revision actor (BUG-04)', () => {
  const setup = (createdById: string | null) => {
    Object.assign(handlers, {
      translateJob: {
        findUnique: () => ({
          id: 'job1',
          projectId: 'p1',
          organizationId: 'o1',
          status: 'queued',
          startedAt: null,
          createdById,
          policySnapshot: { editorDraft: true },
          project: { referenceLng: 'en', styleGuide: null, autoTranslateConfig: null },
        }),
        count: () => 0,
        update: () => ({}),
      },
      organization: { findUniqueOrThrow: () => ({ aiConcurrency: 1 }) },
      user: { findUnique: () => ({ email: 'admin@lexisync.app' }) },
      translateJobItem: {
        findMany: () => [
          { id: 'i1', keyId: 'k1', languageCode: 'nl', sourceText: 'Save', attempts: 0 },
          { id: 'i2', keyId: 'k2', languageCode: 'nl', sourceText: 'Open', attempts: 0 },
        ],
        update: () => ({}),
        groupBy: () => [{ status: 'written', _count: { _all: 2 } }],
      },
      glossaryTerm: { findMany: () => [] },
      qualityIssue: { updateMany: () => ({ count: 0 }) },
      key: { findMany: () => [] },
    });
    lookupTm.mockImplementation(async (o: any) =>
      o.sourceText === 'Save'
        ? { row: { id: 'tm1', targetText: 'Opslaan' }, match: 'exact' }
        : { row: null, match: null },
    );
    translate.mockResolvedValue({
      provider: 'ai-gateway',
      model: 'm',
      items: [{ id: 'i2', text: 'Openen', confidence: 'medium' }],
      usage: {},
    });
  };

  it('attributes TM and AI revisions to the user who started the job', async () => {
    setup('u-admin');
    await processTranslateSegment({ jobId: 'job1', offset: 0, limit: 10 });
    expect(writeTranslationValue.mock.calls.map((c: any) => [c[0].origin, c[0].actor])).toEqual([
      ['memory', { userId: 'u-admin', email: 'admin@lexisync.app' }],
      ['ai', { userId: 'u-admin', email: 'admin@lexisync.app' }],
    ]);
  });

  it('keeps a null actor for system jobs without a starter', async () => {
    setup(null);
    await processTranslateSegment({ jobId: 'job1', offset: 0, limit: 10 });
    expect(writeTranslationValue.mock.calls.map((c: any) => c[0].actor)).toEqual([
      { userId: null, email: null },
      { userId: null, email: null },
    ]);
  });
});
