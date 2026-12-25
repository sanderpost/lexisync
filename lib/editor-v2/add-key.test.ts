import { describe, expect, it } from 'vitest';
import {
  addKeyFilterAdjustments,
  addKeyNeedsFilterChange,
  bumpNamespaceSummary,
  compareCatalogKeys,
  emptyAddKeyForm,
  focusLangAfterAdd,
  insertKeySorted,
  validateAddKey,
} from './add-key';

const form = (p: Partial<ReturnType<typeof emptyAddKeyForm>> = {}) => ({
  ...emptyAddKeyForm('common'),
  ...p,
});

describe('add key (ED-21)', () => {
  it('builds the request with description and maxLength', () => {
    expect(
      validateAddKey(
        form({
          identifier: ' home.title ',
          namespace: ' marketing ',
          description: ' Kop op de homepage ',
          maxLength: ' 40 ',
          source: 'Welcome',
        }),
      ),
    ).toEqual({
      ok: true,
      body: {
        identifier: 'home.title',
        namespace: 'marketing',
        description: 'Kop op de homepage',
        maxLength: 40,
      },
      source: 'Welcome',
    });
  });

  it('omits empty optional fields and defaults the namespace', () => {
    expect(validateAddKey(form({ identifier: 'a', namespace: ' ' }))).toEqual({
      ok: true,
      body: { identifier: 'a', namespace: 'common' },
      source: '',
    });
  });

  it('rejects invalid input per field', () => {
    expect(validateAddKey(form())).toMatchObject({
      ok: false,
      field: 'identifier',
      error: 'identifierRequired',
    });
    expect(validateAddKey(form({ identifier: 'a b' }))).toMatchObject({
      error: 'identifierSpaces',
    });
    expect(validateAddKey(form({ identifier: 'a', namespace: 'x/y' }))).toMatchObject({
      field: 'namespace',
      error: 'namespaceInvalid',
    });
    expect(validateAddKey(form({ identifier: 'a', description: 'x'.repeat(1001) }))).toMatchObject({
      field: 'description',
      error: 'descriptionTooLong',
    });
    for (const m of ['0', '-1', '1.5', 'abc', '100001'])
      expect(validateAddKey(form({ identifier: 'a', maxLength: m }))).toMatchObject({
        field: 'maxLength',
        error: 'maxLengthInvalid',
      });
  });

  it('focuses a target after a source value, else the source row', () => {
    const base = { source: 'en', visibleTargets: ['nl', 'de'], showSource: true };
    expect(focusLangAfterAdd({ ...base, hasSource: true })).toBe('nl');
    expect(focusLangAfterAdd({ ...base, hasSource: false })).toBe('en');
    expect(focusLangAfterAdd({ ...base, hasSource: false, showSource: false })).toBe('nl');
    expect(focusLangAfterAdd({ ...base, hasSource: true, visibleTargets: [] })).toBe('en');
  });
});

const k = (identifier: string, id = identifier, namespace = 'common') => ({
  id,
  identifier,
  namespace,
});

describe('insertKeySorted (ED-21b)', () => {
  it('inserts by identifier, then id, and is a no-op for a duplicate id', () => {
    const keys = [k('aaa'), k('hello'), k('zzz')];
    expect(insertKeySorted(keys, k('mmm')).map((x) => x.identifier)).toEqual([
      'aaa',
      'hello',
      'mmm',
      'zzz',
    ]);
    expect(insertKeySorted(keys, k('000')).map((x) => x.identifier)[0]).toBe('000');
    expect(
      insertKeySorted(keys, k('zzz2', 'z2'))
        .map((x) => x.identifier)
        .at(-1),
    ).toBe('zzz2');
    const sameId = insertKeySorted(keys, k('hello', 'hello'));
    expect(sameId).toBe(keys);
    expect(compareCatalogKeys(k('a', 'b'), k('a', 'a'))).toBeGreaterThan(0);
    expect(insertKeySorted([k('a', 'a2'), k('a', 'c')], k('a', 'b')).map((x) => x.id)).toEqual([
      'a2',
      'b',
      'c',
    ]);
    const mixed = [k('aaa', 'a', 'common'), k('zzz', 'z', 'common'), k('e', 'e', 'errors')];
    expect(insertKeySorted(mixed, k('mmm', 'm', 'common')).map((x) => x.id)).toEqual([
      'a',
      'm',
      'z',
      'e',
    ]);
    expect(
      insertKeySorted(mixed, k('a', 'x', 'auth')).map((x) => `${x.namespace}:${x.id}`),
    ).toEqual(['auth:x', 'common:a', 'common:z', 'errors:e']);
    expect(insertKeySorted(mixed, k('zz', 'zz', 'zzz')).map((x) => x.namespace)).toEqual([
      'common',
      'common',
      'errors',
      'zzz',
    ]);
    expect(insertKeySorted([], { id: 'z', identifier: 'z' }).map((x) => x.id)).toEqual(['z']);
    expect(compareCatalogKeys({ id: 'b' }, { id: 'a' })).toBeGreaterThan(0);
    expect(compareCatalogKeys({ id: 'a', identifier: 'x' }, { id: 'b' })).toBeGreaterThan(0);
    // Missing namespace is treated as "" (before named groups; among themselves by identifier).
    const bare = [
      { id: 'b', identifier: 'm' },
      { id: 'c', identifier: 'z', namespace: 'common' },
    ];
    expect(insertKeySorted(bare, { id: 'a', identifier: 'a' }).map((x) => x.id)).toEqual([
      'a',
      'b',
      'c',
    ]);
    expect(
      insertKeySorted([{ id: 'b', identifier: 'm' }], {
        id: 'a',
        identifier: 'a',
        namespace: 'common',
      }).map((x) => x.id),
    ).toEqual(['b', 'a']);
    expect(
      insertKeySorted([{ id: 'c', identifier: 'z', namespace: 'common' }], {
        id: 'a',
        identifier: 'a',
      }).map((x) => `${x.namespace ?? ''}:${x.id}`),
    ).toEqual([':a', 'common:c']);
  });
});

describe('bumpNamespaceSummary (ED-21b)', () => {
  it('increments an existing namespace and inserts a new one in name order', () => {
    const s = [
      { name: 'common', keyCount: 2 },
      { name: 'errors', keyCount: 0 },
    ];
    expect(bumpNamespaceSummary(s, 'common')).toEqual([
      { name: 'common', keyCount: 3 },
      { name: 'errors', keyCount: 0 },
    ]);
    expect(bumpNamespaceSummary(s, 'auth')).toEqual([
      { name: 'auth', keyCount: 1 },
      { name: 'common', keyCount: 2 },
      { name: 'errors', keyCount: 0 },
    ]);
    expect(bumpNamespaceSummary(s, 'zzz')).toEqual([
      { name: 'common', keyCount: 2 },
      { name: 'errors', keyCount: 0 },
      { name: 'zzz', keyCount: 1 },
    ]);
    expect(bumpNamespaceSummary([], 'common')).toEqual([{ name: 'common', keyCount: 1 }]);
    expect(bumpNamespaceSummary([{ name: 'common', keyCount: 1 }], 'common', 2)).toEqual([
      { name: 'common', keyCount: 3 },
    ]);
  });
});

describe('addKeyFilterAdjustments (ED-21b)', () => {
  const key = { identifier: 'home.title', namespace: 'errors' };
  const base = {
    q: '',
    namespace: '',
    status: null as string | null,
    flags: [] as string[],
    filterLang: 'nl',
    sourceLang: 'en',
    hasSource: false,
  };

  it('keeps a matching view and relaxes one that would hide the key', () => {
    expect(addKeyFilterAdjustments(key, base)).toEqual({
      clearSearch: false,
      namespace: '',
      clearStatus: false,
      clearFlags: false,
    });
    expect(addKeyNeedsFilterChange(addKeyFilterAdjustments(key, base), base)).toBe(false);
    expect(addKeyFilterAdjustments(key, { ...base, q: 'home', namespace: 'errors' })).toEqual({
      clearSearch: false,
      namespace: 'errors',
      clearStatus: false,
      clearFlags: false,
    });
    const hidden = addKeyFilterAdjustments(key, {
      ...base,
      q: 'hello',
      namespace: 'common',
      status: 'reviewed',
      flags: ['stale'],
    });
    expect(hidden).toEqual({
      clearSearch: true,
      namespace: 'errors',
      clearStatus: true,
      clearFlags: true,
    });
    expect(addKeyNeedsFilterChange(hidden, { q: 'hello', namespace: 'common' })).toBe(true);
  });

  it('keeps an untranslated target filter and a reviewed source filter when a source was saved', () => {
    expect(
      addKeyFilterAdjustments(key, { ...base, status: 'untranslated', hasSource: true }),
    ).toMatchObject({ clearStatus: false });
    expect(
      addKeyFilterAdjustments(key, {
        ...base,
        status: 'untranslated',
        filterLang: 'en',
        hasSource: true,
      }),
    ).toMatchObject({ clearStatus: true });
    expect(
      addKeyFilterAdjustments(key, {
        ...base,
        status: 'reviewed',
        filterLang: 'en',
        hasSource: true,
      }),
    ).toMatchObject({ clearStatus: false });
    expect(addKeyFilterAdjustments(key, { ...base, status: 'all' })).toMatchObject({
      clearStatus: false,
    });
    expect(addKeyFilterAdjustments(key, { ...base, q: 'HOME' })).toMatchObject({
      clearSearch: false,
    });
  });

  it('UX-02: incomplete keeps a new untranslated target visible, clears for a reviewed source', () => {
    expect(
      addKeyFilterAdjustments(key, { ...base, status: 'incomplete', filterLang: 'nl' }),
    ).toMatchObject({ clearStatus: false });
    expect(
      addKeyFilterAdjustments(key, {
        ...base,
        status: 'incomplete',
        filterLang: 'en',
        sourceLang: 'en',
        hasSource: true,
      }),
    ).toMatchObject({ clearStatus: true });
  });
});
