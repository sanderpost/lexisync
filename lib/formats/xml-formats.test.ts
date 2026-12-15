import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse, serialize, listFormats, FormatParseError } from './index';
import type { FormatEntry, FormatId, FormatOptions } from './types';

const fixture = (name: string) => readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');

function sorted(entries: readonly FormatEntry[]) {
  return entries
    .map((entry) => ({
      namespace: entry.namespace,
      key: entry.key,
      value: entry.value,
      ...(entry.source ? { source: entry.source } : {}),
      ...(entry.comment ? { comment: entry.comment } : {}),
    }))
    .sort((a, b) => `${a.namespace}\0${a.key}`.localeCompare(`${b.namespace}\0${b.key}`));
}

function roundTrip(id: FormatId, name: string, options?: FormatOptions) {
  const first = parse(id, fixture(name), options);
  expect(first.warnings, JSON.stringify(first.warnings, null, 2)).toEqual([]);
  const out = serialize(id, first.entries, options);
  expect(out.warnings, JSON.stringify(out.warnings, null, 2)).toEqual([]);
  const second = parse(id, out.output, options);
  expect(second.warnings, JSON.stringify(second.warnings, null, 2)).toEqual([]);
  expect(sorted(second.entries)).toEqual(sorted(first.entries));
  return first.entries;
}

const codes = (warnings: { code: string }[]) => warnings.map((warning) => warning.code);

describe('xliff, android and arb', () => {
  it('lists the new formats', () => {
    expect(listFormats().slice(0, 8)).toEqual([
      'json-nested',
      'json-flat',
      'yaml',
      'po',
      'xliff-1.2',
      'xliff-2.0',
      'android-xml',
      'arb',
    ]);
  });

  it('round-trips XLIFF 1.2, including a plural group', () => {
    const entries = roundTrip('xliff-1.2', 'messages.xlf');
    expect(sorted(entries)).toEqual([
      {
        namespace: 'common',
        key: 'hello',
        value: 'Hello',
        source: 'Hello',
        comment: 'Greeting',
      },
      {
        namespace: 'common',
        key: 'items_one',
        value: '{{count}} item',
        source: '{{count}} item',
      },
      {
        namespace: 'common',
        key: 'items_other',
        value: '{{count}} items',
        source: '{{count}} items',
      },
    ]);
  });

  it('round-trips XLIFF 2.0', () => {
    const entries = roundTrip('xliff-2.0', 'messages.xliff');
    expect(entries.find((entry) => entry.key === 'hello')?.comment).toBe('Greeting');
    expect(entries.map((entry) => entry.key).sort()).toEqual(['hello', 'items_one', 'items_other']);
  });

  it('round-trips Android XML plurals to i18next suffixes', () => {
    const entries = roundTrip('android-xml', 'strings.xml');
    expect(sorted(entries)).toEqual([
      { namespace: 'default', key: 'hello', value: 'Hello' },
      { namespace: 'default', key: 'items_one', value: '%d item' },
      { namespace: 'default', key: 'items_other', value: '%d items' },
      { namespace: 'default', key: 'lines', value: 'Hello\nworld' },
    ]);
  });

  it('round-trips ARB descriptions and suffix keys', () => {
    const entries = roundTrip('arb', 'app.arb', { language: 'en' });
    expect(sorted(entries)).toEqual([
      { namespace: 'default', key: 'hello', value: 'Hello', comment: 'Greeting' },
      { namespace: 'default', key: 'items_one', value: '{{count}} item' },
      { namespace: 'default', key: 'items_other', value: '{{count}} items' },
    ]);
  });
});

describe('xliff, android and arb warnings', () => {
  it('names XLIFF constructs it cannot keep', () => {
    const parsed = parse(
      'xliff-1.2',
      [
        '<xliff version="1.2">',
        '<file original="common">',
        '<body>',
        '<trans-unit id="hello"><source>Hi</source><target>Ho</target>',
        '<alt-trans><target>Old</target></alt-trans></trans-unit>',
        '<group id="g" restype="x-other"><trans-unit id="a"><source>A</source></trans-unit></group>',
        '<trans-unit><source>no id</source></trans-unit>',
        '</body></file></xliff>',
      ].join(''),
    );
    expect(codes(parsed.warnings)).toEqual(
      expect.arrayContaining(['alt_trans', 'unsupported_group', 'empty_key']),
    );
    expect(parsed.warnings.map((warning) => warning.message).join('\n')).toContain('Old');
    expect(parsed.entries.find((entry) => entry.key === 'a')?.value).toBe('A');
    expect(parsed.entries.find((entry) => entry.key === 'hello')?.value).toBe('Ho');

    const extra = parse(
      'xliff-2.0',
      '<xliff version="2.0"><file id="common"><unit id="hello"><segment><source>One</source><target>Een</target></segment><segment><target>Twee</target></segment></unit><unit id="empty"></unit></file></xliff>',
    );
    expect(codes(extra.warnings)).toEqual(
      expect.arrayContaining(['multiple_segments', 'incomplete_entry']),
    );
    expect(extra.entries.map((entry) => entry.key)).toEqual(['hello', 'hello#2']);
    expect(extra.warnings.map((warning) => warning.message).join('\n')).toContain('Twee');

    expect(() => parse('xliff-1.2', '<xliff version="2.0"></xliff>')).toThrow(/2\.0/);
    expect(() => parse('xliff-1.2', '<resources/>')).toThrow(FormatParseError);
    expect(() => parse('xliff-2.0', '   ')).toThrow(FormatParseError);
    expect(() => parse('xliff-1.2', '<xliff')).toThrow(FormatParseError);
  });

  it('names Android constructs it cannot keep', () => {
    const parsed = parse(
      'android-xml',
      [
        '<resources>',
        '<string name="hi">Hello <b>name</b>!</string>',
        '<string name="skip" translatable="false">Secret</string>',
        '<string name="quote">It\\\'s \\u0041 \\q</string>',
        '<plurals name="n"><item quantity="one">1</item><item quantity="zero">0</item><item quantity="many">lots</item></plurals>',
        '<plurals name="n"><item quantity="foo">nope</item></plurals>',
        '<string-array name="colors"><item>Red</item><item>Blue</item></string-array>',
        '<integer name="n">1</integer>',
        '<string>no name</string>',
        '</resources>',
      ].join(''),
    );
    expect(codes(parsed.warnings)).toEqual(
      expect.arrayContaining([
        'markup',
        'not_translatable',
        'unknown_escape',
        'unknown_quantity',
        'string_array',
        'unsupported_tag',
        'empty_key',
      ]),
    );
    const text = parsed.warnings.map((warning) => warning.message).join('\n');
    expect(text).toContain('name');
    expect(text).toContain('nope');
    expect(text).toContain('Red');
    expect(parsed.entries.find((entry) => entry.key === 'hi')?.value).toBe('Hello !');
    expect(parsed.entries.find((entry) => entry.key === 'skip')?.value).toBe('Secret');
    expect(parsed.entries.find((entry) => entry.key === 'quote')?.value).toBe("It's A q");
    expect(parsed.entries.find((entry) => entry.key === 'colors.0')?.value).toBe('Red');
    expect(parsed.entries.map((entry) => entry.key)).toEqual(
      expect.arrayContaining(['n_one', 'n_zero']),
    );
    expect(() => parse('android-xml', '<xliff/>')).toThrow(/resources/);
  });

  it('splits ARB ICU plurals and keeps metadata it cannot store in the warning', () => {
    const parsed = parse(
      'arb',
      JSON.stringify({
        '@@locale': 'en',
        '@@context': { note: 'keep me' },
        items: '{count, plural, one{{count} item} other{{count} items} =0{none}}',
        broken: 'Hello {count, plural, one{x}',
        '@items': { description: 'Things', placeholders: { count: { type: 'int' } } },
        weird: { not: 'a string' },
      }),
    );
    expect(codes(parsed.warnings)).toEqual(
      expect.arrayContaining([
        'arb_metadata',
        'icu_plural_expanded',
        'unknown_quantity',
        'icu_plural',
        'unsupported_value',
      ]),
    );
    const text = parsed.warnings.map((warning) => warning.message).join('\n');
    expect(text).toContain('keep me');
    expect(text).toContain('none');
    expect(text).toContain('placeholders');
    expect(sorted(parsed.entries.filter((entry) => entry.key.startsWith('items')))).toEqual([
      { namespace: 'default', key: 'items_one', value: '{count} item', comment: 'Things' },
      { namespace: 'default', key: 'items_other', value: '{count} items', comment: 'Things' },
    ]);
    expect(parsed.entries.find((entry) => entry.key === 'broken')?.value).toContain('plural');
    expect(() => parse('arb', '')).toThrow(FormatParseError);
    expect(() => parse('arb', '[]')).toThrow(/object/);
    expect(() => parse('arb', '{')).toThrow(FormatParseError);
  });
});
