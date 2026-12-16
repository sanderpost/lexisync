/**
 * TMX 1.4 (translation memory). A translation unit becomes one pair per target
 * language. `header srclang` is the source; `*all*` or a missing source uses
 * the first language in that unit. Inline tags are kept as plain text and named
 * in a warning. Properties the memory cannot store are named the same way.
 */
import { FormatParseError, type FormatWarning } from './types';
import { escapeXml } from './xml';
import { snippet } from './util';
import {
  cappedWarn,
  orderedAttr,
  orderedText,
  parseXmlOrdered,
  rootNamed,
  tagChildren,
  tagName,
  type OrderedNode,
} from './xml-safe';
import { MAX_IMPORT_ROWS } from './detect';

export type TmxUnit = {
  /** `xml:lang` as written in the file. */
  sourceLanguage: string;
  targetLanguage: string;
  sourceText: string;
  targetText: string;
};

export type TmxParseResult = {
  units: TmxUnit[];
  warnings: FormatWarning[];
  /** `header srclang`, or empty when the header does not name one. */
  srclang: string;
};

const LANG = /^[A-Za-z]{2,3}([_-][A-Za-z0-9]{1,8})*$/;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/;

function fold(code: string): string {
  return code.trim().replace(/_/g, '-').toLowerCase();
}

function langOf(node: OrderedNode): string {
  return (orderedAttr(node, 'lang') || orderedAttr(node, 'xml:lang')).trim();
}

export function parseTmx(input: string, options?: { maxEntries?: number }): TmxParseResult {
  const max = Math.min(options?.maxEntries ?? MAX_IMPORT_ROWS, MAX_IMPORT_ROWS);
  const doc = parseXmlOrdered(input, 'tmx');
  const tmx = rootNamed(doc, 'tmx');
  if (!tmx) throw new FormatParseError('tmx', 'The document has no tmx root.');
  const warnings: FormatWarning[] = [];
  const version = orderedAttr(tmx, 'version');
  if (version !== '1.4') {
    cappedWarn(
      warnings,
      'tmx_version',
      version
        ? `TMX version ${version} was read as TMX 1.4.`
        : 'The tmx element has no version. It was read as TMX 1.4.',
    );
  }

  const top = tagChildren(tmx);
  const headers = top.filter((node) => tagName(node) === 'header');
  const srclang = headers.length ? orderedAttr(headers[0], 'srclang').trim() : '';
  if (headers.length > 1) {
    cappedWarn(warnings, 'extra_header', 'Only the first header is used.');
  }
  let announcedSource = false;
  const units: TmxUnit[] = [];
  const bodies = top.filter((node) => tagName(node) === 'body');
  bodies.forEach((body, bodyIndex) => {
    tagChildren(body).forEach((node, tuIndex) => {
      if (tagName(node) !== 'tu') {
        if (tagName(node) === '#text') return;
        cappedWarn(
          warnings,
          'extra_element',
          `Element ${tagName(node)} is not a translation unit: ${snippet(orderedText(node, warnings, tagName(node)))}`,
          `body[${bodyIndex}]`,
        );
        return;
      }
      const path = `tu[${tuIndex}]`;
      const tuvs: { lang: string; text: string }[] = [];
      const seenLang = new Set<string>();
      for (const child of tagChildren(node)) {
        const name = tagName(child);
        if (name === '#text') continue;
        if (name !== 'tuv') {
          const extra = orderedText(child, warnings, `${path}/${name}`);
          cappedWarn(
            warnings,
            'extra_element',
            `${name} in ${path} is not stored: ${snippet(extra)}`,
            path,
          );
          continue;
        }
        const lang = langOf(child);
        const segs = tagChildren(child).filter((part) => tagName(part) === 'seg');
        if (!lang) {
          cappedWarn(warnings, 'missing_language', `A segment in ${path} has no xml:lang.`, path);
          continue;
        }
        if (!segs.length) {
          cappedWarn(warnings, 'missing_segment', `A segment in ${path} has no seg.`, path);
          continue;
        }
        if (segs.length > 1) {
          cappedWarn(
            warnings,
            'extra_segment',
            `${path} has more than one seg for ${lang}. Their text is joined.`,
            path,
          );
        }
        const text = segs.map((seg) => orderedText(seg, warnings, `${path}/${lang}`)).join('');
        const key = fold(lang);
        if (seenLang.has(key)) {
          cappedWarn(
            warnings,
            'duplicate_language',
            `A second ${lang} segment in ${path} was left out: ${snippet(text)}`,
            path,
          );
          continue;
        }
        seenLang.add(key);
        tuvs.push({ lang, text });
      }
      if (tuvs.length < 2) {
        cappedWarn(
          warnings,
          'missing_target',
          `${path} needs a source language and a target language.`,
          path,
        );
        return;
      }
      const wanted = fold(srclang);
      let source =
        srclang && wanted !== '*all*' ? tuvs.find((tuv) => fold(tuv.lang) === wanted) : undefined;
      let targets = tuvs;
      if (!source) {
        source = tuvs[0];
        targets = tuvs.slice(1);
        if (!srclang || wanted === '*all*') {
          if (!announcedSource) {
            announcedSource = true;
            cappedWarn(
              warnings,
              'srclang_all',
              'The header has no single source language. The first language in each unit is the source.',
            );
          }
        } else {
          cappedWarn(
            warnings,
            'missing_source',
            `${path} has no ${srclang} segment. The first language (${source.lang}) is the source: ${snippet(source.text)}`,
            path,
          );
        }
      } else {
        targets = tuvs.filter((tuv) => tuv !== source);
      }
      if (!source.text) {
        cappedWarn(warnings, 'empty_segment', `${path} has an empty source segment.`, path);
        return;
      }
      for (const target of targets) {
        if (!target.text) {
          cappedWarn(
            warnings,
            'empty_segment',
            `${path} has an empty ${target.lang} segment: ${snippet(source.text)}`,
            path,
          );
          continue;
        }
        if (units.length >= max) {
          throw new FormatParseError('tmx', `The file has more than ${max} translation pairs.`);
        }
        units.push({
          sourceLanguage: source.lang,
          targetLanguage: target.lang,
          sourceText: source.text,
          targetText: target.text,
        });
      }
    });
  });
  return { units, warnings, srclang };
}

export function serializeTmx(
  units: readonly TmxUnit[],
  options?: { sourceLanguage?: string },
): { output: string; warnings: FormatWarning[] } {
  const warnings: FormatWarning[] = [];
  const sourceLanguage = options?.sourceLanguage || units[0]?.sourceLanguage || 'en';
  const srclang = LANG.test(sourceLanguage) ? sourceLanguage : 'en';
  if (srclang !== sourceLanguage) {
    cappedWarn(
      warnings,
      'bad_language',
      `Source language ${snippet(sourceLanguage)} cannot be written as xml:lang. The header uses en.`,
    );
  }
  type Group = { sourceLanguage: string; sourceText: string; targets: Map<string, string> };
  const groups: Group[] = [];
  const bySource = new Map<string, Group>();
  for (const unit of units) {
    if (!LANG.test(unit.sourceLanguage) || !LANG.test(unit.targetLanguage)) {
      cappedWarn(
        warnings,
        'bad_language',
        `A pair for ${snippet(unit.sourceLanguage)} → ${snippet(unit.targetLanguage)} was left out: ${snippet(unit.sourceText)}`,
      );
      continue;
    }
    const key = `${unit.sourceLanguage}\0${unit.sourceText}`;
    let group = bySource.get(key);
    if (!group) {
      group = {
        sourceLanguage: unit.sourceLanguage,
        sourceText: unit.sourceText,
        targets: new Map(),
      };
      bySource.set(key, group);
      groups.push(group);
    }
    if (group.targets.has(unit.targetLanguage)) {
      cappedWarn(
        warnings,
        'duplicate_language',
        `A second ${unit.targetLanguage} pair was left out: ${snippet(unit.targetText)}. Kept: ${snippet(group.targets.get(unit.targetLanguage) ?? '')}`,
      );
      continue;
    }
    group.targets.set(unit.targetLanguage, unit.targetText);
  }
  groups.sort((a, b) =>
    `${a.sourceLanguage}\0${a.sourceText}`.localeCompare(`${b.sourceLanguage}\0${b.sourceText}`),
  );
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<tmx version="1.4">',
    `<header creationtool="LexiSync" creationtoolversion="2.0" segtype="sentence" o-tmf="LexiSync" adminlang="${escapeXml(srclang)}" srclang="${escapeXml(srclang)}" datatype="plaintext"/>`,
    '<body>',
  ];
  for (const group of groups) {
    lines.push('<tu>');
    lines.push(
      `<tuv xml:lang="${escapeXml(group.sourceLanguage)}"><seg>${xmlText(group.sourceText, warnings)}</seg></tuv>`,
    );
    const targets = [...group.targets.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    for (const [lang, text] of targets) {
      lines.push(`<tuv xml:lang="${escapeXml(lang)}"><seg>${xmlText(text, warnings)}</seg></tuv>`);
    }
    lines.push('</tu>');
  }
  lines.push('</body>', '</tmx>', '');
  return { output: lines.join('\n'), warnings };
}

function xmlText(value: string, warnings: FormatWarning[]): string {
  if (CONTROL.test(value)) {
    cappedWarn(
      warnings,
      'control_char',
      `A control character was left out of a segment: ${snippet(value)}`,
    );
    value = value.replace(new RegExp(CONTROL.source, 'g'), '');
  }
  return escapeXml(value);
}
