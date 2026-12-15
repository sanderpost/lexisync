import { describe, expect, it } from 'vitest';
import { renderFormatDownload, syncEntriesFromFile } from './exchange';

const po = [
  'msgid ""',
  'msgstr ""',
  '"Language: en\\n"',
  '"Plural-Forms: nplurals=2; plural=(n != 1);\\n"',
  '',
  'msgid "items"',
  'msgid_plural "items"',
  'msgstr[0] "one"',
  'msgstr[1] "other"',
  '',
].join('\n');

describe('format download and sync', () => {
  it('turns a PO file into suffix keys and a locale map', () => {
    const parsed = syncEntriesFromFile({ format: 'po', raw: po, languageCode: 'en' });
    expect('error' in parsed).toBe(false);
    if ('error' in parsed) return;
    expect(parsed.entries.map((entry) => entry.identifier).sort()).toEqual([
      'items_one',
      'items_other',
    ]);
    expect(parsed.locale.items_one).toBe('one');
    expect(parsed.warnings).toEqual([]);
  });

  it('does not sync a row for another language, and names it', () => {
    const csv = 'namespace,key,language,value\ncommon,hello,nl,Hallo\ncommon,hi,en,Hi\n';
    const parsed = syncEntriesFromFile({ format: 'csv', raw: csv, languageCode: 'en' });
    if ('error' in parsed) throw new Error(parsed.error);
    expect(parsed.entries).toEqual([
      { namespace: 'common', identifier: 'hi', languageCode: 'en', value: 'Hi' },
    ]);
    expect(parsed.warnings.map((warning) => warning.message).join('\n')).toContain('Hallo');
  });

  it('rejects an unknown format and a broken file', () => {
    expect(syncEntriesFromFile({ format: 'nope', raw: 'x', languageCode: 'en' })).toEqual({
      error: 'Unknown format "nope".',
    });
    const broken = syncEntriesFromFile({ format: 'json-nested', raw: '{', languageCode: 'en' });
    expect('error' in broken).toBe(true);
  });

  it('renders one PO file per language and a CSV for every language', () => {
    const catalog = {
      en: { common: { hello: 'Hello', items_one: 'one', items_other: 'other' } },
      nl: { common: { hello: 'Hallo' } },
    };
    const poFiles = renderFormatDownload('po', catalog, { sourceLanguage: 'en' });
    if ('error' in poFiles) throw new Error(poFiles.error);
    expect(poFiles.files.map((file) => file.filename)).toEqual(['en.po', 'nl.po']);
    expect(poFiles.files[0].content).toContain('msgid "items"');
    expect(poFiles.locales.en['common.items_one']).toBe('one');

    const csv = renderFormatDownload('csv', catalog);
    if ('error' in csv) throw new Error(csv.error);
    expect(csv.files).toHaveLength(1);
    expect(csv.files[0].content).toContain('Hallo');
    expect(csv.files[0].encoding).toBe('utf-8');

    const xlsx = renderFormatDownload('xlsx', { en: { common: { hello: 'Hello' } } });
    if ('error' in xlsx) throw new Error(xlsx.error);
    expect(xlsx.files[0].encoding).toBe('base64');
    expect(Buffer.from(xlsx.files[0].content, 'base64').subarray(0, 2).toString()).toBe('PK');

    expect(renderFormatDownload('nope', catalog)).toEqual({ error: 'Unknown format "nope".' });
  });
});
