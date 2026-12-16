import { describe, expect, it } from 'vitest';
import { MAX_IMPORT_ROWS } from './detect';
import { FormatParseError } from './types';
import { decodeXmlChars } from './xml-safe';
import { parseTmx, serializeTmx } from './tmx';

const tmx = (body: string, header = 'srclang="en"') =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<tmx version="1.4"><header ${header} segtype="sentence" o-tmf="x" adminlang="en" datatype="plaintext"/><body>${body}</body></tmx>`;

const pair = (source: string, target: string, src = 'en', tgt = 'nl') =>
  `<tu><tuv xml:lang="${src}"><seg>${source}</seg></tuv><tuv xml:lang="${tgt}"><seg>${target}</seg></tuv></tu>`;

const sorted = (units: { sourceText: string; targetLanguage: string; targetText: string }[]) =>
  [...units].sort((a, b) =>
    `${a.sourceText}\0${a.targetLanguage}\0${a.targetText}`.localeCompare(
      `${b.sourceText}\0${b.targetLanguage}\0${b.targetText}`,
    ),
  );

describe('TMX 1.4', () => {
  it('reads and writes a translation unit', () => {
    const parsed = parseTmx(tmx(pair('Hello', 'Hallo') + pair('Bye', 'Doei')));
    expect(parsed.warnings).toEqual([]);
    expect(parsed.srclang).toBe('en');
    expect(parsed.units).toEqual([
      { sourceLanguage: 'en', targetLanguage: 'nl', sourceText: 'Hello', targetText: 'Hallo' },
      { sourceLanguage: 'en', targetLanguage: 'nl', sourceText: 'Bye', targetText: 'Doei' },
    ]);
    const out = serializeTmx(parsed.units, { sourceLanguage: 'en' });
    expect(out.warnings).toEqual([]);
    expect(out.output).toContain('version="1.4"');
    expect(out.output).toContain('srclang="en"');
    const again = parseTmx(out.output);
    expect(sorted(again.units)).toEqual(sorted(parsed.units));
  });

  it('keeps several targets on one unit and decodes predefined entities', () => {
    const parsed = parseTmx(
      tmx(
        `<tu><tuv xml:lang="en"><seg>A &amp; B &lt;tag&gt; &#65;</seg></tuv>` +
          `<tuv xml:lang="nl"><seg>A &amp; B</seg></tuv>` +
          `<tuv xml:lang="de"><seg>A und B</seg></tuv></tu>`,
      ),
    );
    expect(parsed.units).toEqual([
      {
        sourceLanguage: 'en',
        targetLanguage: 'nl',
        sourceText: 'A & B <tag> A',
        targetText: 'A & B',
      },
      {
        sourceLanguage: 'en',
        targetLanguage: 'de',
        sourceText: 'A & B <tag> A',
        targetText: 'A und B',
      },
    ]);
    const xml = serializeTmx(parsed.units).output;
    expect(xml).toContain('A &amp; B &lt;tag&gt; A');
    expect(sorted(parseTmx(xml).units)).toEqual(sorted(parsed.units));
  });

  it('keeps text inside inline tags and names the tags', () => {
    const parsed = parseTmx(
      tmx(
        `<tu><tuv xml:lang="en"><seg>Hello <bpt i="1">world</bpt>!</seg></tuv>` +
          `<tuv xml:lang="nl"><seg>Hallo</seg></tuv></tu>`,
      ),
    );
    expect(parsed.units[0].sourceText).toBe('Hello world!');
    expect(parsed.warnings.map((w) => w.code)).toContain('markup');
    expect(parsed.warnings.some((w) => w.message.includes('world'))).toBe(true);
  });

  it('names a property it cannot store', () => {
    const parsed = parseTmx(
      tmx(
        `<tu><prop type="x-origin">legacy tool</prop>${pair('Hello', 'Hallo').replace('<tu>', '').replace('</tu>', '')}</tu>`,
      ),
    );
    expect(parsed.units).toHaveLength(1);
    expect(
      parsed.warnings.some((w) => w.code === 'extra_element' && w.message.includes('legacy tool')),
    ).toBe(true);
  });

  it('uses the first language when srclang is *all*', () => {
    const parsed = parseTmx(tmx(pair('Hello', 'Hallo'), 'srclang="*all*"'));
    expect(parsed.units[0]).toMatchObject({ sourceLanguage: 'en', targetLanguage: 'nl' });
    expect(parsed.warnings.map((w) => w.code)).toContain('srclang_all');
  });

  it('refuses a document type and does not expand entities', () => {
    const bomb =
      '<!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;&lol;&lol;">]>' +
      '<tmx version="1.4"><body><tu><tuv xml:lang="en"><seg>&lol2;</seg></tuv>' +
      '<tuv xml:lang="nl"><seg>x</seg></tuv></tu></body></tmx>';
    expect(() => parseTmx(bomb)).toThrow(FormatParseError);
    expect(() => parseTmx(bomb)).toThrow(/document type|entity declaration/i);

    const named = parseTmx(tmx(pair('&amp;secret;', 'ok')));
    expect(named.units[0].sourceText).toBe('&secret;');
    expect(named.units[0].sourceText).not.toContain('SECRET');
  });

  it('refuses a file with more pairs than the catalog row cap', () => {
    expect(MAX_IMPORT_ROWS).toBe(20_000);
    const body = pair('a', 'b') + pair('c', 'd');
    expect(() => parseTmx(tmx(body), { maxEntries: 1 })).toThrow(/more than 1/);
    expect(parseTmx(tmx(body), { maxEntries: 5 }).units).toHaveLength(2);
    expect(() => parseTmx(tmx(pair('a', 'b')), { maxEntries: 100_000 })).not.toThrow();
  });

  it('leaves a language code that cannot be an xml:lang attribute out of the file', () => {
    const out = serializeTmx([
      { sourceLanguage: 'en', targetLanguage: 'nl"><x', sourceText: 'Hi', targetText: 'Hoi' },
    ]);
    expect(out.output).not.toContain('"><x');
    expect(out.warnings.map((w) => w.code)).toContain('bad_language');
    expect(parseTmx(out.output).units).toEqual([]);
  });

  it('decodes a numeric character reference and leaves an unknown name', () => {
    expect(decodeXmlChars('&#65;&#x42;&amp;&xxe;')).toBe('AB&&xxe;');
  });
});
