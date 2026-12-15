import { describe, expect, it, vi } from 'vitest';
import {
  formatMissingPluralSummary,
  missingPluralCategories,
  missingPluralsInLocale,
  reportMissingPlurals,
} from './plurals.js';

const categories = (lang, ordinal = false) =>
  new Intl.PluralRules(lang, { type: ordinal ? 'ordinal' : 'cardinal' }).resolvedOptions()
    .pluralCategories;

/** ICU does not promise one order across Node builds, so compare the set. */
const asSet = (list) => [...list].sort();

/** Missing categories in this runtime's Intl order. */
const gaps = (lang, present, ordinal = false) => {
  const have = new Set(present);
  return categories(lang, ordinal).filter((category) => !have.has(category));
};

describe('missingPluralCategories', () => {
  it('uses Intl.PluralRules categories for en, nl, pl, ru, ar and ja', () => {
    expect(asSet(categories('en'))).toEqual(['one', 'other']);
    expect(asSet(categories('nl'))).toEqual(['one', 'other']);
    expect(asSet(categories('pl'))).toEqual(['few', 'many', 'one', 'other']);
    expect(asSet(categories('ru'))).toEqual(['few', 'many', 'one', 'other']);
    expect(asSet(categories('ar'))).toEqual(['few', 'many', 'one', 'other', 'two', 'zero']);
    expect(asSet(categories('ja'))).toEqual(['other']);

    // English and Dutch need one + other. Polish and Russian also need few and many.
    expect(missingPluralCategories('en', ['one', 'other'])).toEqual([]);
    expect(missingPluralCategories('nl', ['files_one', 'files_other'])).toEqual([]);
    expect(missingPluralCategories('en', ['other'])).toEqual(gaps('en', ['other']));
    expect(missingPluralCategories('nl', ['one'])).toEqual(gaps('nl', ['one']));
    expect(missingPluralCategories('pl', ['one', 'few', 'other'])).toEqual(['many']);
    expect(missingPluralCategories('pl', ['one', 'few', 'many', 'other'])).toEqual([]);
    expect(missingPluralCategories('ru', ['other'])).toEqual(gaps('ru', ['other']));
    expect(asSet(missingPluralCategories('ru', ['other']))).toEqual(['few', 'many', 'one']);
    expect(missingPluralCategories('ru', ['one', 'few', 'many', 'other'])).toEqual([]);
    // Arabic needs every CLDR category, including zero and two.
    expect(missingPluralCategories('ar', ['one', 'other'])).toEqual(gaps('ar', ['one', 'other']));
    expect(asSet(missingPluralCategories('ar', ['one', 'other']))).toEqual([
      'few',
      'many',
      'two',
      'zero',
    ]);
    expect(missingPluralCategories('ar', categories('ar'))).toEqual([]);
    // Japanese only needs other. An extra _one is not a gap.
    expect(missingPluralCategories('ja', ['other'])).toEqual([]);
    expect(missingPluralCategories('ja', ['one', 'other'])).toEqual([]);
    expect(missingPluralCategories('ja', [])).toEqual(['other']);
  });

  it('ignores tokens that are not plural suffixes and accepts a Set', () => {
    expect(missingPluralCategories('en', new Set(['other', 'title', 'nope']))).toEqual(['one']);
    expect(missingPluralCategories('pl', ['files_many'], { ordinal: false })).toEqual(
      gaps('pl', ['many']),
    );
    expect(asSet(missingPluralCategories('pl', ['files_many']))).toEqual(['few', 'one', 'other']);
  });

  it('uses ordinal rules when asked, and English rules for a bad language tag', () => {
    expect(asSet(categories('en', true))).toEqual(['few', 'one', 'other', 'two']);
    expect(missingPluralCategories('en', ['place_ordinal_other'], { ordinal: true })).toEqual(
      gaps('en', ['other'], true),
    );
    expect(asSet(missingPluralCategories('en', ['other'], { ordinal: true }))).toEqual([
      'few',
      'one',
      'two',
    ]);
    expect(missingPluralCategories('', ['one', 'other'])).toEqual([]);
    expect(missingPluralCategories('!!', ['other'], { ordinal: true })).toEqual(
      gaps('en', ['other'], true),
    );
  });
});

describe('missingPluralsInLocale', () => {
  const pl = {
    title: 'Tytuł',
    n: 2,
    list: ['a'],
    empty: null,
    phase_one: 'not a plural',
    files_one: '{{count}} plik',
    files_few: '{{count}} pliki',
    files_other: '{{count}} pliku',
    files_many: '   ',
    cart: {
      items_one: '1',
      items_two: '2',
      items_other: 'n',
    },
  };

  it('lists missing categories per pluralised key, in Intl order', () => {
    expect(missingPluralsInLocale('pl', pl)).toEqual([
      { key: 'cart.items', ordinal: false, missing: gaps('pl', ['one', 'two', 'other']) },
      { key: 'files', ordinal: false, missing: ['many'] },
    ]);
    expect(asSet(gaps('pl', ['one', 'two', 'other']))).toEqual(['few', 'many']);
    expect(missingPluralsInLocale('en', pl)).toEqual([]);
    expect(missingPluralsInLocale('nl', pl)).toEqual([]);
    expect(missingPluralsInLocale('ja', { files_other: 'ファイル' })).toEqual([]);
    expect(missingPluralsInLocale('ru', { files_one: 'a', files_other: 'b' })).toEqual([
      { key: 'files', ordinal: false, missing: gaps('ru', ['one', 'other']) },
    ]);
    expect(asSet(gaps('ru', ['one', 'other']))).toEqual(['few', 'many']);
    expect(missingPluralsInLocale('ar', { n_other: 'n' })).toEqual([
      { key: 'n', ordinal: false, missing: gaps('ar', ['other']) },
    ]);
    expect(asSet(gaps('ar', ['other']))).toEqual(['few', 'many', 'one', 'two', 'zero']);
  });

  it('treats two suffix forms without _other as pluralised, and skips non-objects', () => {
    expect(missingPluralsInLocale('en', { files_one: 'a', files_two: 'b' })).toEqual([
      { key: 'files', ordinal: false, missing: ['other'] },
    ]);
    expect(
      missingPluralsInLocale('en', { place_ordinal_one: '1st', place_ordinal_other: 'th' }),
    ).toEqual([{ key: 'place', ordinal: true, missing: gaps('en', ['one', 'other'], true) }]);
    expect(asSet(gaps('en', ['one', 'other'], true))).toEqual(['few', 'two']);
    expect(missingPluralsInLocale('pl', null)).toEqual([]);
    expect(missingPluralsInLocale('pl', undefined)).toEqual([]);
    expect(missingPluralsInLocale('pl', ['files_other'])).toEqual([]);
    expect(missingPluralsInLocale('pl', 'files_other')).toEqual([]);
    expect(missingPluralsInLocale('pl', 0)).toEqual([]);
  });
});

describe('summary', () => {
  it('formats a per-language summary and exits non-zero only when strict', () => {
    const items = [
      { key: 'files', missing: ['few', 'many'] },
      { key: 'place', ordinal: true, missing: ['few', 'one', 'two'] },
    ];
    expect(formatMissingPluralSummary('pl', items)).toBe(
      [
        'missing plural forms (pl): 2',
        '  files: few, many',
        '  place (ordinal): few, one, two',
      ].join('\n'),
    );
    expect(formatMissingPluralSummary('ja', [])).toBe('missing plural forms (ja): 0');

    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const data = { files_one: 'a', files_few: 'b', files_other: 'c' };
    expect(reportMissingPlurals('pl', data)).toBe(0);
    expect(reportMissingPlurals('pl', data, { strict: false })).toBe(0);
    expect(reportMissingPlurals('pl', data, { strict: true })).toBe(1);
    expect(reportMissingPlurals('en', { files_one: 'a', files_other: 'b' }, { strict: true })).toBe(
      0,
    );
    expect(log).toHaveBeenCalledWith('missing plural forms (pl): 1\n  files: many');
    log.mockRestore();
  });
});
