import { describe, expect, it } from 'vitest';
import {
  EMPTY_FILTERS,
  hasFilters,
  percent,
  readFilters,
  toggleFlag,
  writeFilters,
} from './filter-url';

describe('ED-6 filter URL state', () => {
  it('round-trips and keeps other params', () => {
    const f = {
      status: 'needs_review' as const,
      flags: ['stale' as const, 'ai' as const],
      lang: 'nl',
    };
    const s = writeFilters('?langs=nl,de&density=compact', f);
    expect(s).toBe('?langs=nl%2Cde&density=compact&status=needs_review&flags=stale%2Cai&flang=nl');
    expect(readFilters(s)).toEqual(f);
  });
  it('drops defaults and ignores unknown values', () => {
    expect(writeFilters('?status=draft&flang=nl', EMPTY_FILTERS)).toBe('');
    expect(writeFilters('', { ...EMPTY_FILTERS, lang: 'nl' })).toBe('');
    expect(readFilters('?status=bogus&flags=x,stale')).toEqual({
      status: null,
      flags: ['stale'],
      lang: '',
    });
  });
  it('toggles flags, detects filters, computes percentages', () => {
    expect(toggleFlag(['stale'], 'ai')).toEqual(['stale', 'ai']);
    expect(toggleFlag(['stale', 'ai'], 'stale')).toEqual(['ai']);
    expect(hasFilters(EMPTY_FILTERS)).toBe(false);
    expect(hasFilters({ ...EMPTY_FILTERS, flags: ['ai'] })).toBe(true);
    expect(hasFilters({ ...EMPTY_FILTERS, status: 'draft' })).toBe(true);
    expect(percent(0, 0)).toBe(0);
    expect(percent(999, 1000)).toBe(99);
    expect(percent(5, 5)).toBe(100);
  });

  it('UX-02: reads status=incomplete and legacy status=missing from overview links', () => {
    expect(readFilters('?status=incomplete&lang=nl')).toEqual({
      status: 'incomplete',
      flags: [],
      lang: 'nl',
    });
    expect(readFilters('?lang=nl&status=missing').status).toBe('untranslated');
    expect(writeFilters('', { status: 'incomplete', flags: [], lang: 'de' })).toBe(
      '?status=incomplete&flang=de',
    );
  });
});

describe('UX-03 singular flag alias', () => {
  it('reads ?flag=stale / ?flag=issues like ?flags=', () => {
    expect(readFilters('?lang=nl&flag=stale')).toEqual({
      status: null,
      flags: ['stale'],
      lang: 'nl',
    });
    expect(readFilters('?lang=de&flag=issues')).toEqual({
      status: null,
      flags: ['issues'],
      lang: 'de',
    });
    expect(readFilters('?flags=ai&flag=stale').flags).toEqual(['ai']);
  });

  it('drops the alias when writing filters back', () => {
    expect(writeFilters('?lang=nl&flag=stale', readFilters('?lang=nl&flag=stale'))).toBe(
      '?lang=nl&flags=stale&flang=nl',
    );
  });
});
