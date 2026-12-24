import { describe, expect, it } from 'vitest';
import { readBackupVariants, variantsInRestoreOrder } from './variants';

const variants = [
  {
    slug: 'acme',
    name: 'Acme',
    parent: 'tickets',
    terminologyInstruction: null,
    archivedAt: null,
    glossaryTerms: [],
    overrides: [],
  },
  {
    slug: 'tickets',
    name: 'Tickets',
    parent: null,
    terminologyInstruction: 'Use ticket.',
    archivedAt: null,
    glossaryTerms: [
      {
        sourceTerm: 'issue',
        languageCode: 'nl',
        targetTerm: 'ticket',
        kind: 'required',
        caseSensitive: false,
        notes: null,
        enabled: true,
      },
    ],
    overrides: [
      {
        namespace: 'common',
        key: 'a',
        language: 'nl',
        value: 'Ticket',
        contentStatus: 'active',
        reviewStatus: 'approved',
        origin: 'ai',
        stale: true,
      },
    ],
  },
];

describe('backup content variants (REL-01)', () => {
  it('reads variants with glossary terms and overrides', () => {
    const read = readBackupVariants({ variants });
    expect(read).toHaveLength(2);
    expect(read[1]).toMatchObject({
      slug: 'tickets',
      parent: null,
      terminologyInstruction: 'Use ticket.',
    });
    expect(read[1].glossaryTerms[0]).toMatchObject({ sourceTerm: 'issue', kind: 'required' });
    expect(read[1].overrides[0]).toMatchObject({
      contentStatus: 'active',
      reviewStatus: 'approved',
      origin: 'ai',
      stale: true,
    });
  });

  it('restores root variants before children, whatever the file order', () => {
    expect(variantsInRestoreOrder(readBackupVariants(variants)).map((v) => v.slug)).toEqual([
      'tickets',
      'acme',
    ]);
  });

  it('refuses a missing parent, a non-root parent, a duplicate slug and a bad slug', () => {
    expect(() => readBackupVariants([{ ...variants[0], parent: 'nope' }])).toThrow(
      /not in the backup/,
    );
    expect(() =>
      readBackupVariants([
        { ...variants[1], slug: 'grand', parent: 'acme' },
        variants[0],
        variants[1],
      ]),
    ).toThrow(/not a root/);
    expect(() => readBackupVariants([variants[1], variants[1]])).toThrow(/twice/);
    expect(() => readBackupVariants([{ ...variants[1], slug: 'Bad Slug' }])).toThrow(/invalid/);
    expect(() => readBackupVariants({ variants: 'x' })).toThrow(/invalid/);
  });
});
