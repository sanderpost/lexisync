import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = {
  id: string;
  keyId: string;
  languageCode: string;
  value: string;
  stale: boolean;
  origin: string;
  reviewStatus: string;
  approvedRevisionId: string | null;
  currentRevisionId: string | null;
};

const state = {
  keys: [] as { id: string; identifier: string }[],
  rows: [] as Row[],
  languages: ['en', 'nl-nl'],
};

const db = {
  project: {
    findUniqueOrThrow: vi.fn(async () => ({
      id: 'p1',
      referenceLng: 'en',
      qualityConfig: null,
      languages: state.languages.map((code) => ({ code })),
    })),
  },
  namespace: {
    findMany: vi.fn(async () => [
      {
        id: 'ns1',
        name: 'common',
        keys: state.keys.map((k) => ({
          ...k,
          translations: state.rows.filter((r) => r.keyId === k.id),
        })),
      },
    ]),
  },
  translation: {
    findMany: vi.fn(async () =>
      state.rows.map((r) => ({ ...r, key: { id: r.keyId, identifier: r.keyId } })),
    ),
  },
  projectLanguage: {
    findMany: vi.fn(async () => state.languages.map((code) => ({ code }))),
  },
  key: { count: vi.fn(async () => state.keys.length) },
  qualityIssue: { updateMany: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
};
vi.mock('@/lib/prisma', () => ({ default: db }));

const { qualityStatusSummaryFast, languageStatusSummary, validateProject } =
  await import('@/lib/quality');

function row(keyId: string, languageCode: string, value: string): Row {
  return {
    id: keyId + ':' + languageCode,
    keyId,
    languageCode,
    value,
    stale: false,
    origin: languageCode === 'en' ? 'reference' : 'human',
    reviewStatus: 'approved',
    approvedRevisionId: null,
    currentRevisionId: null,
  };
}

function setup(nlFilled: number) {
  state.keys = [
    { id: 'k1', identifier: 'hello' },
    { id: 'k2', identifier: 'bye' },
  ];
  state.rows = [row('k1', 'en', 'Hello'), row('k2', 'en', 'Bye')];
  if (nlFilled >= 1) state.rows.push(row('k1', 'nl-nl', 'Hallo'));
  if (nlFilled >= 2) state.rows.push(row('k2', 'nl-nl', 'Doei'));
}

beforeEach(() => vi.clearAllMocks());

describe('quality readiness counts missing translation rows (BUG-03)', () => {
  it.each([
    [0, 2, ['k1', 'k2']],
    [1, 1, ['k2']],
  ])('nl-nl with %i/2 translations is not ready', async (filled, empty, missing) => {
    setup(filled);
    for (const summary of [
      await qualityStatusSummaryFast('p1'),
      await languageStatusSummary('p1'),
    ]) {
      const nl = summary.languages.find((l) => l.language === 'nl-nl')!;
      expect(nl).toMatchObject({ keys: 2, filled, empty, ready: false });
      const en = summary.languages.find((l) => l.language === 'en')!;
      expect(en).toMatchObject({ keys: 2, filled: 2, empty: 0, ready: true });
      expect(summary.ready).toBe(false);
    }

    const report = await validateProject('p1');
    const empties = report.issues.filter(
      (i) => i.code === 'empty_value' && i.languageCode === 'nl-nl',
    );
    expect(empties.map((i) => i.keyId).sort()).toEqual(missing);
    expect(empties.every((i) => i.severity === 'error')).toBe(true);
    expect(report.blocking.filter((i) => i.code === 'empty_value')).toHaveLength(empty);
    expect(report.ready).toBe(false);
  });

  it('nl-nl with 2/2 translations is ready', async () => {
    setup(2);
    for (const summary of [
      await qualityStatusSummaryFast('p1'),
      await languageStatusSummary('p1'),
    ]) {
      const nl = summary.languages.find((l) => l.language === 'nl-nl')!;
      expect(nl).toMatchObject({ keys: 2, filled: 2, empty: 0, ready: true });
      expect(summary.ready).toBe(true);
    }
    const report = await validateProject('p1');
    expect(report.issues.filter((i) => i.code === 'empty_value')).toHaveLength(0);
    expect(report.ready).toBe(true);
  });

  it('validateProject skips missing rows for languages filtered out', async () => {
    setup(0);
    const report = await validateProject('p1', { languages: ['en'] });
    expect(report.issues.filter((i) => i.code === 'empty_value')).toHaveLength(0);
    expect(report.ready).toBe(true);
  });
});

describe('quality readiness requires approved translations (UX-03)', () => {
  it('a filled language with an unapproved translation is not ready', async () => {
    setup(2);
    const nl = state.rows.find((r) => r.keyId === 'k2' && r.languageCode === 'nl-nl')!;
    nl.reviewStatus = 'unreviewed';
    const fast = await qualityStatusSummaryFast('p1');
    expect(fast.languages.find((l) => l.language === 'nl-nl')).toMatchObject({
      empty: 0,
      errors: 0,
      unapproved: 1,
      ready: false,
    });
    expect(fast.languages.find((l) => l.language === 'en')).toMatchObject({ ready: true });
    expect(fast.ready).toBe(false);
  });
});
