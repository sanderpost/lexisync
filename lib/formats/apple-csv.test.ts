import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createWorkbook, writeWorkbook } from 'xlvane';
import { parse, serialize, listFormats, FormatParseError } from './index';
import type { FormatEntry, FormatId } from './types';

const fixture = (name: string) => readFileSync(path.join(__dirname, 'fixtures', name));
const text = (name: string) => fixture(name).toString('utf8');

function sorted(entries: readonly FormatEntry[]) {
  return entries
    .map((entry) => ({
      namespace: entry.namespace,
      key: entry.key,
      value: entry.value,
      ...(entry.language ? { language: entry.language } : {}),
      ...(entry.comment ? { comment: entry.comment } : {}),
      ...(entry.source ? { source: entry.source } : {}),
    }))
    .sort((a, b) =>
      `${a.namespace}\0${a.key}\0${a.language ?? ''}`.localeCompare(
        `${b.namespace}\0${b.key}\0${b.language ?? ''}`,
      ),
    );
}

function roundTrip(id: FormatId, name: string, binary = false) {
  const input = binary ? fixture(name) : text(name);
  const first = parse(id, input);
  expect(first.warnings, JSON.stringify(first.warnings, null, 2)).toEqual([]);
  const out = serialize(id, first.entries);
  expect(out.warnings, JSON.stringify(out.warnings, null, 2)).toEqual([]);
  const second = parse(id, out.output);
  expect(second.warnings, JSON.stringify(second.warnings, null, 2)).toEqual([]);
  expect(sorted(second.entries)).toEqual(sorted(first.entries));
  return first.entries;
}

const codes = (warnings: { code: string }[]) => warnings.map((warning) => warning.code);

describe('apple, csv and xlsx', () => {
  it('lists every format', () => {
    expect(listFormats()).toEqual([
      'json-nested',
      'json-flat',
      'yaml',
      'po',
      'xliff-1.2',
      'xliff-2.0',
      'android-xml',
      'arb',
      'strings',
      'stringsdict',
      'xcstrings',
      'csv',
      'xlsx',
    ]);
  });

  it('round-trips Apple .strings', () => {
    const entries = roundTrip('strings', 'Localizable.strings');
    expect(entries.find((entry) => entry.key === 'hello')?.comment).toBe('Greeting');
    expect(entries.find((entry) => entry.key === 'lines')?.value).toBe('Hello\nworld');
  });

  it('round-trips Apple .stringsdict plurals', () => {
    const entries = roundTrip('stringsdict', 'Localizable.stringsdict');
    expect(sorted(entries).map((entry) => entry.key)).toEqual([
      'hello',
      'items_one',
      'items_other',
    ]);
  });

  it('round-trips Apple .xcstrings, including plural variations', () => {
    const entries = roundTrip('xcstrings', 'Localizable.xcstrings');
    expect(sorted(entries)).toEqual([
      { namespace: 'default', key: 'hello', value: 'Hello', language: 'en', comment: 'Greeting' },
      { namespace: 'default', key: 'hello', value: 'Hallo', language: 'nl', comment: 'Greeting' },
      { namespace: 'default', key: 'items_one', value: '%d item', language: 'en' },
      { namespace: 'default', key: 'items_other', value: '%d items', language: 'en' },
    ]);
  });

  it('round-trips CSV', () => {
    const entries = roundTrip('csv', 'catalog.csv');
    expect(entries.find((entry) => entry.key === 'hello')).toMatchObject({
      value: 'Hello, world',
      comment: 'Greeting',
      source: 'Hi',
      language: 'en',
    });
    expect(entries.find((entry) => entry.key === 'items_other')?.language).toBe('nl');
  });

  it('round-trips XLSX', () => {
    const entries = roundTrip('xlsx', 'catalog.xlsx', true);
    expect(entries.find((entry) => entry.key === 'hello')?.comment).toBe('Greeting');
    expect(entries.find((entry) => entry.key === 'items_other')?.language).toBe('nl');
  });
});

describe('apple, csv and xlsx warnings', () => {
  it('names Apple constructs it cannot keep', () => {
    const strings = parse('strings', '// note\n"hello" = "Hi"\n"bad = "x";\n');
    expect(codes(strings.warnings)).toEqual(
      expect.arrayContaining(['line_comment', 'unparsed_line']),
    );
    expect(strings.warnings.map((warning) => warning.message).join('\n')).toContain('note');
    expect(strings.entries[0]?.value).toBe('Hi');

    const dict = parse(
      'stringsdict',
      '<plist><dict><key>n</key><integer>3</integer><key>extra</key><dict><key>note</key><string>keep</string></dict></dict></plist>',
    );
    expect(codes(dict.warnings)).toContain('unsupported_plist');
    expect(dict.warnings.map((warning) => warning.message).join('\n')).toContain('keep');

    const catalog = parse(
      'xcstrings',
      JSON.stringify({
        sourceLanguage: 'en',
        strings: {
          hello: {
            extractionState: 'stale',
            localizations: {
              en: {
                stringUnit: { state: 'stale', value: 'Hello' },
                substitutions: {
                  name: { localizations: { en: { stringUnit: { value: 'Ada' } } } },
                },
                variations: { device: { iphone: { stringUnit: { value: 'Hi' } } } },
              },
            },
          },
        },
      }),
    );
    expect(codes(catalog.warnings)).toEqual(
      expect.arrayContaining(['state_not_preserved', 'substitutions', 'unsupported_variation']),
    );
    const text = catalog.warnings.map((warning) => warning.message).join('\n');
    expect(text).toContain('Ada');
    expect(text).toContain('Hi');
    expect(catalog.entries[0]?.value).toBe('Hello');
  });

  it('names CSV and XLSX cells it cannot keep', () => {
    const csv = parse('csv', 'key,value,note\nhello,Hi,keep me\n,orphan,\n');
    expect(codes(csv.warnings)).toEqual(expect.arrayContaining(['extra_column', 'empty_key']));
    expect(csv.warnings.map((warning) => warning.message).join('\n')).toContain('keep me');
    expect(csv.entries).toEqual([{ namespace: 'default', key: 'hello', value: 'Hi' }]);
    expect(() => parse('csv', 'name,title\n')).toThrow(/key and value/);
    expect(() => parse('csv', '"open')).toThrow(/unterminated/);

    const book = createWorkbook();
    const sheet = book.addSheet('translations');
    sheet
      .set('A1', 'namespace')
      .set('B1', 'key')
      .set('C1', 'value')
      .set('A2', 'common')
      .set('B2', 'hello')
      .set('C2', 'Hello');
    book.addSheet('notes').set('A1', 'extra').set('B1', 'keep this');
    const parsed = parse('xlsx', writeWorkbook(book));
    expect(codes(parsed.warnings)).toContain('extra_sheet');
    expect(parsed.warnings.map((warning) => warning.message).join('\n')).toContain('keep this');
    expect(parsed.entries[0]?.key).toBe('hello');
    expect(() => parse('xlsx', 'not-a-workbook')).toThrow(/bytes/);
  });
});
