import {
  DEFAULT_NAMESPACE,
  type FormatAdapter,
  type FormatEntry,
  type FormatOptions,
  type FormatWarning,
} from './types';
import {
  PLURAL_CATEGORIES,
  categoriesFor,
  isPluralCategory,
  orderEntries,
  pluralComment,
  pluralIndexMap,
  pluralKey,
  pushCollapsedWarnings,
  type PluralCategory,
} from './plurals';
import {
  asText,
  dedupeEntries,
  entryPath,
  forSingleLanguage,
  noteDroppedSource,
  snippet,
  warn,
} from './util';

type Block = {
  line: number;
  obsolete: boolean;
  extracted: string[];
  translator: string[];
  references: string[];
  flags: string[];
  previous: string[];
  msgctxt?: string;
  msgid?: string;
  msgidPlural?: string;
  msgstr: Map<number, string>;
};

function emptyBlock(line: number): Block {
  return {
    line,
    obsolete: false,
    extracted: [],
    translator: [],
    references: [],
    flags: [],
    previous: [],
    msgstr: new Map(),
  };
}

function decodePoString(body: string, warnings: FormatWarning[], path: string): string {
  let out = '';
  for (let i = 0; i < body.length; i += 1) {
    if (body[i] !== '\\') {
      out += body[i];
      continue;
    }
    const next = body[i + 1];
    if (next === undefined) {
      warn(warnings, 'unknown_escape', `Trailing backslash in ${path}.`, path);
      break;
    }
    i += 1;
    if (next === 'n') out += '\n';
    else if (next === 't') out += '\t';
    else if (next === 'r') out += '\r';
    else if (next === '\\' || next === '"') out += next;
    else if (next === 'x') {
      const hex = body.slice(i + 1, i + 3);
      if (!/^[0-9a-fA-F]{2}$/.test(hex)) {
        warn(warnings, 'unknown_escape', `Unknown escape \\x in ${path}.`, path);
        out += 'x';
      } else {
        out += String.fromCharCode(Number.parseInt(hex, 16));
        i += 2;
      }
    } else if (next >= '0' && next <= '7') {
      let oct = next;
      for (let k = 0; k < 2; k += 1) {
        const c = body[i + 1];
        if (c && c >= '0' && c <= '7') {
          oct += c;
          i += 1;
        } else break;
      }
      out += String.fromCharCode(Number.parseInt(oct, 8));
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
  return out;
}

function readQuoted(rest: string, warnings: FormatWarning[], path: string): string | null {
  const text = rest.trim();
  if (!text.startsWith('"')) {
    warn(warnings, 'unparsed_line', `Expected a quoted string at ${path}: ${snippet(text)}`, path);
    return null;
  }
  let i = 1;
  while (i < text.length) {
    if (text[i] === '\\') {
      i += 2;
      continue;
    }
    if (text[i] === '"') {
      const after = text.slice(i + 1).trim();
      if (after)
        warn(
          warnings,
          'trailing_junk',
          `Unexpected text after a string at ${path}: ${snippet(after)}`,
          path,
        );
      return decodePoString(text.slice(1, i), warnings, path);
    }
    i += 1;
  }
  warn(warnings, 'unparsed_line', `Unterminated string at ${path}.`, path);
  return null;
}

function headerMap(header: string): Map<string, string> {
  const map = new Map<string, string>();
  let key = '';
  for (const line of header.split('\n')) {
    if (!line.trim()) continue;
    const match = /^([A-Za-z0-9-]+):\s*(.*)$/.exec(line);
    if (match && !/^\s/.test(line)) {
      key = match[1].toLowerCase();
      map.set(key, match[2]);
    } else if (key) {
      map.set(key, `${map.get(key)}\n${line.trim()}`);
    }
  }
  return map;
}

export function normalizeLanguage(raw: string): string {
  return raw.trim().replace(/_/g, '-').split('.')[0];
}

function pluralFormula(header: string): string | null {
  const match = /plural\s*=\s*([^;]+)/i.exec(header);
  return match ? match[1].trim() : null;
}

function categoryList(value: string, warnings: FormatWarning[]): PluralCategory[] | null {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return null;
  const out: PluralCategory[] = [];
  for (const part of parts) {
    if (!isPluralCategory(part)) {
      warn(
        warnings,
        'invalid_plural_category',
        `Plural category "${part}" is not a CLDR category. The category list was ignored.`,
      );
      return null;
    }
    out.push(part);
  }
  return out;
}

function resolveOrder(
  fields: Map<string, string>,
  language: string,
  warnings: FormatWarning[],
): (PluralCategory | undefined)[] {
  const listed = fields.get('x-lexisync-plural-categories');
  if (listed) {
    const categories = categoryList(listed, warnings);
    if (categories) return categories;
  }
  const forms = fields.get('plural-forms');
  const formula = forms ? pluralFormula(forms) : null;
  if (formula) {
    const map = pluralIndexMap(language, formula);
    if (map) {
      pushCollapsedWarnings(warnings, map);
      return map.order;
    }
    warn(
      warnings,
      'plural_formula',
      `Plural-Forms could not be read (${snippet(formula)}). Indexes follow CLDR order for ${language}.`,
    );
  } else {
    warn(
      warnings,
      'plural_forms_missing',
      `Plural-Forms has no plural expression. Indexes follow CLDR order for ${language}.`,
    );
  }
  return categoriesFor(language);
}

function noteMeta(block: Block, warnings: FormatWarning[], path: string) {
  if (block.obsolete) {
    const values = [...block.msgstr.entries()]
      .map(([index, value]) => `[${index}] ${value}`)
      .join(' | ');
    warn(
      warnings,
      'obsolete_entry',
      `Obsolete entry ${path} was imported without the obsolete flag: ${values || snippet(block.msgid ?? '')}`,
      path,
    );
  }
  if (block.flags.includes('fuzzy')) {
    warn(
      warnings,
      'fuzzy',
      `Fuzzy flag on ${path} is not stored. The translation was imported.`,
      path,
    );
  }
  for (const flag of block.flags) {
    if (flag === 'fuzzy') continue;
    warn(warnings, 'flag', `Flag "${flag}" on ${path} is not stored.`, path);
  }
  for (const reference of block.references) {
    warn(warnings, 'reference', `Reference on ${path} is not stored: ${reference}`, path);
  }
  for (const note of block.translator) {
    warn(
      warnings,
      'translator_comment',
      `Translator comment on ${path} is not stored: ${note}`,
      path,
    );
  }
  for (const previous of block.previous) {
    warn(
      warnings,
      'previous_string',
      `Previous string on ${path} is not stored: ${previous}`,
      path,
    );
  }
}

function commentOf(block: Block): string | undefined {
  if (block.extracted.length === 0) return undefined;
  return block.extracted.join('\n');
}

function emitBlock(
  block: Block,
  order: (PluralCategory | undefined)[],
  fallbackNamespace: string,
  warnings: FormatWarning[],
  entries: FormatEntry[],
) {
  const hasPayload =
    block.msgid !== undefined ||
    block.msgctxt !== undefined ||
    block.msgidPlural !== undefined ||
    block.msgstr.size > 0;
  if (!hasPayload) {
    const notes = [...block.extracted, ...block.translator, ...block.references, ...block.previous];
    if (notes.length || block.flags.length || block.obsolete) {
      warn(
        warnings,
        'dangling_comment',
        `A comment is not attached to an entry: ${snippet(notes.join(' | ') || block.flags.join(',') || 'obsolete')}`,
        `line ${block.line}`,
      );
    }
    return;
  }

  if (block.msgid === undefined) {
    warn(
      warnings,
      'incomplete_entry',
      `An entry is missing msgid: ${snippet([...block.msgstr.values()].join(' | '))}`,
      `line ${block.line}`,
    );
    return;
  }

  const namespace = block.msgctxt || fallbackNamespace;
  const path = block.msgid ? `${namespace}:${block.msgid}` : `line ${block.line}`;
  if (!block.msgid) {
    warn(
      warnings,
      'empty_key',
      `An entry has an empty msgid: ${snippet(block.msgstr.get(0) ?? '')}`,
      path,
    );
    return;
  }

  noteMeta(block, warnings, path);
  const comment = commentOf(block);

  if (block.msgidPlural !== undefined) {
    const indexes = [...block.msgstr.keys()].sort((a, b) => a - b);
    if (indexes.length === 0) {
      warn(warnings, 'incomplete_entry', `Plural ${path} has no msgstr.`, path);
    }
    for (const index of indexes) {
      const category = order[index];
      const value = block.msgstr.get(index) ?? '';
      if (!category) {
        warn(
          warnings,
          'extra_plural_form',
          `Plural form [${index}] of ${path} has no CLDR category: ${snippet(value)}`,
          path,
        );
        continue;
      }
      entries.push({
        namespace,
        key: pluralKey(block.msgid, category),
        value,
        ...(comment ? { comment } : {}),
      });
    }
    return;
  }

  for (const [index, value] of block.msgstr) {
    if (index === 0) continue;
    warn(
      warnings,
      'unexpected_plural_index',
      `msgstr[${index}] on ${path} is not a plural entry: ${snippet(value)}`,
      path,
    );
  }
  entries.push({
    namespace,
    key: block.msgid,
    value: block.msgstr.get(0) ?? '',
    ...(comment ? { comment } : {}),
  });
}

function parseBlocks(text: string, warnings: FormatWarning[]): { blocks: Block[]; header: string } {
  const lines = text.split(/\r?\n/);
  const blocks: Block[] = [];
  let block = emptyBlock(1);
  let field: 'msgctxt' | 'msgid' | 'msgid_plural' | 'msgstr' | null = null;
  let msgstrIndex = 0;

  const flush = () => {
    const touched =
      block.msgid !== undefined ||
      block.msgctxt !== undefined ||
      block.msgstr.size > 0 ||
      block.extracted.length > 0 ||
      block.translator.length > 0 ||
      block.references.length > 0 ||
      block.flags.length > 0 ||
      block.previous.length > 0 ||
      block.obsolete;
    if (touched) blocks.push(block);
    block = emptyBlock(0);
    field = null;
  };

  const append = (target: 'msgctxt' | 'msgid' | 'msgid_plural' | 'msgstr', value: string) => {
    if (target === 'msgstr')
      block.msgstr.set(msgstrIndex, (block.msgstr.get(msgstrIndex) ?? '') + value);
    else if (target === 'msgctxt') block.msgctxt = (block.msgctxt ?? '') + value;
    else if (target === 'msgid') block.msgid = (block.msgid ?? '') + value;
    else block.msgidPlural = (block.msgidPlural ?? '') + value;
  };

  for (let lineNo = 0; lineNo < lines.length; lineNo += 1) {
    let line = lines[lineNo];
    if (block.line === 0) block.line = lineNo + 1;
    if (line.trim() === '') {
      flush();
      continue;
    }
    if (line.startsWith('#~')) {
      block.obsolete = true;
      line = line.slice(2).trimStart();
      if (!line) continue;
    }
    if (line.startsWith('#')) {
      if (line.startsWith('#.')) block.extracted.push(line.slice(2).trim());
      else if (line.startsWith('#:')) block.references.push(line.slice(2).trim());
      else if (line.startsWith('#,')) {
        block.flags.push(
          ...line
            .slice(2)
            .split(',')
            .map((flag) => flag.trim())
            .filter(Boolean),
        );
      } else if (line.startsWith('#|')) block.previous.push(line.slice(2).trim());
      else block.translator.push(line.slice(1).trim());
      field = null;
      continue;
    }

    const path = `line ${lineNo + 1}`;
    if (/^"/.test(line.trim()) && field) {
      const value = readQuoted(line, warnings, path);
      if (value !== null) append(field, value);
      continue;
    }

    const match = /^(msgctxt|msgid_plural|msgid|msgstr(?:\[(\d+)\])?)\s*(.*)$/.exec(line);
    if (!match) {
      warn(warnings, 'unparsed_line', `Could not read line ${lineNo + 1}: ${snippet(line)}`, path);
      field = null;
      continue;
    }
    const keyword = match[1];
    if (keyword.startsWith('msgstr')) {
      field = 'msgstr';
      msgstrIndex = match[2] ? Number(match[2]) : 0;
    } else {
      field = keyword as 'msgctxt' | 'msgid' | 'msgid_plural';
    }
    const value = readQuoted(match[3] ?? '', warnings, path);
    if (value !== null) append(field, value);
  }
  flush();

  let header = '';
  const content: Block[] = [];
  for (const item of blocks) {
    if (item.msgid === '' && !item.msgctxt && item.msgidPlural === undefined) {
      if (header) warn(warnings, 'duplicate_header', 'A second empty msgid header was ignored.');
      else header = item.msgstr.get(0) ?? '';
      continue;
    }
    content.push(item);
  }
  return { blocks: content, header };
}

function escapePo(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');
}

function quote(value: string): string {
  return `"${escapePo(value)}"`;
}

function writeComment(comment: string | undefined): string[] {
  if (!comment) return [];
  return comment.split('\n').map((line) => `#. ${line}`);
}

function formulaFor(categories: PluralCategory[]): string {
  if (categories.length <= 1) return '0';
  if (categories.length === 2 && categories[0] === 'one' && categories[1] === 'other')
    return '(n != 1)';
  const tests = categories.slice(0, -1).map((category, index) => {
    const sample =
      category === 'zero' ? 0 : category === 'one' ? 1 : category === 'two' ? 2 : index + 1;
    return `n==${sample} ? ${index}`;
  });
  return `(${tests.join(' : ')} : ${categories.length - 1})`;
}

export const poFormat: FormatAdapter = {
  id: 'po',
  extensions: ['po'],
  mediaType: 'text/x-gettext-translation',
  parse(input, options) {
    const warnings: FormatWarning[] = [];
    const { blocks, header } = parseBlocks(asText(input), warnings);
    const fields = headerMap(header);
    const declared = fields.get('language');
    const language = declared ? normalizeLanguage(declared) : options?.language || 'en';
    if (
      declared &&
      options?.language &&
      normalizeLanguage(declared).toLowerCase() !== options.language.toLowerCase()
    ) {
      warn(
        warnings,
        'language_mismatch',
        `File language ${normalizeLanguage(declared)} does not match ${options.language}. Plural indexes use the file language.`,
      );
    }
    if (!declared && blocks.some((block) => block.msgidPlural !== undefined)) {
      warn(
        warnings,
        'plural_language_assumed',
        `The file has plurals and no Language header. Indexes use ${language}.`,
      );
    }
    const charset = /charset=([^\s;]+)/i.exec(fields.get('content-type') ?? '')?.[1];
    if (charset && !/^utf-?8$/i.test(charset)) {
      warn(
        warnings,
        'charset',
        `Charset ${charset} is not UTF-8. The file was read as Unicode text.`,
      );
    }
    const order = blocks.some((block) => block.msgidPlural !== undefined)
      ? resolveOrder(fields, language, warnings)
      : [];
    const entries: FormatEntry[] = [];
    const fallback = options?.namespace || DEFAULT_NAMESPACE;
    for (const block of blocks) emitBlock(block, order, fallback, warnings, entries);
    return { entries, warnings };
  },
  serialize(entries, options) {
    const warnings: FormatWarning[] = [];
    const language = options?.language || 'en';
    const kept = dedupeEntries(forSingleLanguage(entries, language, warnings), warnings);
    const items = orderEntries(kept);
    const pluralCategories = new Set<PluralCategory>();
    for (const item of items) {
      if (item.type !== 'plural') continue;
      for (const category of PLURAL_CATEGORIES) {
        if (item.forms[category]) pluralCategories.add(category);
      }
    }
    const categories = PLURAL_CATEGORIES.filter((category) => pluralCategories.has(category));
    const header = [
      'Content-Type: text/plain; charset=UTF-8',
      `Language: ${language}`,
      `Plural-Forms: nplurals=${Math.max(categories.length, 1)}; plural=${formulaFor(categories.length ? categories : ['other'])};`,
      categories.length ? `X-LexiSync-Plural-Categories: ${categories.join(' ')}` : '',
      'MIME-Version: 1.0',
    ]
      .filter(Boolean)
      .join('\n');

    const lines: string[] = [
      'msgid ""',
      'msgstr ""',
      ...header.split('\n').map((line) => `"${line}\\n"`),
      '',
    ];

    for (const item of items) {
      if (item.type === 'entry') {
        const path = entryPath(item.entry);
        noteDroppedSource(item.entry, warnings, path);
        if (!item.entry.key) {
          warn(
            warnings,
            'empty_key',
            `An entry has an empty key: ${snippet(item.entry.value)}`,
            path,
          );
          continue;
        }
        lines.push(...writeComment(item.entry.comment));
        if (item.entry.namespace && item.entry.namespace !== DEFAULT_NAMESPACE) {
          lines.push(`msgctxt ${quote(item.entry.namespace)}`);
        }
        lines.push(`msgid ${quote(item.entry.key)}`, `msgstr ${quote(item.entry.value)}`, '');
        continue;
      }
      const path = `${item.namespace}:${item.base}`;
      for (const category of PLURAL_CATEGORIES) {
        const form = item.forms[category];
        if (form) noteDroppedSource(form, warnings, `${path}_${category}`);
      }
      const comment = pluralComment(item.forms, warnings, path);
      lines.push(...writeComment(comment));
      if (item.namespace && item.namespace !== DEFAULT_NAMESPACE)
        lines.push(`msgctxt ${quote(item.namespace)}`);
      lines.push(`msgid ${quote(item.base)}`, `msgid_plural ${quote(item.base)}`);
      categories.forEach((category, index) => {
        const form = item.forms[category];
        if (!form) return;
        lines.push(`msgstr[${index}] ${quote(form.value)}`);
      });
      lines.push('');
    }

    return { output: `${lines.join('\n').replace(/\n+$/, '\n')}`, warnings };
  },
};
