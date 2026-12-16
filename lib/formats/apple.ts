import { XMLParser } from 'fast-xml-parser';
import {
  DEFAULT_NAMESPACE,
  FormatParseError,
  type FormatAdapter,
  type FormatEntry,
  type FormatOptions,
  type FormatWarning,
} from './types';
import {
  isPluralCategory,
  orderEntries,
  PLURAL_CATEGORIES,
  splitPluralKey,
  type PluralCategory,
} from './plurals';
import {
  asText,
  dedupeEntries,
  entryPath,
  forSingleLanguage,
  noteDroppedComment,
  noteDroppedSource,
  snippet,
  warn,
} from './util';
import { assertNoXmlDtd } from './xml';

function readQuoted(
  text: string,
  start: number,
  warnings: FormatWarning[],
  path: string,
): { value: string; end: number } | null {
  if (text[start] !== '"') return null;
  let out = '';
  let i = start + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"') return { value: out, end: i + 1 };
    if (ch !== '\\') {
      out += ch;
      i += 1;
      continue;
    }
    const next = text[i + 1];
    if (next === undefined) {
      warn(warnings, 'unknown_escape', `Trailing backslash in ${path}.`, path);
      break;
    }
    i += 2;
    if (next === 'n') out += '\n';
    else if (next === 'r') out += '\r';
    else if (next === 't') out += '\t';
    else if (next === '\\' || next === '"') out += next;
    else if (next === 'u' || next === 'U') {
      const hex = text.slice(i, i + 4);
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
        warn(warnings, 'unknown_escape', `Unknown escape \\${next} in ${path}.`, path);
        out += next;
      } else {
        out += String.fromCharCode(Number.parseInt(hex, 16));
        i += 4;
      }
    } else {
      warn(
        warnings,
        'unknown_escape',
        `Unknown escape \\${next} in ${path}; kept "${next}".`,
        path,
      );
      out += next;
    }
  }
  warn(warnings, 'unparsed_line', `Unterminated string in ${path}.`, path);
  return null;
}

function escapeStrings(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t');
}

function namespaceKey(key: string, fallback: string): { namespace: string; key: string } {
  const colon = key.indexOf(':');
  if (colon <= 0 || colon === key.length - 1) return { namespace: fallback, key };
  return { namespace: key.slice(0, colon), key: key.slice(colon + 1) };
}

export const stringsFormat: FormatAdapter = {
  id: 'strings',
  extensions: ['strings'],
  mediaType: 'text/plain',
  parse(input, options) {
    const text = asText(input);
    const warnings: FormatWarning[] = [];
    const entries: FormatEntry[] = [];
    const fallback = options?.namespace || DEFAULT_NAMESPACE;
    let i = 0;
    let comment: string | undefined;
    const skipWs = () => {
      while (i < text.length && /\s/.test(text[i])) i += 1;
    };
    while (i < text.length) {
      skipWs();
      if (i >= text.length) break;
      if (text.startsWith('/*', i)) {
        const end = text.indexOf('*/', i + 2);
        if (end < 0) {
          warn(
            warnings,
            'unparsed_line',
            `Unterminated comment: ${snippet(text.slice(i))}`,
            `offset ${i}`,
          );
          break;
        }
        const body = text.slice(i + 2, end).trim();
        if (body) comment = comment ? `${comment}\n${body}` : body;
        i = end + 2;
        continue;
      }
      if (text.startsWith('//', i)) {
        const end = text.indexOf('\n', i);
        const line = text.slice(i + 2, end < 0 ? text.length : end).trim();
        warn(warnings, 'line_comment', `Line comment is not stored: ${line}`, `offset ${i}`);
        i = end < 0 ? text.length : end + 1;
        continue;
      }
      if (text[i] !== '"') {
        warn(
          warnings,
          'unparsed_line',
          `Could not read: ${snippet(text.slice(i, i + 80))}`,
          `offset ${i}`,
        );
        break;
      }
      const key = readQuoted(text, i, warnings, 'key');
      if (!key) break;
      i = key.end;
      skipWs();
      if (text[i] !== '=') {
        warn(warnings, 'unparsed_line', `Expected = after ${key.value}.`, key.value);
        break;
      }
      i += 1;
      skipWs();
      const value = readQuoted(text, i, warnings, key.value);
      if (!value) break;
      i = value.end;
      skipWs();
      if (text[i] === ';') i += 1;
      else warn(warnings, 'missing_semicolon', `Missing semicolon after ${key.value}.`, key.value);
      const named = namespaceKey(key.value, fallback);
      entries.push({
        namespace: named.namespace,
        key: named.key,
        value: value.value,
        ...(comment ? { comment } : {}),
      });
      comment = undefined;
    }
    return { entries, warnings };
  },
  serialize(entries, options) {
    const warnings: FormatWarning[] = [];
    const kept = dedupeEntries(forSingleLanguage(entries, options?.language, warnings), warnings);
    const lines: string[] = [];
    for (const entry of kept) {
      const path = entryPath(entry);
      noteDroppedSource(entry, warnings, path);
      if (!entry.key) {
        warn(warnings, 'empty_key', `An entry has an empty key: ${snippet(entry.value)}`, path);
        continue;
      }
      const name =
        entry.namespace && entry.namespace !== DEFAULT_NAMESPACE
          ? `${entry.namespace}:${entry.key}`
          : entry.key;
      if (entry.comment) {
        for (const line of entry.comment.split('\n')) lines.push(`/* ${line} */`);
      }
      lines.push(`"${escapeStrings(name)}" = "${escapeStrings(entry.value)}";`);
    }
    return { output: `${lines.join('\n')}\n`, warnings };
  },
};

const plistParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  preserveOrder: true,
  trimValues: false,
  parseTagValue: false,
});

function nodeText(item: Record<string, unknown>): string {
  const tag = Object.keys(item).find((key) => key !== ':@');
  if (!tag) return '';
  const body = item[tag];
  if (!Array.isArray(body)) return '';
  return body
    .map((part) =>
      part && typeof part === 'object' && typeof part['#text'] === 'string' ? part['#text'] : '',
    )
    .join('');
}

function tagOf(item: Record<string, unknown>): string {
  return Object.keys(item).find((key) => key !== ':@') ?? '';
}

function childNodes(item: Record<string, unknown>): unknown[] {
  const tag = tagOf(item);
  const body = item[tag];
  return Array.isArray(body) ? body : [];
}

type PlistValue =
  | { kind: 'string'; value: string }
  | { kind: 'dict'; pairs: [string, PlistValue][] }
  | { kind: 'other'; tag: string; text: string };

function parsePlistValue(item: Record<string, unknown>): PlistValue {
  const tag = tagOf(item);
  if (tag === 'string') return { kind: 'string', value: nodeText(item) };
  if (tag === 'dict') {
    const pairs: [string, PlistValue][] = [];
    let pending: string | null = null;
    for (const child of childNodes(item)) {
      if (!child || typeof child !== 'object') continue;
      const childTag = tagOf(child as Record<string, unknown>);
      if (childTag === 'key') pending = nodeText(child as Record<string, unknown>);
      else if (childTag === '#text') continue;
      else if (pending !== null) {
        pairs.push([pending, parsePlistValue(child as Record<string, unknown>)]);
        pending = null;
      }
    }
    return { kind: 'dict', pairs };
  }
  return { kind: 'other', tag, text: nodeText(item) };
}

function pluralForms(
  dict: Extract<PlistValue, { kind: 'dict' }>,
  warnings: FormatWarning[],
  path: string,
): Partial<Record<PluralCategory, string>> | null {
  let found = false;
  const forms: Partial<Record<PluralCategory, string>> = {};
  for (const [key, value] of dict.pairs) {
    if (value.kind === 'string' && isPluralCategory(key)) {
      forms[key] = value.value;
      found = true;
      continue;
    }
    if (value.kind === 'dict') {
      const nested = pluralForms(value, warnings, path);
      if (nested) {
        Object.assign(forms, nested);
        found = true;
      }
      continue;
    }
    if (
      key === 'NSStringLocalizedFormatKey' ||
      key === 'NSStringFormatSpecTypeKey' ||
      key === 'NSStringFormatValueTypeKey'
    ) {
      continue;
    }
    warn(
      warnings,
      'unsupported_plist',
      `Key ${key} in ${path} is not a plural form: ${snippet(value.kind === 'string' ? value.value : value)}`,
      path,
    );
  }
  return found ? forms : null;
}

function xmlEscape(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export const stringsdictFormat: FormatAdapter = {
  id: 'stringsdict',
  extensions: ['stringsdict'],
  mediaType: 'application/xml',
  parse(input, options) {
    const text = asText(input);
    if (!text.trim())
      throw new FormatParseError('stringsdict', 'The stringsdict document is empty.');
    assertNoXmlDtd(text, 'stringsdict');
    let tree: unknown;
    try {
      tree = plistParser.parse(text);
    } catch (error) {
      throw new FormatParseError(
        'stringsdict',
        error instanceof Error ? error.message : 'Invalid XML',
      );
    }
    const warnings: FormatWarning[] = [];
    const entries: FormatEntry[] = [];
    const fallback = options?.namespace || DEFAULT_NAMESPACE;
    const nodes = Array.isArray(tree) ? tree : [];
    const plistNode = nodes.find((item) => item && typeof item === 'object' && 'plist' in item) as
      Record<string, unknown> | undefined;
    const plistChildren = plistNode && Array.isArray(plistNode.plist) ? plistNode.plist : [];
    const dict = plistChildren.find(
      (item) => item && typeof item === 'object' && 'dict' in item,
    ) as Record<string, unknown> | undefined;
    if (!dict) throw new FormatParseError('stringsdict', 'The document must be a plist dict.');
    const parsed = parsePlistValue(dict);
    if (parsed.kind !== 'dict')
      throw new FormatParseError('stringsdict', 'The document must be a plist dict.');
    for (const [rawKey, value] of parsed.pairs) {
      const named = namespaceKey(rawKey, fallback);
      if (value.kind === 'string') {
        entries.push({ namespace: named.namespace, key: named.key, value: value.value });
        continue;
      }
      if (value.kind === 'dict') {
        const forms = pluralForms(value, warnings, rawKey);
        if (!forms) {
          warn(
            warnings,
            'unsupported_plist',
            `Dict ${rawKey} has no plural forms: ${snippet(value.pairs.map(([key]) => key))}`,
            rawKey,
          );
          continue;
        }
        for (const category of PLURAL_CATEGORIES) {
          const form = forms[category];
          if (form === undefined) continue;
          entries.push({
            namespace: named.namespace,
            key: `${named.key}_${category}`,
            value: form,
          });
        }
        continue;
      }
      warn(
        warnings,
        'unsupported_plist',
        `${rawKey} is a <${value.tag}>, not a string or plural: ${snippet(value.text)}`,
        rawKey,
      );
    }
    return { entries, warnings };
  },
  serialize(entries, options) {
    const warnings: FormatWarning[] = [];
    const kept = dedupeEntries(forSingleLanguage(entries, options?.language, warnings), warnings);
    const chunks: string[] = [];
    for (const item of orderEntries(kept)) {
      if (item.type === 'entry') {
        const path = entryPath(item.entry);
        noteDroppedSource(item.entry, warnings, path);
        noteDroppedComment(item.entry, warnings, path);
        if (!item.entry.key) {
          warn(
            warnings,
            'empty_key',
            `An entry has an empty key: ${snippet(item.entry.value)}`,
            path,
          );
          continue;
        }
        const name =
          item.entry.namespace && item.entry.namespace !== DEFAULT_NAMESPACE
            ? `${item.entry.namespace}:${item.entry.key}`
            : item.entry.key;
        chunks.push(
          `  <key>${xmlEscape(name)}</key>\n  <string>${xmlEscape(item.entry.value)}</string>`,
        );
        continue;
      }
      const sample = Object.values(item.forms).find(Boolean);
      if (!sample) continue;
      const name =
        item.namespace && item.namespace !== DEFAULT_NAMESPACE
          ? `${item.namespace}:${item.base}`
          : item.base;
      const forms = PLURAL_CATEGORIES.filter((category) => item.forms[category]).map((category) => {
        const form = item.forms[category]!;
        noteDroppedSource(form, warnings, `${item.namespace}:${item.base}_${category}`);
        noteDroppedComment(form, warnings, `${item.namespace}:${item.base}_${category}`);
        return `        <key>${category}</key>\n        <string>${xmlEscape(form.value)}</string>`;
      });
      chunks.push(
        [
          `  <key>${xmlEscape(name)}</key>`,
          '  <dict>',
          '    <key>NSStringLocalizedFormatKey</key>',
          '    <string>%#@count@</string>',
          '    <key>count</key>',
          '    <dict>',
          '      <key>NSStringFormatSpecTypeKey</key>',
          '      <string>NSStringPluralRuleType</string>',
          '      <key>NSStringFormatValueTypeKey</key>',
          '      <string>d</string>',
          forms.join('\n'),
          '    </dict>',
          '  </dict>',
        ].join('\n'),
      );
    }
    return {
      output: `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict>\n${chunks.join('\n')}\n</dict>\n</plist>\n`,
      warnings,
    };
  },
};

type StringUnit = { state?: string; value?: string };
type Localization = {
  stringUnit?: StringUnit;
  variations?: { plural?: Record<string, { stringUnit?: StringUnit }>; [key: string]: unknown };
  substitutions?: unknown;
};

function unitValue(
  unit: StringUnit | undefined,
  warnings: FormatWarning[],
  path: string,
): string | undefined {
  if (!unit || typeof unit.value !== 'string') return undefined;
  if (unit.state && unit.state !== 'translated' && unit.state !== 'new') {
    warn(
      warnings,
      'state_not_preserved',
      `State "${unit.state}" of ${path} is not stored. The text was imported.`,
      path,
    );
  }
  return unit.value;
}

export const xcstringsFormat: FormatAdapter = {
  id: 'xcstrings',
  extensions: ['xcstrings'],
  mediaType: 'application/json',
  parse(input, options) {
    const text = asText(input);
    if (!text.trim()) throw new FormatParseError('xcstrings', 'The xcstrings document is empty.');
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch (error) {
      throw new FormatParseError(
        'xcstrings',
        error instanceof Error ? error.message : 'Invalid JSON',
      );
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new FormatParseError('xcstrings', 'The xcstrings document must be an object.');
    }
    const warnings: FormatWarning[] = [];
    const entries: FormatEntry[] = [];
    const fallback = options?.namespace || DEFAULT_NAMESPACE;
    const doc = value as { strings?: unknown; sourceLanguage?: unknown };
    if (doc.sourceLanguage !== undefined && typeof doc.sourceLanguage !== 'string') {
      warn(
        warnings,
        'unsupported_value',
        `sourceLanguage is not text: ${snippet(doc.sourceLanguage)}`,
      );
    }
    const strings = doc.strings;
    if (!strings || typeof strings !== 'object' || Array.isArray(strings)) {
      throw new FormatParseError('xcstrings', 'The xcstrings document has no strings object.');
    }
    for (const [rawKey, raw] of Object.entries(strings as Record<string, unknown>)) {
      if (!raw || typeof raw !== 'object') {
        warn(
          warnings,
          'unsupported_value',
          `${rawKey} is not a string entry: ${snippet(raw)}`,
          rawKey,
        );
        continue;
      }
      const record = raw as {
        comment?: unknown;
        localizations?: unknown;
        extractionState?: unknown;
      };
      const comment = typeof record.comment === 'string' ? record.comment : undefined;
      if (record.extractionState !== undefined) {
        warn(
          warnings,
          'state_not_preserved',
          `extractionState of ${rawKey} is not stored: ${snippet(record.extractionState)}`,
          rawKey,
        );
      }
      const named = namespaceKey(rawKey, fallback);
      const localizations = record.localizations;
      if (!localizations || typeof localizations !== 'object') continue;
      for (const [language, localization] of Object.entries(
        localizations as Record<string, Localization>,
      )) {
        const path = `${rawKey}:${language}`;
        if (!localization || typeof localization !== 'object') {
          warn(
            warnings,
            'unsupported_value',
            `${path} is not a localization: ${snippet(localization)}`,
            path,
          );
          continue;
        }
        if (localization.substitutions !== undefined) {
          warn(
            warnings,
            'substitutions',
            `Substitutions of ${path} are not stored: ${snippet(localization.substitutions)}`,
            path,
          );
        }
        const plain = unitValue(localization.stringUnit, warnings, path);
        if (plain !== undefined) {
          entries.push({
            namespace: named.namespace,
            key: named.key,
            value: plain,
            language,
            ...(comment ? { comment } : {}),
          });
        }
        const plural = localization.variations?.plural;
        if (plural && typeof plural === 'object') {
          for (const [form, variant] of Object.entries(plural)) {
            const formValue = unitValue(variant?.stringUnit, warnings, `${path}:${form}`);
            if (formValue === undefined) continue;
            if (!isPluralCategory(form)) {
              warn(
                warnings,
                'unknown_quantity',
                `Plural form "${form}" of ${path} is not a CLDR category: ${snippet(formValue)}`,
                path,
              );
              continue;
            }
            entries.push({
              namespace: named.namespace,
              key: `${named.key}_${form}`,
              value: formValue,
              language,
              ...(comment ? { comment } : {}),
            });
          }
        }
        const variations = localization.variations;
        if (variations && typeof variations === 'object') {
          for (const [kind, body] of Object.entries(variations)) {
            if (kind === 'plural') continue;
            warn(
              warnings,
              'unsupported_variation',
              `Variation ${kind} of ${path} is not stored: ${snippet(body)}`,
              path,
            );
          }
        }
      }
    }
    return { entries, warnings };
  },
  serialize(entries, options) {
    const warnings: FormatWarning[] = [];
    const kept = dedupeEntries(entries, warnings, true);
    const sourceLanguage = options?.sourceLanguage || options?.language || 'en';
    type Bucket = {
      comment?: string;
      byLang: Map<
        string,
        { plain?: FormatEntry; forms: Partial<Record<PluralCategory, FormatEntry>> }
      >;
    };
    const buckets = new Map<string, Bucket>();
    for (const entry of kept) {
      noteDroppedSource(entry, warnings, entryPath(entry));
      if (!entry.key) {
        warn(
          warnings,
          'empty_key',
          `An entry has an empty key: ${snippet(entry.value)}`,
          entry.namespace,
        );
        continue;
      }
      const plural = splitPluralKey(entry.key);
      const base = plural && !plural.ordinal ? plural.base : entry.key;
      const category = plural && !plural.ordinal ? plural.category : undefined;
      const name =
        entry.namespace && entry.namespace !== DEFAULT_NAMESPACE
          ? `${entry.namespace}:${base}`
          : base;
      const language = entry.language || sourceLanguage;
      let bucket = buckets.get(name);
      if (!bucket) {
        bucket = { byLang: new Map() };
        buckets.set(name, bucket);
      }
      if (entry.comment && !bucket.comment) bucket.comment = entry.comment;
      let lang = bucket.byLang.get(language);
      if (!lang) {
        lang = { forms: {} };
        bucket.byLang.set(language, lang);
      }
      if (category) lang.forms[category] = entry;
      else lang.plain = entry;
    }
    const strings: Record<string, unknown> = {};
    for (const name of [...buckets.keys()].sort()) {
      const bucket = buckets.get(name)!;
      const localizations: Record<string, unknown> = {};
      for (const language of [...bucket.byLang.keys()].sort()) {
        const lang = bucket.byLang.get(language)!;
        const formCount = Object.keys(lang.forms).length;
        const asPlural = formCount >= 2 || lang.forms.other !== undefined;
        if (asPlural) {
          const plural: Record<string, unknown> = {};
          for (const category of PLURAL_CATEGORIES) {
            const form = lang.forms[category];
            if (!form) continue;
            plural[category] = { stringUnit: { state: 'translated', value: form.value } };
          }
          localizations[language] = { variations: { plural } };
          if (lang.plain) {
            warn(
              warnings,
              'key_conflict',
              `Plain value of ${name} (${language}) is not written beside its plural forms: ${snippet(lang.plain.value)}`,
              name,
            );
          }
        } else if (lang.plain) {
          localizations[language] = {
            stringUnit: { state: 'translated', value: lang.plain.value },
          };
          for (const [category, form] of Object.entries(lang.forms)) {
            warn(
              warnings,
              'lone_plural',
              `Lone plural ${name}_${category} (${language}) is not a plural group, so it is not written: ${snippet(form?.value)}`,
              name,
            );
          }
        }
      }
      strings[name] = {
        ...(bucket.comment ? { comment: bucket.comment } : {}),
        localizations,
      };
    }
    return {
      output: `${JSON.stringify({ sourceLanguage, version: '1.0', strings }, null, 2)}\n`,
      warnings,
    };
  },
};
