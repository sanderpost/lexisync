import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * AI translate is gated only by the platform toggle (and the per-request
 * limits inside the provider). There is no spend/budget check: no ledger
 * reads, no org caps, no cost columns.
 */

const settings = { enabled: true };
vi.mock('@/lib/ai-settings', () => ({ getAiSettings: async () => settings }));

const calls: { model: string; op: string; args: unknown }[] = [];
const handlers: Record<string, Record<string, (args: unknown) => unknown>> = {};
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

import { createTranslateJob, processTranslateSegment } from './jobs';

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
    sourceText: 'Hello',
    sourceRevisionId: null,
    attempts: 0,
  },
];

beforeEach(() => {
  settings.enabled = true;
  calls.length = 0;
  translate.mockReset();
  writeTranslationValue.mockClear();
  for (const k of Object.keys(handlers)) delete handlers[k];
  Object.assign(handlers, {
    translateJob: {
      findUnique: () => job,
      count: () => 0,
      update: () => ({}),
    },
    organization: { findUniqueOrThrow: () => ({ aiConcurrency: 2 }) },
    translateJobItem: {
      findMany: () => items,
      update: () => ({}),
      groupBy: () => [{ status: 'written', _count: { _all: 1 } }],
    },
    glossaryTerm: { findMany: () => [] },
    key: { findMany: () => [] },
    qualityIssue: { updateMany: () => ({ count: 0 }) },
  });
});

describe('createTranslateJob AI gate', () => {
  it('rejects when AI translate is disabled platform-wide', async () => {
    settings.enabled = false;
    await expect(
      createTranslateJob({
        projectId: 'p1',
        organizationId: 'o1',
        idempotencyKey: 'x',
      } as Parameters<typeof createTranslateJob>[0]),
    ).rejects.toThrow('ai_disabled_by_platform_admin');
    expect(calls).toHaveLength(0);
  });
});

describe('processTranslateSegment has no budget gate', () => {
  it('translates without reading a ledger, org caps or writing cost fields', async () => {
    translate.mockResolvedValue({
      provider: 'ai-gateway',
      model: 'm',
      items: [{ id: 'it1', text: 'Hallo', confidence: 'medium' }],
      usage: { inputTokens: 1_000_000_000, outputTokens: 1_000_000_000 },
    });

    const res = await processTranslateSegment({ jobId: 'job1', offset: 0, limit: 40 });

    expect(translate).toHaveBeenCalledTimes(1);
    expect(writeTranslationValue).toHaveBeenCalledTimes(1);
    expect(res.provider).toBe(1);
    expect(res.jobStatus).toBe('completed');

    // No ledger access, and the only org read is the concurrency setting.
    expect(calls.some((c) => c.model === 'aiUsageLedger')).toBe(false);
    for (const c of calls.filter((c) => c.model === 'organization')) {
      expect(c.args).toEqual({ where: { id: 'o1' }, select: { aiConcurrency: true } });
    }
    const written = JSON.stringify(calls.map((c) => c.args));
    expect(written).not.toMatch(/cost|budget|cents/i);
  });

  it('does not save a result that drops a placeholder', async () => {
    items[0].sourceText = 'Hello {{name}}';
    translate.mockResolvedValue({
      provider: 'ai-gateway',
      model: 'm',
      items: [{ id: 'it1', text: 'Hallo', confidence: 'medium' }],
    });
    try {
      await processTranslateSegment({ jobId: 'job1', offset: 0, limit: 40 });
      expect(writeTranslationValue).not.toHaveBeenCalled();
      const updates = calls.filter((c) => c.model === 'translateJobItem' && c.op === 'update');
      expect(JSON.stringify(updates)).toContain('placeholder_mismatch');
      expect(JSON.stringify(updates)).not.toContain('Hallo');
    } finally {
      items[0].sourceText = 'Hello';
    }
  });
});
