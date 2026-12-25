import { describe, expect, it } from 'vitest';
import {
  classifyRow,
  flagKeyWhere,
  isOverLength,
  parseEditorStatus,
  parseFlags,
  statusKeyWhere,
} from './status-filter';

describe('classifyRow', () => {
  it('derives the four statuses in order', () => {
    expect(classifyRow(undefined, false)).toBe('untranslated');
    expect(classifyRow({ value: ' ' }, false)).toBe('untranslated');
    expect(
      classifyRow({ value: 'x', contentStatus: 'draft', reviewStatus: 'approved' }, false),
    ).toBe('draft');
    expect(classifyRow({ value: 'x', reviewStatus: 'approved', stale: true }, false)).toBe(
      'needs_review',
    );
    expect(classifyRow({ value: 'x', reviewStatus: 'rejected' }, false)).toBe('needs_review');
    expect(
      classifyRow({ value: 'x', reviewStatus: 'unreviewed', origin: 'reference' }, false),
    ).toBe('reviewed');
    expect(classifyRow({ value: 'x', reviewStatus: 'approved' }, false)).toBe('reviewed');
    expect(classifyRow({ value: 'x', stale: true }, true)).toBe('reviewed');
  });
});

describe('parsing', () => {
  it('parses statuses and flags', () => {
    expect(parseEditorStatus('draft')).toBe('draft');
    expect(parseEditorStatus('missing')).toBe('untranslated');
    expect(parseEditorStatus('stale')).toBeNull();
    expect(parseEditorStatus(null)).toBeNull();
    expect(parseFlags('issues, stale,nope')).toEqual(['stale', 'issues']);
    expect(parseFlags(undefined)).toEqual([]);
  });

  it('isOverLength counts code points', () => {
    expect(isOverLength('abcd', 3)).toBe(true);
    expect(isOverLength('abc', 3)).toBe(false);
    expect(isOverLength('😀😀', 2)).toBe(false);
    expect(isOverLength('abcd', null)).toBe(false);
    expect(isOverLength(null, 0)).toBe(false);
  });
});

describe('where builders', () => {
  it('source rows never need review', () => {
    expect(statusKeyWhere('needs_review', 'en', 'en')).toEqual({ id: { in: [] } });
    expect(statusKeyWhere('reviewed', 'en', 'en')).toEqual({
      translations: {
        some: { languageCode: 'en', value: { not: '' }, contentStatus: { not: 'draft' } },
      },
    });
  });

  it('flags', () => {
    expect(flagKeyWhere('stale', 'nl')).toEqual({
      translations: { some: { languageCode: 'nl', stale: true } },
    });
    expect(flagKeyWhere('ai', 'nl')).toEqual({
      translations: { some: { languageCode: 'nl', origin: 'ai' } },
    });
    expect(flagKeyWhere('over_length', 'nl', ['k1'])).toEqual({ id: { in: ['k1'] } });
    expect(flagKeyWhere('over_length', 'nl')).toEqual({ id: { in: [] } });
    expect(flagKeyWhere('duplicate', 'nl', ['k1'], ['k2', 'k3'])).toEqual({
      id: { in: ['k2', 'k3'] },
    });
    expect(flagKeyWhere('duplicate', 'nl')).toEqual({ id: { in: [] } });
    expect(flagKeyWhere('comments', 'nl')).toEqual({
      comments: {
        some: { resolvedAt: null, OR: [{ languageCode: null }, { languageCode: 'nl' }] },
      },
    });
    expect(flagKeyWhere('issues', 'nl')).toMatchObject({
      qualityIssues: { some: { status: 'open' } },
    });
  });

  it('UX-02: incomplete matches needs_review, draft and untranslated', () => {
    expect(parseEditorStatus('incomplete')).toBe('incomplete');
    expect(statusKeyWhere('incomplete', 'nl', 'en')).toEqual({
      OR: [
        statusKeyWhere('needs_review', 'nl', 'en'),
        statusKeyWhere('draft', 'nl', 'en'),
        statusKeyWhere('untranslated', 'nl', 'en'),
      ],
    });
    const source = statusKeyWhere('incomplete', 'en', 'en') as { OR: unknown[] };
    expect(source.OR[0]).toEqual({ id: { in: [] } });
  });
});
