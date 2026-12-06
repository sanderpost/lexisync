import { describe, expect, it } from 'vitest';
import {
  categoryFor,
  findPluralGroups,
  formValues,
  parsePluralId,
  pluralIdentifier,
  pluralPreview,
  pluralUnits,
  projectPlurals,
  realIds,
  requiredCategories,
  resolveForm,
  stepTab,
  tabsFor,
} from './plurals';

const k = (
  id: string,
  identifier: string,
  translations: Record<string, string> = {},
  ns = 'a',
) => ({
  id,
  identifier,
  namespace: ns,
  translations,
  meta: Object.fromEntries(Object.keys(translations).map((l) => [l, { contentStatus: 'active' }])),
});

describe('plural ids', () => {
  it('parses suffix keys', () => {
    expect(parsePluralId('cart.items_one')).toEqual({
      base: 'cart.items',
      ordinal: false,
      category: 'one',
    });
    expect(parsePluralId('place_ordinal_few')).toEqual({
      base: 'place',
      ordinal: true,
      category: 'few',
    });
    expect(parsePluralId('a_b_other')).toEqual({ base: 'a_b', ordinal: false, category: 'other' });
    expect(parsePluralId('cart.items')).toBeNull();
    expect(parsePluralId('_one')).toBeNull();
    expect(pluralIdentifier('x', true, 'two')).toBe('x_ordinal_two');
    expect(pluralIdentifier('x', false, 'two')).toBe('x_two');
  });
});

describe('CLDR categories (Intl.PluralRules)', () => {
  it('pl: one/few/many/other; en and nl: one/other; ja: other', () => {
    expect(requiredCategories('pl')).toEqual(['one', 'few', 'many', 'other']);
    expect(requiredCategories('en')).toEqual(['one', 'other']);
    expect(requiredCategories('nl')).toEqual(['one', 'other']);
    expect(requiredCategories('ja')).toEqual(['other']);
    expect(requiredCategories('ar')).toEqual(['zero', 'one', 'two', 'few', 'many', 'other']);
    expect(requiredCategories('en', true)).toEqual(['one', 'two', 'few', 'other']);
    // Invalid tags fall back to English rules (cached).
    expect(requiredCategories('!!')).toEqual(['one', 'other']);
    expect(requiredCategories('!!')).toEqual(['one', 'other']);
    expect(requiredCategories('!!', true)).toEqual(['one', 'two', 'few', 'other']);
  });
  it('picks the category for a count; an existing _zero wins for 0', () => {
    expect(categoryFor('pl', 5)).toBe('many');
    expect(categoryFor('pl', 22)).toBe('few');
    expect(categoryFor('en', 0)).toBe('other');
    expect(categoryFor('en', 0, false, true)).toBe('zero');
    expect(categoryFor('en', 0, true, true)).toBe('other');
    expect(categoryFor('en', 2, true)).toBe('two');
  });
  it('renders preview lines for 0, 1, 2, 5, 21', () => {
    expect(
      pluralPreview('pl', {
        one: '{{count}} plik',
        few: '{{ count }} pliki',
        many: '{{count}} plików',
      }),
    ).toEqual([
      { count: 0, category: 'many', text: '0 plików' },
      { count: 1, category: 'one', text: '1 plik' },
      { count: 2, category: 'few', text: '2 pliki' },
      { count: 5, category: 'many', text: '5 plików' },
      { count: 21, category: 'many', text: '21 plików' },
    ]);
    expect(pluralPreview('en', { zero: 'none', other: '{{count}} items' })[0]).toEqual({
      count: 0,
      category: 'zero',
      text: 'none',
    });
    expect(pluralPreview('ja', {})[1].text).toBe('');
  });
});

describe('groups and projection', () => {
  const keys = [
    k('k0', 'title', { en: 'Title' }),
    k('k1', 'files_one', { en: '{{count}} file', pl: '{{count}} plik' }),
    k('k2', 'files_other', { en: '{{count}} files', pl: '{{count}} pliku' }),
    k('k3', 'files_few', { pl: '{{count}} pliki' }),
    k('k4', 'lonely_one', { en: 'x' }),
    k('k5', 'only_other', { en: 'y' }),
    k('k6', 'files_one', { en: 'other ns' }, 'b'),
    k('k7', 'place_ordinal_one', { en: '{{count}}st' }),
    k('k8', 'place_ordinal_other', { en: '{{count}}th' }),
  ];

  it('groups suffix keys per namespace; a lone _one stays plain', () => {
    const g = findPluralGroups(keys);
    expect([...g.keys()]).toEqual(['pl:a:files', 'pl:a:only', 'pl:a:place:ordinal']);
    expect(Object.keys(g.get('pl:a:files')!.forms)).toEqual(['one', 'other', 'few']);
    expect(tabsFor(g.get('pl:a:files')!, 'pl')).toEqual(['one', 'few', 'many', 'other']);
    // A form another language needs (pl few) is no tab in en; ja only has other.
    expect(tabsFor(g.get('pl:a:files')!, 'en')).toEqual(['one', 'other']);
    expect(tabsFor(g.get('pl:a:files')!, 'nl')).toEqual(['one', 'other']);
    expect(tabsFor(g.get('pl:a:files')!, 'ja')).toEqual(['other']);
    const zero = findPluralGroups([k('z0', 'n_zero'), k('z1', 'n_other')]).get('pl:a:n')!;
    expect(tabsFor(zero, 'en')).toEqual(['zero', 'one', 'other']);
    expect(tabsFor(zero, 'ar')).toEqual(['zero', 'one', 'two', 'few', 'many', 'other']);
    const ordZero = findPluralGroups([k('o0', 'n_ordinal_zero'), k('o1', 'n_ordinal_other')]).get(
      'pl:a:n:ordinal',
    )!;
    expect(tabsFor(ordZero, 'nl')).toEqual(['other']);
  });

  it('one view key per group at the first form; rows show the active tab', () => {
    const view = projectPlurals(keys, { languages: ['en', 'pl', 'ja'], source: 'en', tabs: {} });
    expect(view.map((v) => v.id)).toEqual([
      'k0',
      'pl:a:files',
      'k4',
      'pl:a:only',
      'k6',
      'pl:a:place:ordinal',
    ]);
    const files = view[1];
    expect(files.identifier).toBe('files');
    expect(files.plural!.active).toEqual({ en: 'one', pl: 'one', ja: 'other' });
    expect(files.translations).toEqual({ en: '{{count}} file', pl: '{{count}} plik' });
    expect(files.meta.pl).toEqual({ contentStatus: 'active' });
    expect(files.plural!.required.pl).toEqual(['one', 'few', 'many', 'other']);
    expect(resolveForm(files, 'pl').id).toBe('k1');
    expect(realIds(files)).toEqual(['k1', 'k2', 'k3']);
    expect(realIds(view[0])).toEqual(['k0']);
    expect(resolveForm(view[0], 'pl')).toBe(keys[0]);
    expect(formValues(files.plural!, 'pl')).toEqual({
      one: '{{count}} plik',
      other: '{{count}} pliku',
      few: '{{count}} pliki',
    });
  });

  it('a chosen tab selects the form; a missing form is a new suffixed key', () => {
    const view = projectPlurals(keys, {
      languages: ['pl'],
      source: 'en',
      tabs: { 'pl:a:files|pl': 'many', 'pl:a:files|en': 'zero' },
    });
    const files = view[1];
    expect(files.plural!.active).toEqual({ en: 'one', pl: 'many' });
    // pl "many" does not exist yet: no value; en stays on "one".
    expect(files.translations).toEqual({ en: '{{count}} file' });
    const form = resolveForm(files, 'pl');
    expect(form).toMatchObject({ id: 'new:a:files_many', identifier: 'files_many', isNew: true });
    // Source to compare: same category, else other.
    expect(files.plural!.sourceFor.pl).toBe('{{count}} files');
    expect(files.plural!.sourceFor.en).toBe('{{count}} file');
  });

  it('groups without an _other form; no source text when the source has none', () => {
    const view = projectPlurals([k('x1', 'n_one', { pl: 'a' }), k('x2', 'n_few', { pl: 'b' })], {
      languages: ['pl'],
      source: 'en',
      tabs: { 'pl:a:n|pl': 'other' },
    });
    expect(view[0].id).toBe('pl:a:n');
    expect(view[0].plural!.sourceFor).toEqual({});
    expect(resolveForm(view[0], 'pl')).toMatchObject({ identifier: 'n_other', isNew: true });
  });

  it('no groups: the same array', () => {
    const plain = [keys[0]];
    expect(projectPlurals(plain, { languages: ['en'], source: 'en', tabs: {} })).toBe(plain);
  });

  it('steps tabs with wrap-around', () => {
    expect(stepTab(['one', 'other'], 'other', 1)).toBe('one');
    expect(stepTab(['one', 'other'], 'one', -1)).toBe('other');
    expect(stepTab(['one', 'few', 'other'], 'one', 1)).toBe('few');
  });

  it('progress: a group is translated only when all required categories are', () => {
    const g = findPluralGroups(keys);
    const groups = [g.get('pl:a:files')!];
    expect(pluralUnits(groups, 'pl', new Set(['k1', 'k2', 'k3']))).toEqual({
      members: 3,
      doneMembers: 3,
      groups: 1,
      doneGroups: 0, // many missing
    });
    expect(pluralUnits(groups, 'en', new Set(['k1', 'k2']))).toMatchObject({ doneGroups: 1 });
    expect(pluralUnits(groups, 'en', new Set(['k1']))).toMatchObject({
      doneMembers: 1,
      doneGroups: 0,
    });
  });
});

describe('selection mapping', () => {
  it('maps form ids to groups and expands group pairs', async () => {
    const { pluralIndex, viewPairIds, expandPairs } = await import('./plurals');
    const keys = [
      k('k0', 'title', { en: 'T' }),
      k('k1', 'f_one', { en: 'a' }),
      k('k2', 'f_other', { en: 'b' }),
    ];
    const view = projectPlurals(keys, { languages: ['nl'], source: 'en', tabs: {} });
    const idx = pluralIndex(view);
    expect(idx.toReal.get('pl:a:f')).toEqual(['k1', 'k2']);
    expect(viewPairIds(['k1|nl', 'k2|nl', 'k0|nl', 'k2|de'], idx)).toEqual([
      'pl:a:f|nl',
      'k0|nl',
      'pl:a:f|de',
    ]);
    expect(
      expandPairs(
        [
          { keyId: 'pl:a:f', lang: 'nl' },
          { keyId: 'k0', lang: 'nl' },
        ],
        idx,
      ),
    ).toEqual([
      { keyId: 'k1', lang: 'nl' },
      { keyId: 'k2', lang: 'nl' },
      { keyId: 'k0', lang: 'nl' },
    ]);
  });
});
