import { crc32, deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { serialize } from './index';
import { detectUpload, inferPath, languageTag, readUploadBody, uploadPath } from './detect';

function zipBytes(
  files: {
    name: string;
    data: string | Uint8Array;
    method?: number;
    flags?: number;
  }[],
): Uint8Array {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8');
    const data = typeof file.data === 'string' ? Buffer.from(file.data) : Buffer.from(file.data);
    const method = file.method ?? 8;
    const payload = method === 8 ? deflateRawSync(data) : data;
    const flags = (file.flags ?? 0) | 0x800;
    const crc = crc32(data) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const localFull = Buffer.concat([local, name, payload]);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(payload.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(localFull);
    centrals.push(Buffer.concat([central, name]));
    offset += localFull.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, eocd]));
}

const text = (value: string) => new TextEncoder().encode(value);

describe('language and path detection', () => {
  it('accepts ISO 639-1 tags and Android or lproj folders', () => {
    expect(languageTag('nl')).toBe('nl');
    expect(languageTag('en_US')).toBe('en-US');
    expect(languageTag('pt-BR')).toBe('pt-BR');
    expect(languageTag('values-nl')).toBe('nl');
    expect(languageTag('values-b+zh+Hans')).toBe('zh-Hans');
    expect(languageTag('en.lproj')).toBe('en');
    expect(languageTag('src')).toBeNull();
    expect(languageTag('values')).toBeNull();
    expect(languageTag('night')).toBeNull();
    expect(inferPath('locales/nl/common.json')).toEqual({ language: 'nl', namespace: 'common' });
    expect(inferPath('locales/common/en.json')).toEqual({ language: 'en', namespace: 'common' });
    expect(inferPath('values-nl/strings.xml')).toEqual({ language: 'nl', namespace: null });
    expect(inferPath('app_nl.arb')).toEqual({ language: 'nl', namespace: 'app' });
    expect(uploadPath('../secret.json')).toBeNull();
    expect(uploadPath('/etc/passwd')).toBeNull();
    expect(uploadPath('locales/nl/common.json')).toBe('locales/nl/common.json');
  });
});

describe('detectUpload', () => {
  it('detects nested JSON language and namespace from the path', () => {
    const found = detectUpload('locales/nl/common.json', text('{"hello":"Hallo","bye":"Doei"}'));
    expect(found.ok).toBe(true);
    if (!found.ok) return;
    expect(found.upload).toMatchObject({
      format: 'json-nested',
      language: 'nl',
      namespace: 'common',
    });
    expect(found.upload.files[0].entries).toEqual([
      { namespace: 'common', key: 'hello', value: 'Hallo', language: 'nl' },
      { namespace: 'common', key: 'bye', value: 'Doei', language: 'nl' },
    ]);
  });

  it('treats colon keys as flat JSON and root objects as namespaces', () => {
    const flat = detectUpload('en.json', text('{"common:hello":"Hello"}'));
    expect(flat.ok && flat.upload.format).toBe('json-flat');
    expect(flat.ok && flat.upload.files[0].entries[0]).toMatchObject({
      namespace: 'common',
      key: 'hello',
      language: 'en',
    });
    const nested = detectUpload(
      'locales/nl.json',
      text('{"common":{"hello":"Hallo"},"auth":{"login":"Inloggen"}}'),
    );
    expect(nested.ok && nested.upload.language).toBe('nl');
    expect(nested.ok && nested.upload.namespace).toBeNull();
    expect(nested.ok && nested.upload.files[0].entries.map((e) => e.namespace).sort()).toEqual([
      'auth',
      'common',
    ]);
  });

  it('reads YAML, PO, XLIFF, Android, ARB, strings and CSV', () => {
    const yaml = detectUpload('locales/de/common.yml', text('hello: Hallo\n'));
    expect(yaml.ok && yaml.upload).toMatchObject({
      format: 'yaml',
      language: 'de',
      namespace: 'common',
    });

    const po = detectUpload(
      'messages.po',
      text('msgid ""\nmsgstr ""\n"Language: nl\\n"\n\nmsgid "hello"\nmsgstr "Hallo"\n'),
    );
    expect(po.ok && po.upload.language).toBe('nl');
    expect(po.ok && po.upload.files[0].entries[0]).toMatchObject({ key: 'hello', value: 'Hallo' });

    const xliff = detectUpload(
      'en/common.xliff',
      text(
        '<?xml version="1.0" encoding="UTF-8"?>\n<xliff version="1.2"><file original="common" source-language="en" target-language="nl"><body><trans-unit id="hello"><source>Hello</source><target>Hallo</target></trans-unit></body></file></xliff>',
      ),
    );
    expect(xliff.ok && xliff.upload.language).toBe('nl');
    expect(xliff.ok && xliff.upload.namespace).toBe('common');
    expect(
      xliff.ok && xliff.upload.files[0].warnings.some((w) => w.code === 'language_mismatch'),
    ).toBe(true);

    const android = detectUpload(
      'values-b+zh+Hans/strings.xml',
      text('<resources><string name="hello">你好</string></resources>'),
    );
    expect(android.ok && android.upload).toMatchObject({
      format: 'android-xml',
      language: 'zh-Hans',
      namespace: 'default',
    });

    const arb = detectUpload('app_nl.arb', text('{"@@locale":"nl","hello":"Hallo"}'));
    expect(arb.ok && arb.upload).toMatchObject({ format: 'arb', language: 'nl', namespace: 'app' });

    const strings = detectUpload('en.lproj/Localizable.strings', text('"hello" = "Hello";\n'));
    expect(strings.ok && strings.upload).toMatchObject({
      format: 'strings',
      language: 'en',
      namespace: 'default',
    });

    const csv = detectUpload(
      'catalog.csv',
      text('namespace,key,language,value\ncommon,hello,nl,Hallo\ncommon,hello,en,Hello\n'),
    );
    expect(csv.ok && csv.upload.format).toBe('csv');
    expect(csv.ok && csv.upload.language).toBeNull();
    expect(csv.ok && csv.upload.namespace).toBe('common');
    expect(csv.ok && csv.upload.files[0].entries.map((e) => e.language).sort()).toEqual([
      'en',
      'nl',
    ]);
  });

  it('refuses a document type in XLIFF and stringsdict', () => {
    const xliff = detectUpload(
      'evil.xliff',
      text('<!DOCTYPE foo [<!ENTITY x "y">]><xliff version="1.2"></xliff>'),
    );
    expect(xliff.ok).toBe(false);
    if (xliff.ok) return;
    expect(xliff.status).toBe(400);
    expect(xliff.error).toMatch(/document type/);
    const plist = detectUpload('Localizable.stringsdict', text('<!DOCTYPE foo><plist></plist>'));
    expect(plist.ok).toBe(false);
    if (plist.ok) return;
    expect(plist.error).toMatch(/document type/);
  });

  it('unpacks a zip and skips junk, and refuses slip, bombs, encryption and nesting', () => {
    const packed = detectUpload(
      'locales.zip',
      zipBytes([
        { name: 'nl/common.json', data: '{"hello":"Hallo"}' },
        { name: 'en/common.json', data: '{"hello":"Hello"}' },
        { name: '.DS_Store', data: 'junk' },
        { name: '__MACOSX/._nl.json', data: 'junk' },
      ]),
    );
    expect(packed.ok).toBe(true);
    if (!packed.ok) return;
    expect(packed.upload.format).toBe('json-nested');
    expect(packed.upload.language).toBeNull();
    expect(packed.upload.namespace).toBe('common');
    expect(packed.upload.files.map((file) => file.filename)).toEqual([
      'nl/common.json',
      'en/common.json',
    ]);

    const slip = detectUpload('bad.zip', zipBytes([{ name: '../secret.json', data: '{}' }]));
    expect(slip.ok).toBe(false);
    if (!slip.ok) expect(slip.error).toMatch(/leaves the archive/);

    const absolute = detectUpload('bad.zip', zipBytes([{ name: '/etc/passwd.json', data: '{}' }]));
    expect(absolute.ok).toBe(false);

    const bomb = detectUpload(
      'big.zip',
      zipBytes([{ name: 'a.json', data: '{"hello":"Hallo"}', method: 0 }]),
      { maxUncompressed: 4 },
    );
    expect(bomb.ok).toBe(false);
    if (!bomb.ok) expect(bomb.status).toBe(413);

    const encrypted = detectUpload(
      'secret.zip',
      zipBytes([{ name: 'a.json', data: '{}', flags: 1 }]),
    );
    expect(encrypted.ok).toBe(false);
    if (!encrypted.ok) expect(encrypted.error).toMatch(/Encrypted/);

    const nested = detectUpload(
      'wrap.zip',
      zipBytes([
        {
          name: 'inner.zip',
          data: zipBytes([{ name: 'a.json', data: '{"a":"b"}' }]),
        },
      ]),
    );
    expect(nested.ok).toBe(false);
    if (!nested.ok) expect(nested.error).toMatch(/Nested zip/);

    const many = detectUpload(
      'many.zip',
      zipBytes([
        { name: 'a.json', data: '{"a":"1"}' },
        { name: 'b.json', data: '{"b":"2"}' },
      ]),
      { maxZipFiles: 1 },
    );
    expect(many.ok).toBe(false);
    if (!many.ok) expect(many.error).toMatch(/too many files/);
  });

  it('reads an xlsx workbook and refuses a workbook that escapes the archive', () => {
    const rendered = serialize('xlsx', [
      { namespace: 'common', key: 'hello', value: 'Hallo', language: 'nl' },
    ]);
    expect(rendered.output).toBeInstanceOf(Uint8Array);
    const found = detectUpload('catalog.xlsx', rendered.output as Uint8Array);
    expect(found.ok).toBe(true);
    if (!found.ok) return;
    expect(found.upload.format).toBe('xlsx');
    expect(found.upload.files[0].entries).toEqual([
      expect.objectContaining({
        namespace: 'common',
        key: 'hello',
        value: 'Hallo',
        language: 'nl',
      }),
    ]);

    const slip = detectUpload(
      'evil.xlsx',
      zipBytes([{ name: '../xl/workbook.xml', data: '<x/>' }]),
    );
    expect(slip.ok).toBe(false);
    if (!slip.ok) expect(slip.error).toMatch(/leaves the archive/);
  });

  it('refuses an empty file, an unknown format, a file over the size cap and too many rows', () => {
    expect(detectUpload('a.json', new Uint8Array()).ok).toBe(false);
    const unknown = detectUpload('notes.txt', text('hello there'));
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.status).toBe(415);
    const big = detectUpload('a.json', text('{"a":"b"}'), { maxBytes: 4 });
    expect(big.ok).toBe(false);
    if (!big.ok) expect(big.status).toBe(413);
    const rows = detectUpload('a.json', text('{"a":"1","b":"2"}'), { maxRows: 1 });
    expect(rows.ok).toBe(false);
    if (!rows.ok) expect(rows.error).toBe('Too many rows (max 1).');
    const broken = detectUpload('a.json', text('{'));
    expect(broken.ok).toBe(false);
    if (!broken.ok) expect(broken.status).toBe(400);
  });

  it('stops reading a body once it passes the cap', async () => {
    const small = new Request('http://x', { method: 'POST', body: '{"a":1}' });
    expect((await readUploadBody(small, 20))?.length).toBe(7);
    const chunks = [new Uint8Array(6), new Uint8Array(6)];
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk);
        controller.close();
      },
    });
    const large = new Request('http://x', {
      method: 'POST',
      body: stream,
      duplex: 'half',
    } as RequestInit & { duplex: 'half' });
    expect(await readUploadBody(large, 8)).toBeNull();
  });
});
