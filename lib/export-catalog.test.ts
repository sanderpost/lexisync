import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readZip } from '@/lib/formats/zip-safe';

const db: any = {
  namespace: { findMany: vi.fn() },
  translationRevision: { findMany: vi.fn() },
  project: { findUnique: vi.fn() },
};
vi.mock('@/lib/prisma', () => ({ default: db }));

const { buildExportCatalog, renderExport } = await import('./export-catalog');

beforeEach(() => {
  vi.clearAllMocks();
  db.namespace.findMany.mockResolvedValue([
    {
      name: 'common',
      keys: [
        {
          identifier: 'hello',
          translations: [
            {
              languageCode: 'en',
              value: 'Hello',
              contentStatus: 'active',
              approvedRevisionId: null,
            },
            {
              languageCode: 'nl',
              value: 'Nieuw',
              contentStatus: 'active',
              approvedRevisionId: 'rev-old',
            },
            {
              languageCode: 'de',
              value: 'Hallo',
              contentStatus: 'draft',
              approvedRevisionId: null,
            },
          ],
        },
      ],
    },
  ]);
  db.translationRevision.findMany.mockResolvedValue([{ id: 'rev-old', value: 'Goedgekeurd' }]);
});

describe('export catalog (P2-04)', () => {
  it('leaves drafts out and, when asked, uses the approved revision', async () => {
    const current = await buildExportCatalog({
      projectId: 'p1',
      referenceLng: 'en',
      languages: [],
      namespaces: [],
      onlyApproved: false,
    });
    expect(current).toEqual({
      en: { common: { hello: 'Hello' } },
      nl: { common: { hello: 'Nieuw' } },
    });

    const approved = await buildExportCatalog({
      projectId: 'p1',
      referenceLng: 'en',
      languages: ['nl'],
      namespaces: ['common'],
      onlyApproved: true,
    });
    expect(approved).toEqual({ nl: { common: { hello: 'Goedgekeurd' } } });
    expect(db.translationRevision.findMany).toHaveBeenCalled();
  });

  it('omits a target that was never approved', async () => {
    db.namespace.findMany.mockResolvedValue([
      {
        name: 'common',
        keys: [
          {
            identifier: 'hello',
            translations: [
              {
                languageCode: 'nl',
                value: 'Hoi',
                contentStatus: 'active',
                approvedRevisionId: null,
              },
            ],
          },
        ],
      },
    ]);
    const approved = await buildExportCatalog({
      projectId: 'p1',
      referenceLng: 'en',
      languages: [],
      namespaces: [],
      onlyApproved: true,
    });
    expect(approved).toEqual({});
  });

  it('zips the files and refuses a body over 20 MB', () => {
    const zipped = renderExport({
      format: 'json-nested',
      catalog: { en: { common: { hello: 'Hello' } } },
      zip: true,
    });
    expect(zipped.ok).toBe(true);
    if (!zipped.ok) return;
    expect(zipped.file.contentType).toBe('application/zip');
    const files = readZip(zipped.file.body);
    expect(new TextDecoder().decode(files[0].bytes)).toContain('Hello');

    const huge = renderExport({
      format: 'json-nested',
      catalog: { en: { common: { hello: 'x'.repeat(20 * 1024 * 1024 + 1) } } },
      zip: false,
    });
    expect(huge.ok).toBe(false);
    if (!huge.ok) expect(huge.status).toBe(413);
  });
});
