import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readZip } from '@/lib/formats/zip-safe';

const db: any = {
  project: { findFirst: vi.fn() },
  key: { count: vi.fn(), findMany: vi.fn() },
  screenshot: { findMany: vi.fn() },
  glossaryTerm: { count: vi.fn() },
  translationMemoryEntry: { count: vi.fn() },
  variant: { findMany: vi.fn() },
};
vi.mock('@/lib/prisma', () => ({ default: db }));
const readScreenshot = vi.fn();
vi.mock('@/lib/screenshot-storage', () => ({ readScreenshot: (p: string) => readScreenshot(p) }));
vi.mock('@/lib/tm-glossary/glossary-service', () => ({
  exportProjectGlossary: vi.fn(async () => ({
    body: 'sourceTerm,languageCode\nCheckout,nl\n',
    contentType: 'text/csv',
    filename: 'glossary.csv',
  })),
}));
vi.mock('@/lib/tm-glossary/tm-service', () => ({
  exportProjectTmx: vi.fn(async () => ({ xml: '<tmx version="1.4"/>', warnings: [] })),
}));

const { buildProjectBackup } = await import('./export');
const { BACKUP_FORMAT, BACKUP_SCHEMA_VERSION, BACKUP_EXCLUDED } = await import('./format');

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

beforeEach(() => {
  vi.clearAllMocks();
  db.project.findFirst.mockResolvedValue({
    name: 'Shop',
    description: 'Web shop',
    referenceLng: 'en',
    sourceLanguage: 'en',
    qualityConfig: { placeholders: true },
    autoTranslateConfig: null,
    styleGuide: { tone: 'informal' },
    reviewQueueThreshold: 10,
    languages: [
      { code: 'en', name: 'English', isSource: true, reviewRequired: null },
      { code: 'nl', name: 'Nederlands', isSource: false, reviewRequired: true },
    ],
    namespaces: [{ name: 'common' }],
  });
  db.key.count.mockResolvedValue(1);
  db.key.findMany.mockResolvedValue([
    {
      identifier: 'cart.title',
      description: 'Cart header',
      maxLength: 20,
      tags: ['cart'],
      namespace: { name: 'common' },
      translations: [
        {
          languageCode: 'en',
          value: 'Cart',
          contentStatus: 'active',
          reviewStatus: 'unreviewed',
          reviewReason: null,
          origin: 'human',
          stale: false,
        },
        {
          languageCode: 'nl',
          value: 'Winkelwagen',
          contentStatus: 'active',
          reviewStatus: 'approved',
          reviewReason: null,
          origin: 'ai',
          stale: false,
        },
      ],
      screenshots: [
        { screenshotId: 'shot-db-1', rect: { x: 0.1, y: 0.1, w: 0.5, h: 0.2 } },
        { screenshotId: 'shot-missing', rect: null },
      ],
    },
  ]);
  db.screenshot.findMany.mockResolvedValue([
    {
      id: 'shot-db-1',
      path: '_private/screenshots/p1/abc.png',
      contentType: 'image/png',
      width: 10,
      height: 5,
      bytes: PNG.length,
    },
    {
      id: 'shot-missing',
      path: '_private/screenshots/p1/gone.png',
      contentType: 'image/png',
      width: 1,
      height: 1,
      bytes: 10,
    },
  ]);
  readScreenshot.mockImplementation(async (p: string) => (p.endsWith('abc.png') ? PNG : null));
  db.glossaryTerm.count.mockResolvedValue(1);
  db.translationMemoryEntry.count.mockResolvedValue(3);
  db.variant.findMany.mockResolvedValue([]);
});

function files(bytes: Uint8Array) {
  return new Map(readZip(bytes, { maxUncompressed: 10_000_000 }).map((e) => [e.name, e.bytes]));
}
const text = (b?: Uint8Array) => new TextDecoder().decode(b);

describe('project backup export (P2-13)', () => {
  it('writes manifest, settings, keys, glossary CSV, TMX and screenshots', async () => {
    const result = await buildProjectBackup('org1', 'p1', new Date('2026-12-16T08:00:00Z'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.filename).toBe('lexisync-backup-shop-2026-12-16.zip');
    const zip = files(result.bytes);
    expect([...zip.keys()]).toEqual([
      'manifest.json',
      'project.json',
      'keys.json',
      'glossary.csv',
      'translation-memory.tmx',
      'variants.json',
      'screenshots/00001.png',
    ]);
    const manifest = JSON.parse(text(zip.get('manifest.json')));
    expect(manifest).toMatchObject({
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: '2026-12-16T08:00:00.000Z',
      counts: {
        languages: 2,
        namespaces: 1,
        keys: 1,
        translations: 2,
        glossaryTerms: 1,
        tmEntries: 3,
        screenshots: 1,
      },
      missingScreenshots: 1,
      excluded: [...BACKUP_EXCLUDED],
    });
    const project = JSON.parse(text(zip.get('project.json')));
    expect(project).toMatchObject({
      name: 'Shop',
      reviewQueueThreshold: 10,
      styleGuide: { tone: 'informal' },
      namespaces: ['common'],
    });
    expect(project.languages[1]).toEqual({
      code: 'nl',
      name: 'Nederlands',
      isSource: false,
      reviewRequired: true,
    });
    const keys = JSON.parse(text(zip.get('keys.json')));
    expect(keys[0]).toMatchObject({
      namespace: 'common',
      key: 'cart.title',
      maxLength: 20,
      tags: ['cart'],
      screenshots: [{ id: '1', rect: { x: 0.1, y: 0.1, w: 0.5, h: 0.2 } }],
    });
    expect(keys[0].translations[1]).toMatchObject({ language: 'nl', reviewStatus: 'approved' });
    expect(text(zip.get('glossary.csv'))).toContain('Checkout');
    expect(text(zip.get('translation-memory.tmx'))).toContain('<tmx');
    expect([...(zip.get('screenshots/00001.png') ?? [])]).toEqual([...PNG]);
  });

  it('leaves storage paths, database ids and the organization out', async () => {
    const result = await buildProjectBackup('org1', 'p1');
    if (!result.ok) throw new Error('expected a backup');
    const all = [...files(result.bytes).values()].map(text).join('\n');
    for (const leak of ['_private', 'shot-db-1', 'org1', 'p1/', 'organizationId', 'apiKey']) {
      expect(all).not.toContain(leak);
    }
  });

  it('only reads the project inside the caller organization', async () => {
    db.project.findFirst.mockResolvedValue(null);
    expect(await buildProjectBackup('org2', 'p1')).toEqual({
      ok: false,
      status: 404,
      error: 'Not found',
    });
    expect(db.project.findFirst.mock.calls[0][0].where).toEqual({
      id: 'p1',
      organizationId: 'org2',
    });
  });

  it('refuses a project over the caps before building the zip', async () => {
    db.key.count.mockResolvedValue(100_001);
    expect(await buildProjectBackup('org1', 'p1')).toMatchObject({ ok: false, status: 413 });
    db.key.count.mockResolvedValue(1);
    db.screenshot.findMany.mockResolvedValue([
      {
        id: 's',
        path: 'x',
        contentType: 'image/png',
        width: 1,
        height: 1,
        bytes: 101 * 1024 * 1024,
      },
    ]);
    expect(await buildProjectBackup('org1', 'p1')).toMatchObject({ ok: false, status: 413 });
    expect(readScreenshot).not.toHaveBeenCalled();
  });
});
