import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * DEV-30: a machine translation whose only glossary problem is inflection of
 * a required term is saved with a "check glossary term" review flag (an open
 * QualityIssue). Placeholder and ICU failures are still never saved.
 */
vi.mock('@/lib/ai-settings', () => ({ getAiSettings: async () => ({ enabled: true }) }));

const calls: { model: string; op: string; args: any }[] = [];
const handlers: Record<string, Record<string, (args: any) => unknown>> = {};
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
              if (!h) throw new Error('unexpected prisma.' + model + '.' + op);
              return h(args);
            },
          },
        ),
    },
  ),
}));

const writeTranslationValue = vi.fn(async (_opts: unknown) => undefined);
vi.mock('@/lib/revisions', () => ({
  writeTranslationValue: (o: unknown) => writeTranslationValue(o),
}));
vi.mock('@/lib/outbox', () => ({ enqueueOutbox: vi.fn(async () => undefined) }));
vi.mock('./tm-store', () => ({
  lookupTm: async () => ({ row: null, match: null }),
  bumpTmHitCount: async () => null,
  upsertTmFromApproved: async () => undefined,
}));

const translate = vi.fn();
vi.mock('./providers/registry', () => ({
  getProvider: () => ({ id: 'ai-gateway', translate, isTransientError: () => false }),
}));

import { processTranslateSegment } from './jobs';

const job = {
  id: 'job1',
  projectId: 'p1',
  organizationId: 'o1',
  status: 'queued',
  startedAt: null,
  policySnapshot: null,
  project: { referenceLng: 'en', styleGuide: null, autoTranslateConfig: null },
};
const items = [
  {
    id: 'it1',
    jobId: 'job1',
    keyId: 'k1',
    languageCode: 'nl',
    status: 'pending',
    sourceText: 'Go to Checkout',
    sourceRevisionId: null,
    attempts: 0,
  },
];
const glossary = [
  {
    id: 'g1',
    sourceTerm: 'Checkout',
    targetTerm: 'Afrekenen',
    kind: 'required',
    caseSensitive: true,
    languageCode: null,
    notes: null,
    enabled: true,
  },
];

let openIssue: { id: string } | null = null;

beforeEach(() => {
  calls.length = 0;
  openIssue = null;
  translate.mockReset();
  writeTranslationValue.mockClear();
  for (const k of Object.keys(handlers)) delete handlers[k];
  Object.assign(handlers, {
    translateJob: { findUnique: () => job, count: () => 0, update: () => ({}) },
    organization: { findUniqueOrThrow: () => ({ aiConcurrency: 2 }) },
    translateJobItem: {
      findMany: () => items,
      update: () => ({}),
      groupBy: () => [{ status: 'written', _count: { _all: 1 } }],
    },
    glossaryTerm: { findMany: () => glossary },
    key: { findMany: () => [] },
    qualityIssue: {
      findFirst: () => openIssue,
      create: () => ({}),
      update: () => ({}),
      updateMany: () => ({ count: 0 }),
    },
  });
});

const issueCalls = (op: string) => calls.filter((c) => c.model === 'qualityIssue' && c.op === op);

describe('inflection-only glossary mismatch', () => {
  it('saves the text and opens a glossary_inflection review flag', async () => {
    translate.mockResolvedValue({
      provider: 'deepl',
      model: 'deepl',
      items: [{ id: 'it1', text: 'Ga naar Afrekening', confidence: 'medium' }],
    });
    await processTranslateSegment({ jobId: 'job1', offset: 0, limit: 40 });

    expect(translate).toHaveBeenCalledTimes(1);
    expect(writeTranslationValue).toHaveBeenCalledTimes(1);
    expect((writeTranslationValue.mock.calls[0][0] as any).value).toBe('Ga naar Afrekening');
    const created = issueCalls('create');
    expect(created).toHaveLength(1);
    expect(created[0].args.data).toMatchObject({
      projectId: 'p1',
      keyId: 'k1',
      languageCode: 'nl',
      code: 'glossary_inflection',
      severity: 'warning',
      status: 'open',
      message: 'Check glossary term: "Afrekenen" → "Afrekening"',
    });
    expect(created[0].args.data.meta.terms).toEqual([
      { termId: 'g1', term: 'Checkout', expected: 'Afrekenen', found: 'Afrekening' },
    ]);
    const item = calls.find((c) => c.model === 'translateJobItem' && c.op === 'update')!;
    expect(item.args.data.status).toBe('written');
    expect(item.args.data.provenance.glossaryInflection).toBe(true);
  });

  it('updates the open flag instead of adding a second one', async () => {
    openIssue = { id: 'q1' };
    translate.mockResolvedValue({
      provider: 'deepl',
      model: 'deepl',
      items: [{ id: 'it1', text: 'Ga naar afrekenen', confidence: 'medium' }],
    });
    await processTranslateSegment({ jobId: 'job1', offset: 0, limit: 40 });
    expect(issueCalls('create')).toHaveLength(0);
    expect(issueCalls('update')).toHaveLength(1);
    expect(issueCalls('update')[0].args.where).toEqual({ id: 'q1' });
  });

  it('resolves an open flag when the new text uses the exact term', async () => {
    translate.mockResolvedValue({
      provider: 'deepl',
      model: 'deepl',
      items: [{ id: 'it1', text: 'Ga naar Afrekenen', confidence: 'medium' }],
    });
    await processTranslateSegment({ jobId: 'job1', offset: 0, limit: 40 });
    expect(writeTranslationValue).toHaveBeenCalledTimes(1);
    expect(issueCalls('create')).toHaveLength(0);
    const resolved = issueCalls('updateMany');
    expect(resolved).toHaveLength(1);
    expect(resolved[0].args.where).toMatchObject({ code: 'glossary_inflection', status: 'open' });
    expect(resolved[0].args.data.status).toBe('resolved');
  });

  it('does not flag or save a text with an inflected term and a dropped placeholder', async () => {
    items[0].sourceText = 'Go to Checkout, {{name}}';
    translate.mockResolvedValue({
      provider: 'deepl',
      model: 'deepl',
      items: [{ id: 'it1', text: 'Ga naar Afrekening', confidence: 'medium' }],
    });
    try {
      await processTranslateSegment({ jobId: 'job1', offset: 0, limit: 40 });
      expect(writeTranslationValue).not.toHaveBeenCalled();
      expect(calls.filter((c) => c.model === 'qualityIssue')).toHaveLength(0);
      const updates = calls.filter((c) => c.model === 'translateJobItem' && c.op === 'update');
      expect(JSON.stringify(updates)).toContain('placeholder_mismatch');
    } finally {
      items[0].sourceText = 'Go to Checkout';
    }
  });

  it('still quarantines a text that really lacks the required term', async () => {
    translate.mockResolvedValue({
      provider: 'deepl',
      model: 'deepl',
      items: [{ id: 'it1', text: 'Ga naar de kassa', confidence: 'medium' }],
    });
    await processTranslateSegment({ jobId: 'job1', offset: 0, limit: 40 });
    expect(writeTranslationValue).not.toHaveBeenCalled();
    expect(calls.filter((c) => c.model === 'qualityIssue')).toHaveLength(0);
    expect(JSON.stringify(calls.filter((c) => c.op === 'update'))).toContain('quarantined');
  });
});
