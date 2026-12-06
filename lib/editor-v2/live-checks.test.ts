import { describe, expect, it } from 'vitest';
import { findingMessage } from './i18n/format';
import { makeT } from './test/i18n';
import { canApprove, liveChecks, sourcePlaceholder, splitTokens, tokenSpans } from './live-checks';

const nl = makeT('nl');
const en = makeT('en');
const msg = (f: Parameters<typeof findingMessage>[1], t = nl) => findingMessage(t, f);
const codes = (f: { code: string }[]) => f.map((x) => x.code);

describe('liveChecks', () => {
  it('missing {{count}} is an error that blocks approving', () => {
    const f = liveChecks({
      source: 'You have {{count}} items',
      value: 'Je hebt items',
      isSource: false,
    });
    expect(f[0]).toMatchObject({ code: 'placeholder_mismatch', severity: 'error' });
    expect(msg(f[0])).toContain('ontbreekt: {{count}}');
    expect(msg(f[0], en)).toContain('missing: {{count}}');
    expect(canApprove(f)).toBe(false);
    const extra = liveChecks({ source: 'Hi', value: 'Hoi {name}', isSource: false });
    expect(msg(extra[0])).toContain('extra: {name}');
    expect(msg(extra[0], en)).toContain('extra: {name}');
  });

  it('maps syntax, plural and markup findings', () => {
    expect(codes(liveChecks({ source: 'a', value: 'b {', isSource: false }))).toContain(
      'invalid_message_syntax',
    );
    const plural = liveChecks({
      source: '{n, plural, one {# item} other {# items}}',
      value: '{n, plural, one {# ding}}',
      isSource: false,
    });
    const missing = plural.find((x) => x.code === 'missing_plural_form')!;
    expect(msg(missing)).toContain('Meervoudsvorm');
    expect(msg(missing, en)).toContain('Plural form');
    const markup = liveChecks({ source: 'Hi <b>you</b>', value: 'Hoi jij', isSource: false });
    expect(markup.find((x) => x.code === 'markup_mismatch')).toMatchObject({ severity: 'warning' });
    expect(canApprove(markup)).toBe(true);
  });

  it('whitespace, double spaces, line breaks and end punctuation', () => {
    const f = liveChecks({ source: 'Hello there.', value: ' Hallo  daar ', isSource: false });
    expect(codes(f)).toEqual([
      'leading_whitespace',
      'trailing_whitespace',
      'double_space',
      'end_punctuation',
    ]);
    expect(msg(f[3])).toBe('Eindigt niet met "." zoals de bron');
    expect(msg(f[3], en)).toBe('Does not end with "." like the source');
    const g = liveChecks({ source: 'Line\nTwo', value: 'Regel een!', isSource: false });
    expect(codes(g)).toEqual(['line_breaks', 'end_punctuation']);
    expect(msg(g[0])).toBe('Aantal regelafbrekingen wijkt af (bron 1, vertaling 0)');
    expect(msg(g[1])).toBe('Eindigt met "!", de bron niet');
    expect(msg(g[0], en)).toBe('Number of line breaks differs (source 1, translation 0)');
    expect(msg(g[1], en)).toBe('Ends with "!", the source does not');
  });

  it('does not flag whitespace the source has too; source rows skip comparisons', () => {
    expect(liveChecks({ source: ' a  b ', value: ' x  y ', isSource: false })).toEqual([]);
    expect(liveChecks({ source: '', value: 'One\nTwo.', isSource: true })).toEqual([]);
    expect(liveChecks({ source: undefined, value: 'x', isSource: false })).toEqual([]);
    expect(liveChecks({ source: 'x', value: '   ', isSource: false })).toEqual([]);
  });

  it('over max length is a warning with the overflow count', () => {
    expect(liveChecks({ source: 'abc', value: 'abcd', isSource: false, maxLength: 3 })).toEqual([
      { code: 'over_length', severity: 'warning', params: { over: 1, max: 3 } },
    ]);
    const [one] = liveChecks({ source: 'abc', value: 'abcd', isSource: false, maxLength: 3 });
    const [two] = liveChecks({ source: 'abc', value: 'abcde', isSource: false, maxLength: 3 });
    expect(msg(one)).toBe('1 teken te lang (max 3)');
    expect(msg(two)).toBe('2 tekens te lang (max 3)');
    expect(msg(one, en)).toBe('1 character too long (max 3)');
    expect(msg(two, en)).toBe('2 characters too long (max 3)');
    expect(liveChecks({ source: 'abc', value: 'abc', isSource: false, maxLength: 3 })).toEqual([]);
  });
});

describe('tokens', () => {
  it('finds placeholders and HTML tags as spans', () => {
    expect(tokenSpans('Hi {{name}}, <b>%s</b> $t(x)').map((t) => t.text)).toEqual([
      '{{name}}',
      '<b>',
      '%s',
      '</b>',
      '$t(x)',
    ]);
    expect(tokenSpans('{count}')[0]).toEqual({ from: 0, to: 7, text: '{count}' });
  });

  it('splits text into plain and token parts', () => {
    expect(splitTokens('a {x} b')).toEqual([
      { text: 'a ', token: false },
      { text: '{x}', token: true },
      { text: ' b', token: false },
    ]);
    expect(splitTokens('{x}')).toEqual([{ text: '{x}', token: true }]);
    expect(splitTokens('')).toEqual([]);
  });

  it('source placeholder n, de-duplicated', () => {
    expect(sourcePlaceholder('{a} {b} {a}', 2)).toBe('{b}');
    expect(sourcePlaceholder('{a}', 3)).toBeNull();
    expect(sourcePlaceholder(undefined, 1)).toBeNull();
  });

  it('ICU plurals: categories the row language needs (ED-15)', () => {
    const value = '{n, plural, one {# ding} other {# dingen}}';
    expect(liveChecks({ source: value, value, isSource: false, lang: 'nl' })).toEqual([]);
    const pl = liveChecks({ source: value, value, isSource: false, lang: 'pl' });
    expect(pl).toEqual([
      {
        code: 'icu_plural_categories',
        severity: 'warning',
        params: { lang: 'pl', categories: ['few', 'many'] },
      },
    ]);
    const ar = '{n, plural, zero {0} one {1} two {2} few {f} many {m} other {o}}';
    expect(liveChecks({ source: ar, value: ar, isSource: false, lang: 'ar' })).toEqual([]);
    const ja = liveChecks({
      source: '',
      value: '{n, plural, one {x}}',
      isSource: true,
      lang: 'ja',
    });
    const jaFinding = ja.find((f) => f.code === 'icu_plural_categories')!;
    expect(msg(jaFinding)).toBe('ICU-meervoud mist categorie voor ja: other');
    expect(msg(jaFinding, en)).toBe('ICU plural is missing a category for ja: other');
    expect(msg(pl[0])).toBe('ICU-meervoud mist categorieën voor pl: few, many');
    expect(msg(pl[0], en)).toBe('ICU plural is missing categories for pl: few, many');
    // Unbalanced braces stay a blocking syntax error, shown inline.
    expect(
      liveChecks({ source: 'a', value: '{n, plural, one {x}', isSource: false, lang: 'nl' }).map(
        (f) => f.code,
      ),
    ).toContain('invalid_message_syntax');
  });
});
