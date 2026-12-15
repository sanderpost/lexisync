import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseNested } from './nested';
import {
  parse,
  serialize,
  getFormat,
  listFormats,
  UnknownFormatError,
  FormatParseError,
} from './index';
import { categoriesFor, evalPluralFormula, orderEntries, splitPluralKey } from './plurals';
import type { FormatEntry, FormatId, FormatOptions } from './types';

const fixture = (name: string) => readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');

function sorted(entries: readonly FormatEntry[]) {
  return entries
    .map((entry) => ({
      namespace: entry.namespace,
      key: entry.key,
      value: entry.value,
      ...(entry.language ? { language: entry.language } : {}),
      ...(entry.source ? { source: entry.source } : {}),
      ...(entry.comment ? { comment: entry.comment } : {}),
    }))
    .sort((a, b) =>
      `${a.namespace}\0${a.key}\0${a.language ?? ''}`.localeCompare(
        `${b.namespace}\0${b.key}\0${b.language ?? ''}`,
      ),
    );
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

describe('format registry', () => {
  it('lists the formats from this part', () => {
    expect(listFormats().slice(0, 4)).toEqual(['json-nested', 'json-flat', 'yaml', 'po']);
    expect(getFormat('po')?.extensions).toEqual(['po']);
    expect(getFormat('nope')).toBeUndefined();
  });

  it('rejects an unknown format', () => {
    expect(() => parse('xls', '')).toThrow(UnknownFormatError);
    expect(() => serialize('xls', [])).toThrow(/Unknown format "xls"/);
  });
});

describe('round-trip fixtures', () => {
  it('json nested', () => {
    const entries = roundTrip('json-nested', 'nested.json');
    expect(sorted(entries)).toEqual(
      sorted([
        { namespace: 'auth', key: 'login', value: 'Log in' },
        { namespace: 'common', key: 'hello', value: 'Hello' },
        { namespace: 'common', key: 'lines', value: 'Hello\nworld' },
        { namespace: 'common', key: 'cart.title', value: 'Cart' },
        { namespace: 'common', key: 'cart.items_one', value: '{{count}} item' },
        { namespace: 'common', key: 'cart.items_other', value: '{{count}} items' },
        { namespace: 'common', key: 'place_ordinal_one', value: '1st' },
        { namespace: 'common', key: 'place_ordinal_other', value: '{{count}}th' },
      ]),
    );
  });

  it('json flat', () => {
    const entries = roundTrip('json-flat', 'flat.json');
    expect(entries.find((entry) => entry.key === 'ratio:a:b')?.namespace).toBe('common');
  });

  it('yaml', () => {
    const entries = roundTrip('yaml', 'catalog.yaml');
    expect(entries.find((entry) => entry.key === 'cart.items_one')?.value).toBe('{{count}} item');
  });

  it('gettext PO, including a header without our category list', () => {
    const entries = roundTrip('po', 'messages.po', { language: 'en' });
    expect(sorted(entries).filter((entry) => entry.key.startsWith('cart.items'))).toEqual([
      { namespace: 'common', key: 'cart.items_one', value: '{{count}} item' },
      { namespace: 'common', key: 'cart.items_other', value: '{{count}} items' },
    ]);
    expect(entries.find((entry) => entry.key === 'hello')?.comment).toBe('Greeting');
    const standard = roundTrip('po', 'standard-en.po', { language: 'en' });
    expect(sorted(standard)).toEqual([
      { namespace: 'default', key: 'items_one', value: '{{count}} item' },
      { namespace: 'default', key: 'items_other', value: '{{count}} items' },
    ]);
  });

  it('Polish plurals keep one, few, many and other', () => {
    const entries = roundTrip('po', 'messages-pl.po', { language: 'pl' });
    expect(sorted(entries).map((entry) => entry.key)).toEqual([
      'files_few',
      'files_many',
      'files_one',
      'files_other',
    ]);
  });

  it('reads JSON from bytes and a BOM', () => {
    const bytes = new Uint8Array(Buffer.from(fixture('flat.json')));
    expect(parse('json-flat', bytes).entries.length).toBeGreaterThan(0);
    const bom = parse('json-nested', `\uFEFF${fixture('nested.json')}`);
    expect(bom.warnings).toEqual([]);
    expect(bom.entries.length).toBeGreaterThan(0);
  });
});

describe('json and yaml warnings', () => {
  it('rejects empty and invalid JSON, and a document that is not an object', () => {
    expect(() => parse('json-nested', '   ')).toThrow(FormatParseError);
    expect(() => parse('json-nested', '{')).toThrow(/JSON/);
    expect(() => parse('json-flat', '[]')).toThrow(/object/);
    expect(() => parse('json-nested', '[]')).toThrow(FormatParseError);
  });

  it('warns for scalars, null, arrays, empty objects and unsafe keys', () => {
    const parsed = parse(
      'json-nested',
      JSON.stringify({
        common: { count: 2, on: true, empty: null, tags: ['red', 'blue'], label: {} },
        note: 'bare',
      }),
    );
    expect(codes(parsed.warnings)).toEqual(
      expect.arrayContaining([
        'mixed_root',
        'scalar_coerced',
        'null_value',
        'unsupported_value',
        'empty_object',
      ]),
    );
    expect(
      parsed.warnings.find((warning) => warning.code === 'unsupported_value')?.message,
    ).toContain('red');
    expect(parsed.entries.find((entry) => entry.key === 'common.count')?.value).toBe('2');
    expect(parsed.entries.find((entry) => entry.key === 'common.empty')?.value).toBe('');
    expect(parsed.entries.find((entry) => entry.key === 'note')?.namespace).toBe('default');

    const unsafe = parse('json-nested', '{"common":{"__proto__":{"a":"hidden"}}}');
    expect(codes(unsafe.warnings)).toContain('unsafe_key');
    expect(unsafe.warnings.map((warning) => warning.message).join('\n')).toContain('hidden');
    expect(unsafe.entries).toEqual([]);
  });

  it('reads one namespace when the root is a single tree', () => {
    const parsed = parse('json-nested', '{"hello":"Hi","cart":{"title":"Cart"}}', {
      namespace: 'app',
    });
    expect(codes(parsed.warnings)).toContain('mixed_root');
    expect(sorted(parsed.entries)).toEqual([
      { namespace: 'app', key: 'cart.title', value: 'Cart' },
      { namespace: 'app', key: 'hello', value: 'Hi' },
    ]);
  });

  it('warns when a flat value, an empty key or another language cannot be kept', () => {
    const parsed = parse('json-flat', '{"common:":"x",":k":"y","n":1,"list":[1],"e":null}');
    expect(codes(parsed.warnings)).toEqual(
      expect.arrayContaining(['empty_key', 'scalar_coerced', 'unsupported_value', 'null_value']),
    );
    expect(parsed.warnings.map((warning) => warning.message).join('\n')).toContain('1');
    expect(parsed.entries).toEqual([
      { namespace: 'default', key: 'n', value: '1' },
      { namespace: 'default', key: 'e', value: '' },
    ]);

    const out = serialize('json-flat', [
      { namespace: 'common', key: 'a', value: 'A', language: 'en', comment: 'c', source: 'src' },
      { namespace: 'common', key: 'a', value: 'B', language: 'en' },
      { namespace: 'common', key: 'b', value: 'nl', language: 'nl' },
      { namespace: 'common', key: '', value: 'nope' },
    ]);
    expect(codes(out.warnings)).toEqual(
      expect.arrayContaining([
        'source_not_preserved',
        'comment_not_preserved',
        'duplicate_key',
        'mixed_languages',
        'empty_key',
      ]),
    );
    expect(out.warnings.map((warning) => warning.message).join('\n')).toContain('nl');
    expect(JSON.parse(String(out.output))).toEqual({ 'common:a': 'A' });
  });

  it('warns when nested keys collide or a comment cannot be stored', () => {
    const replaced = serialize('json-nested', [
      { namespace: 'common', key: 'cart', value: 'X' },
      { namespace: 'common', key: 'cart.title', value: 'Y' },
    ]);
    expect(codes(replaced.warnings)).toContain('key_conflict');
    expect(replaced.warnings[0].message).toContain('X');
    expect(JSON.parse(String(replaced.output))).toEqual({ common: { cart: { title: 'Y' } } });

    const blocked = serialize('json-nested', [
      { namespace: 'common', key: 'cart.title', value: 'Y' },
      { namespace: 'common', key: 'cart', value: 'X', comment: 'keep me' },
      { namespace: '__proto__', key: 'a', value: 'hidden' },
      { namespace: 'common', key: 'a..b', value: 'gap' },
    ]);
    expect(codes(blocked.warnings)).toEqual(
      expect.arrayContaining(['key_conflict', 'comment_not_preserved', 'unsafe_key', 'empty_key']),
    );
    expect(blocked.warnings.map((warning) => warning.message).join('\n')).toContain('keep me');
  });

  it('warns for dates, binary, circular values and values that are not text', () => {
    const loop: Record<string, unknown> = { a: '1' };
    loop.self = loop;
    const circular: unknown[] = ['item'];
    circular.push(circular);
    const invalid = new Date(Number.NaN);
    const parsed = parseNested(
      {
        common: {
          when: new Date('2020-01-02T03:04:05.000Z'),
          badDate: invalid,
          blob: Buffer.from('hi'),
          loop,
          tags: circular,
          fn: () => 'no',
          long: ['z'.repeat(600)],
        },
      },
      'json-nested',
    );
    expect(codes(parsed.warnings)).toEqual(
      expect.arrayContaining([
        'unsupported_type',
        'binary_value',
        'circular_value',
        'unsupported_value',
      ]),
    );
    expect(parsed.entries.find((entry) => entry.key === 'when')?.value).toBe(
      '2020-01-02T03:04:05.000Z',
    );
    expect(parsed.entries.find((entry) => entry.key === 'badDate')?.value).toBe('Invalid Date');
    expect(parsed.entries.find((entry) => entry.key === 'blob')?.value).toBe(
      Buffer.from('hi').toString('base64'),
    );
    expect(parsed.entries.find((entry) => entry.key === 'loop.a')?.value).toBe('1');
    expect(parsed.warnings.map((warning) => warning.message).join('\n')).toContain(
      '[unserializable value]',
    );
    expect(parsed.warnings.map((warning) => warning.message).join('\n')).toContain(
      'more characters',
    );
  });

  it('reads every YAML document and reports constructs it cannot keep', () => {
    const parsed = parse(
      'yaml',
      [
        'enabled: true',
        'count: 1',
        '---',
        'common:',
        '  hello: Hi',
        '  hello: Ho',
        '---',
        '- just a list',
      ].join('\n'),
    );
    expect(codes(parsed.warnings)).toEqual(
      expect.arrayContaining([
        'multiple_documents',
        'scalar_coerced',
        'yaml_error',
        'unsupported_value',
      ]),
    );
    expect(parsed.entries.find((entry) => entry.key === 'hello')?.value).toBe('Ho');
    expect(parsed.entries.find((entry) => entry.key === 'enabled')?.value).toBe('true');
    const doubled = parse('yaml', 'hello: Hi\n---\nhello: Ho\n');
    expect(codes(doubled.warnings)).toContain('duplicate_key');
    expect(doubled.warnings.map((warning) => warning.message).join('\n')).toContain('Ho');
    expect(doubled.entries).toEqual([{ namespace: 'default', key: 'hello', value: 'Hi' }]);

    expect(parse('yaml', '   ').entries).toEqual([]);
    expect(parse('yaml', '---\n').entries).toEqual([]);

    const binary = parse('yaml', 'common:\n  blob: !!binary aGk=\n');
    expect(codes(binary.warnings)).toContain('binary_value');
    expect(binary.entries[0]?.value).toBe(Buffer.from('hi').toString('base64'));
  });
});

describe('gettext warnings', () => {
  it('imports fuzzy, obsolete and other metadata, and names each one', () => {
    const parsed = parse(
      'po',
      [
        'msgid ""',
        'msgstr ""',
        '"Language: fr\\n"',
        '"Content-Type: text/plain; charset=ISO-8859-1\\n"',
        '"Plural-Forms: nplurals=2; plural=(n > 1);\\n"',
        '',
        '# translator note',
        '#: src/app.ts:10',
        '#, fuzzy, c-format',
        '#| msgid previous',
        'msgid "hello"',
        'msgstr "Bonjour"',
        '',
        '#~ msgid "old"',
        '#~ msgstr "vieux"',
        '',
        'msgid "items"',
        'msgid_plural "items"',
        'msgstr[0] "un"',
        'msgstr[1] "plus"',
        'msgstr[2] "extra"',
        '',
        '# leftover',
        '',
        'msgstr "no msgid"',
        '',
        'this is not po',
        '',
        'msgid "bad\\q"',
        'msgstr "x"',
        '',
      ].join('\n'),
      { language: 'en' },
    );
    expect(codes(parsed.warnings)).toEqual(
      expect.arrayContaining([
        'language_mismatch',
        'charset',
        'translator_comment',
        'reference',
        'fuzzy',
        'flag',
        'previous_string',
        'obsolete_entry',
        'plural_category_collapsed',
        'extra_plural_form',
        'dangling_comment',
        'incomplete_entry',
        'unparsed_line',
        'unknown_escape',
      ]),
    );
    expect(parsed.entries.find((entry) => entry.key === 'hello')?.value).toBe('Bonjour');
    expect(parsed.entries.find((entry) => entry.key === 'old')?.value).toBe('vieux');
    expect(parsed.entries.map((entry) => entry.key)).toEqual(
      expect.arrayContaining(['items_one', 'items_other']),
    );
    const text = parsed.warnings.map((warning) => warning.message).join('\n');
    expect(text).toContain('extra');
    expect(text).toContain('previous');
    expect(text).toContain('many');
  });

  it('decodes escapes and warns when plural metadata is missing or wrong', () => {
    const decoded = parse(
      'po',
      [
        'msgid ""',
        'msgstr ""',
        '"Language: en_US.UTF-8\\n"',
        '"Plural-Forms: nplurals=2; plural=(n != 1);\\n"',
        '',
        'msgid "esc"',
        'msgstr "A\\n\\t\\r\\\\\\"\\x41\\101\\7\\x4G\\q"',
        '',
        'msgid "tail"',
        'msgstr "end\\\\"',
        '',
        'msgid "plain"',
        'msgstr "ok" trailing',
        '',
        'msgid "open"',
        'msgstr "no-end',
        '',
      ].join('\n'),
    );
    expect(decoded.entries.find((entry) => entry.key === 'esc')?.value).toBe(
      'A\n\t\r\\"AA\u0007x4Gq',
    );
    expect(decoded.entries.find((entry) => entry.key === 'tail')?.value).toBe('end\\');
    expect(codes(decoded.warnings)).toEqual(
      expect.arrayContaining(['unknown_escape', 'trailing_junk', 'unparsed_line']),
    );

    const missing = parse('po', 'msgid "items"\nmsgid_plural "items"\nmsgstr[0] "one"\n');
    expect(codes(missing.warnings)).toEqual(
      expect.arrayContaining(['plural_language_assumed', 'plural_forms_missing']),
    );
    expect(missing.entries[0]?.key).toBe('items_one');

    const badFormula = parse(
      'po',
      [
        'msgid ""',
        'msgstr ""',
        '"Language: en\\n"',
        '"Plural-Forms: nplurals=2; plural=(n +);\\n"',
        '',
        'msgid "items"',
        'msgid_plural "items"',
        'msgstr[0] "one"',
        '',
      ].join('\n'),
    );
    expect(codes(badFormula.warnings)).toContain('plural_formula');

    const badList = parse(
      'po',
      [
        'msgid ""',
        'msgstr ""',
        '"X-LexiSync-Plural-Categories: one nope\\n"',
        '"Plural-Forms: nplurals=2; plural=(n != 1);\\n"',
        '',
        'msgid "items"',
        'msgid_plural "items"',
        'msgstr[0] "one"',
        'msgstr[1] "other"',
        '',
      ].join('\n'),
    );
    expect(codes(badList.warnings)).toContain('invalid_plural_category');
    expect(badList.entries.map((entry) => entry.key).sort()).toEqual(['items_one', 'items_other']);

    const folded = parse(
      'po',
      [
        'msgid ""',
        'msgstr ""',
        '"Language: en\\n"',
        '"Plural-Forms: nplurals=2;\\n"',
        '" plural=(n != 1);\\n"',
        '',
        'msgid ""',
        'msgstr ""',
        '"Language: en\\n"',
        '',
        'msgctxt "common"',
        'msgid ""',
        'msgstr "x"',
        '',
        'msgid "items"',
        'msgid_plural "items"',
        '',
      ].join('\n'),
    );
    expect(codes(folded.warnings)).toEqual(
      expect.arrayContaining(['duplicate_header', 'empty_key', 'incomplete_entry']),
    );
    expect(folded.entries.find((entry) => entry.key === 'items_one')).toBeUndefined();

    const indexed = parse('po', 'msgid "hello"\nmsgstr[1] "no"\nmsgstr[0] "yes"\n');
    expect(codes(indexed.warnings)).toContain('unexpected_plural_index');
    expect(indexed.entries).toEqual([{ namespace: 'default', key: 'hello', value: 'yes' }]);
  });

  it('warns on serialize when a plural comment or another language would be lost', () => {
    const out = serialize(
      'po',
      [
        { namespace: 'common', key: 'items_one', value: 'one', comment: 'a', source: 'src' },
        { namespace: 'common', key: 'items_other', value: 'other', comment: 'b' },
        { namespace: 'common', key: 'only_one', value: 'solo' },
        { namespace: '', key: 'bare', value: 'blank-ns' },
        { namespace: 'common', key: '', value: 'blank' },
        { namespace: 'common', key: 'nl', value: 'nee', language: 'nl' },
        { namespace: 'common', key: 'items_one', value: 'dup', language: 'en' },
      ],
      { language: 'en' },
    );
    expect(codes(out.warnings)).toEqual(
      expect.arrayContaining([
        'source_not_preserved',
        'comment_mismatch',
        'empty_key',
        'mixed_languages',
        'duplicate_key',
      ]),
    );
    const text = String(out.output);
    expect(text).toContain('msgid "items"');
    expect(text).toContain('msgid "only_one"');
    expect(text).toContain('X-LexiSync-Plural-Categories: one other');
    expect(text).not.toContain('nee');
  });

  it('writes every CLDR category and a single other form', () => {
    const all = serialize('po', [
      { namespace: 'default', key: 'n_zero', value: 'z' },
      { namespace: 'default', key: 'n_one', value: '1' },
      { namespace: 'default', key: 'n_two', value: '2' },
      { namespace: 'default', key: 'n_few', value: 'f' },
      { namespace: 'default', key: 'n_many', value: 'm' },
      { namespace: 'default', key: 'n_other', value: 'o' },
    ]);
    expect(String(all.output)).toContain(
      'X-LexiSync-Plural-Categories: zero one two few many other',
    );
    const back = parse('po', all.output, { language: 'en' });
    expect(back.warnings).toEqual([]);
    expect(sorted(back.entries).map((entry) => entry.key)).toEqual([
      'n_few',
      'n_many',
      'n_one',
      'n_other',
      'n_two',
      'n_zero',
    ]);

    const onlyOther = serialize('po', [{ namespace: 'default', key: 'n_other', value: 'o' }]);
    expect(String(onlyOther.output)).toContain('plural=0');
    expect(parse('po', onlyOther.output).entries).toEqual([
      { namespace: 'default', key: 'n_other', value: 'o' },
    ]);
  });
});

describe('plural helpers', () => {
  it('splits i18next suffix keys and leaves ordinary keys alone', () => {
    expect(splitPluralKey('cart.items_one')).toEqual({
      base: 'cart.items',
      ordinal: false,
      category: 'one',
    });
    expect(splitPluralKey('place_ordinal_few')).toEqual({
      base: 'place',
      ordinal: true,
      category: 'few',
    });
    expect(splitPluralKey('a_b_other')).toEqual({ base: 'a_b', ordinal: false, category: 'other' });
    expect(splitPluralKey('cart.items')).toBeNull();
    expect(splitPluralKey('_one')).toBeNull();
    expect(categoriesFor('en')).toEqual(['one', 'other']);
    expect(categoriesFor('!!')).toEqual(['one', 'other']);
    expect(categoriesFor('')).toEqual(['one', 'other']);
  });

  it('groups cardinal plurals and keeps a lone _one and ordinals as plain keys', () => {
    const items = orderEntries([
      { namespace: 'common', key: 'only_one', value: '1' },
      { namespace: 'common', key: 'items_other', value: 'o' },
      { namespace: 'common', key: 'items_one', value: '1' },
      { namespace: 'common', key: 'place_ordinal_one', value: '1st' },
      { namespace: 'common', key: 'place_ordinal_other', value: 'th' },
    ]);
    expect(items.map((item) => (item.type === 'entry' ? item.entry.key : item.base))).toEqual([
      'only_one',
      'items',
      'place_ordinal_one',
      'place_ordinal_other',
    ]);
  });

  it('evaluates gettext plural expressions', () => {
    expect(evalPluralFormula('(n != 1)', 0)).toBe(1);
    expect(evalPluralFormula('(n != 1)', 1)).toBe(0);
    expect(evalPluralFormula('(n > 1)', 2)).toBe(1);
    expect(
      evalPluralFormula('(n==1 ? 0 : n%10>=2 && n%10<=4 && (n%100<10 || n%100>=20) ? 1 : 2)', 2),
    ).toBe(1);
    expect(evalPluralFormula('(n==1 ? 0 : n==2 ? 1 : 2)', 2)).toBe(1);
    expect(evalPluralFormula('0', 5)).toBe(0);
    expect(evalPluralFormula('+n', 3)).toBe(3);
    expect(evalPluralFormula('-n', 3)).toBe(-3);
    expect(evalPluralFormula('!n', 0)).toBe(1);
    expect(evalPluralFormula('!n', 2)).toBe(0);
    expect(evalPluralFormula('(n==1 ? 0 : 1)', 0)).toBe(1);
    expect(evalPluralFormula('n*2', 4)).toBe(8);
    expect(evalPluralFormula('n/2', 5)).toBe(2);
    expect(evalPluralFormula('n%2', 5)).toBe(1);
    expect(evalPluralFormula('(n<=1)', 1)).toBe(1);
    expect(evalPluralFormula('(n>=2)', 1)).toBe(0);
    expect(evalPluralFormula('(n<1)', 0)).toBe(1);
    expect(evalPluralFormula('(n>1) && (n<5) || 0', 3)).toBe(1);
    expect(evalPluralFormula('n/0', 1)).toBeNull();
    expect(evalPluralFormula('n%0', 1)).toBeNull();
    expect(evalPluralFormula('n +', 1)).toBeNull();
    expect(evalPluralFormula('!', 1)).toBeNull();
    expect(evalPluralFormula('+', 1)).toBeNull();
    expect(evalPluralFormula('-', 1)).toBeNull();
    expect(evalPluralFormula('(n', 1)).toBeNull();
    expect(evalPluralFormula('n ? 1', 1)).toBeNull();
    expect(evalPluralFormula('n n', 1)).toBeNull();
    expect(evalPluralFormula('', 1)).toBeNull();
    expect(evalPluralFormula('n @ 1', 1)).toBeNull();
    expect(evalPluralFormula('n'.repeat(501), 1)).toBeNull();
    expect(evalPluralFormula(`${'('.repeat(41)}n${')'.repeat(41)}`, 1)).toBeNull();
    expect(evalPluralFormula('99', 1)).toBe(99);
  });
});
