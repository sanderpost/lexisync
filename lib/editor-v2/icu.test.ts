import { describe, expect, it } from 'vitest';
import { hasIcu, icuMissingCategories, icuSegments } from './icu';

describe('ICU highlighting and validation (ED-15)', () => {
  it('detects ICU', () => {
    expect(hasIcu('{n, plural, one {# file} other {# files}}')).toBe(true);
    expect(hasIcu('{gender, select, male {he} other {they}}')).toBe(true);
    expect(hasIcu('Hello {name}')).toBe(false);
  });

  it('splits structure from text', () => {
    expect(icuSegments('You have {n, plural, one {# file} other {# files}}.')).toEqual([
      { text: 'You have ', icu: false },
      { text: '{n, plural, one {#', icu: true },
      { text: ' file', icu: false },
      { text: '} other {#', icu: true },
      { text: ' files', icu: false },
      { text: '}}', icu: true },
      { text: '.', icu: false },
    ]);
    // Nested select inside a plural branch; plain braces stay text; offset.
    expect(
      icuSegments('{g, select, male {{n, plural, offset:1 =0 {nobody} other {{x}}}} other {y}}')
        .filter((s) => s.icu)
        .map((s) => s.text),
    ).toEqual(['{g, select, male {{n, plural, offset:1 =0 {', '} other {', '}}} other {', '}}']);
    expect(icuSegments('Hi {name} #1')).toEqual([{ text: 'Hi {name} #1', icu: false }]);
    // Unbalanced: a stray closing brace and text inside the ICU block stay plain.
    expect(icuSegments('} {n, plural, x other {a}')).toEqual([
      { text: '} ', icu: false },
      { text: '{n, plural,', icu: true },
      { text: ' x', icu: false },
      { text: ' other {', icu: true },
      { text: 'a', icu: false },
      { text: '}', icu: true },
    ]);
    expect(icuSegments('{n, plural, one {a} ? }').map((s) => s.icu)).toEqual([
      true,
      false,
      true,
      false,
      true,
    ]);
  });

  it('checks ICU plural categories against the row language', () => {
    expect(icuMissingCategories('{n, plural, one {# plik} other {# pliku}}', 'pl')).toEqual([
      'few',
      'many',
    ]);
    expect(icuMissingCategories('{n, plural, one {#} other {#}}', 'nl')).toEqual([]);
    expect(icuMissingCategories('{n, plural, =0 {none} other {#}}', 'ja')).toEqual([]);
    // select / selectordinal are not plural categories.
    expect(icuMissingCategories('{g, select, male {a} other {b}}', 'pl')).toEqual([]);
    expect(icuMissingCategories('{n, selectordinal, one {#st} other {#th}}', 'pl')).toEqual([]);
    expect(icuMissingCategories('plain', 'pl')).toEqual([]);
  });
});
