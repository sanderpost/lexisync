import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  project: { findUniqueOrThrow: vi.fn() },
  key: { count: vi.fn() },
  projectLanguage: { findMany: vi.fn() },
  translation: { findMany: vi.fn() },
  publicationManifest: { count: vi.fn(), findFirst: vi.fn() },
  sourceRelease: { findMany: vi.fn() },
  variant: { count: vi.fn() },
  variantOverride: { count: vi.fn() },
  qualityIssue: { count: vi.fn() },
  namespace: { findFirst: vi.fn() },
}));

vi.mock('@/lib/prisma', () => ({ default: db }));

import { loadProjectOverview } from './project-overview';

type T = {
  keyId: string;
  languageCode: string;
  value: string;
  stale?: boolean;
  origin?: string;
  reviewStatus?: string;
  contentStatus?: string;
  updatedAt: Date;
};

const OLD = new Date('2026-12-01T00:00:00Z');
const PUB = new Date('2026-12-10T00:00:00Z');
const NEW = new Date('2026-12-20T00:00:00Z');

function row(keyId: string, languageCode: string, extra: Partial<T> = {}): T {
  return {
    keyId,
    languageCode,
    value: 'x',
    stale: false,
    origin: 'human',
    reviewStatus: 'approved',
    contentStatus: 'active',
    updatedAt: OLD,
    ...extra,
  };
}

function setup(opts: { published: boolean; translations: T[]; totalKeys?: number }) {
  db.project.findUniqueOrThrow.mockResolvedValue({ id: 'p1', name: 'Demo', referenceLng: 'en' });
  db.key.count.mockResolvedValue(opts.totalKeys ?? 4);
  db.projectLanguage.findMany.mockResolvedValue([
    { code: 'de', name: 'German' },
    { code: 'en', name: 'English' },
    { code: 'nl', name: 'Dutch' },
  ]);
  db.translation.findMany.mockResolvedValue(opts.translations);
  db.publicationManifest.count.mockResolvedValue(opts.published ? 2 : 0);
  db.publicationManifest.findFirst.mockResolvedValue(
    opts.published
      ? { id: 'm1', version: 'production', publishedAt: PUB, createdAt: PUB, entryCount: 8 }
      : null,
  );
  db.sourceRelease.findMany.mockResolvedValue([]);
  db.variant.count.mockResolvedValue(0);
  db.variantOverride.count.mockResolvedValue(0);
  db.qualityIssue.count.mockResolvedValue(0);
  db.namespace.findFirst.mockResolvedValue({ name: 'common' });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('loadProjectOverview (UX-02)', () => {
  it('never published: counts publishable keys and all languages including source', async () => {
    setup({
      published: false,
      translations: [
        row('k1', 'en'),
        row('k1', 'nl'),
        row('k2', 'en'),
        row('k2', 'nl', { reviewStatus: 'unreviewed' }),
        row('k3', 'en'),
        row('k3', 'nl', { contentStatus: 'draft' }),
        row('k4', 'en', { contentStatus: 'draft' }),
        row('k4', 'de', { value: '  ' }),
      ],
    });
    const d = await loadProjectOverview('p1');
    expect(d.lastPublishedAt).toBeNull();
    // k1, k2, k3 have a non-draft value; k4 only has drafts/empty values.
    expect(d.publishableKeyCount).toBe(3);
    expect(d.totalLanguageCount).toBe(3);
    expect(d.readyToPublishCount).toBe(5);
  });

  it('previously published: counts keys and languages changed since the last publish', async () => {
    setup({
      published: true,
      translations: [
        row('k1', 'en'),
        row('k1', 'nl', { updatedAt: NEW }),
        row('k1', 'de', { updatedAt: NEW, reviewStatus: 'unreviewed' }),
        row('k2', 'en', { updatedAt: NEW }),
        row('k2', 'nl'),
        row('k3', 'nl', { updatedAt: NEW, contentStatus: 'draft' }),
        row('k4', 'de'),
      ],
    });
    const d = await loadProjectOverview('p1');
    expect(d.lastPublishedAt).toBe(PUB.toISOString());
    // k1 (nl + de) and k2 (en); k3 changed but is a draft.
    expect(d.changedKeyCount).toBe(2);
    expect(d.changedLanguageCount).toBe(3);
    expect(d.publishableKeyCount).toBe(3);
  });

  it('previously published and clean: zero changed keys and languages', async () => {
    setup({ published: true, translations: [row('k1', 'en'), row('k1', 'nl')] });
    const d = await loadProjectOverview('p1');
    expect(d.changedKeyCount).toBe(0);
    expect(d.changedLanguageCount).toBe(0);
  });

  it('target stats split reviewed / needs review / draft / missing per language', async () => {
    setup({
      published: true,
      translations: [
        row('k1', 'nl'),
        row('k2', 'nl'),
        row('k3', 'nl'),
        row('k4', 'nl', { reviewStatus: 'unreviewed' }),
        row('k1', 'de'),
        row('k2', 'de', { contentStatus: 'draft' }),
        row('k3', 'de', { stale: true }),
      ],
    });
    const d = await loadProjectOverview('p1');
    const nl = d.languages.find((l) => l.code === 'nl')!;
    const de = d.languages.find((l) => l.code === 'de')!;
    expect(nl).toMatchObject({ reviewed: 3, needsReview: 1, draft: 0, missing: 0 });
    expect(de).toMatchObject({ reviewed: 1, needsReview: 1, draft: 1, missing: 1 });
    expect(d.targetStats).toMatchObject({
      totalSlots: 8,
      reviewed: 4,
      needsReview: 2,
      draft: 1,
      missing: 1,
      overallReviewedPct: 50,
    });
    // Incomplete = needsReview + draft + missing = 4 (not just draft + missing).
    expect(d.targetStats.needsReview + d.targetStats.draft + d.targetStats.missing).toBe(4);
  });

  it('counts the source language once when it is not a project language row', async () => {
    setup({ published: false, translations: [] });
    db.projectLanguage.findMany.mockResolvedValue([{ code: 'nl', name: '' }]);
    const d = await loadProjectOverview('p1');
    expect(d.totalLanguageCount).toBe(2);
    expect(d.languages[0].name).toBe('nl');
    expect(d.firstNamespace).toBe('common');
  });
});
