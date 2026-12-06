import { describe, expect, it } from 'vitest';
import { projectPlurals } from './plurals';
import {
  flatTabs,
  keyIndex,
  parseContextId,
  projectVariants,
  resolveRow,
  rowContent,
  rowRealIds,
  stepFlat,
} from './variants';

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
  meta: Object.fromEntries(Object.keys(translations).map((l) => [l, { reviewStatus: id }])),
});
const project = (keys: ReturnType<typeof k>[], tabs: Record<string, string> = {}, pl = {}) =>
  projectVariants(projectPlurals(keys, { languages: ['nl'], source: 'en', tabs: pl }), {
    languages: ['nl'],
    source: 'en',
    tabs,
  });

describe('context variants (ED-15)', () => {
  it('parses gender contexts only', () => {
    expect(parseContextId('friend_male')).toEqual({ base: 'friend', context: 'male' });
    expect(parseContextId('friend_female')).toEqual({ base: 'friend', context: 'female' });
    expect(parseContextId('error_title')).toBeNull();
    expect(parseContextId('_male')).toBeNull();
  });

  it('base + contexts form one row key with variant tabs', () => {
    const rows = project([
      k('k0', 'friend', { en: 'A friend', nl: 'Een vriend(in)' }),
      k('k1', 'friend_male', { en: 'A boyfriend', nl: 'Een vriend' }),
      k('k2', 'friend_female', { en: 'A girlfriend' }),
      k('k3', 'error_title', { en: 'Oops' }),
      k('k4', 'error', { en: 'Error' }),
    ]);
    expect(rows.map((r) => r.id)).toEqual(['vr:a:friend', 'k3', 'k4']);
    const f = rows[0];
    expect(f.identifier).toBe('friend');
    expect(f.variant!.variants).toEqual(['', 'male', 'female']);
    expect(f.variant!.active).toEqual({ en: '', nl: '' });
    expect(f.translations).toEqual({ en: 'A friend', nl: 'Een vriend(in)' });
    expect(f.meta.nl).toEqual({ reviewStatus: 'k0' });
    expect(rowRealIds(f)).toEqual(['k0', 'k1', 'k2']);
    expect(rowRealIds(rows[1])).toEqual(['k3']);
    expect(rowContent(rows[1], 'nl')).toBe(rows[1]);
  });

  it('a chosen tab picks the member; a context group without base works too', () => {
    const rows = project(
      [k('k1', 'friend_male', { en: 'He', nl: 'Hij' }), k('k2', 'friend_female', { en: 'She' })],
      { 'vr:a:friend|nl': 'female', 'vr:a:friend|en': 'unknown' },
    );
    const f = rows[0];
    expect(f.variant!.variants).toEqual(['male', 'female']);
    expect(f.variant!.active).toEqual({ en: 'male', nl: 'female' });
    expect(f.translations).toEqual({ en: 'He' });
    expect(resolveRow(f, 'nl').id).toBe('k2');
  });

  it('variants combined with plural suffixes', () => {
    const rows = project(
      [
        k('k1', 'friend_one', { en: '{{count}} friend' }),
        k('k2', 'friend_other', { en: '{{count}} friends' }),
        k('k3', 'friend_male_one', { en: '{{count}} boyfriend', nl: '{{count}} vriend' }),
        k('k4', 'friend_male_other', { en: '{{count}} boyfriends' }),
      ],
      { 'vr:a:friend|nl': 'male' },
      { 'pl:a:friend_male|nl': 'other' },
    );
    expect(rows.map((r) => r.id)).toEqual(['vr:a:friend']);
    const f = rows[0];
    expect(rowContent(f, 'nl').id).toBe('pl:a:friend_male');
    expect(resolveRow(f, 'nl').id).toBe('k4');
    expect(resolveRow(f, 'en').id).toBe('k1');
    expect(rowRealIds(f)).toEqual(['k1', 'k2', 'k3', 'k4']);
    expect(flatTabs(f, 'nl')).toEqual([
      { variant: '', pluralId: 'pl:a:friend', cat: 'one' },
      { variant: '', pluralId: 'pl:a:friend', cat: 'other' },
      { variant: 'male', pluralId: 'pl:a:friend_male', cat: 'one' },
      { variant: 'male', pluralId: 'pl:a:friend_male', cat: 'other' },
    ]);
    // nl is on male/other: next wraps to base/one, previous is male/one.
    expect(stepFlat(f, 'nl', 1)).toEqual({ variant: '', pluralId: 'pl:a:friend', cat: 'one' });
    expect(stepFlat(f, 'nl', -1)).toEqual({
      variant: 'male',
      pluralId: 'pl:a:friend_male',
      cat: 'one',
    });
    const idx = keyIndex(rows);
    expect(idx.toReal.get('vr:a:friend')).toEqual(['k1', 'k2', 'k3', 'k4']);
    expect(idx.toView.get('k3')).toBe('vr:a:friend');
  });

  it('flat tabs of plain, plural-only and variant-only rows', () => {
    const plain = project([k('k0', 'title', { en: 'T' })]);
    expect(rows0(plain)).toBe('title');
    expect(flatTabs(plain[0], 'nl')).toEqual([{ variant: null, pluralId: null, cat: null }]);
    expect(stepFlat(plain[0], 'nl', 1)).toBeNull();
    expect(keyIndex(plain).toReal.size).toBe(0);
    const plural = project([k('k1', 'n_one'), k('k2', 'n_other')]);
    expect(stepFlat(plural[0], 'nl', 1)).toEqual({
      variant: null,
      pluralId: 'pl:a:n',
      cat: 'other',
    });
    expect(keyIndex(plural).toReal.get('pl:a:n')).toEqual(['k1', 'k2']);
    const v = project([k('k1', 'x_male'), k('k2', 'x_female')]);
    expect(stepFlat(v[0], 'nl', 1)).toEqual({ variant: 'female', pluralId: null, cat: null });
  });

  it('no context keys: the same array', () => {
    const keys = [k('k0', 'title')];
    expect(projectVariants(keys, { languages: [], source: 'en', tabs: {} })).toBe(keys);
  });
});

function rows0(rows: { identifier: string }[]) {
  return rows[0].identifier;
}
