/**
 * Glossary CSV (P2-11). One row per glossary term.
 *
 * Columns: sourceTerm, languageCode, targetTerm, kind, caseSensitive, notes, enabled.
 * Header names are matched without case, spaces, underscores or hyphens, and a
 * few aliases are accepted (source, term, language, lang, target, translation,
 * type, status, note, comment). Only sourceTerm is required.
 * A blank languageCode means the term applies to every target language.
 * A blank kind is "preferred". caseSensitive and enabled accept true/false,
 * yes/no, 1/0; blank means false and true.
 * The comma, semicolon or tab delimiter is picked from the header line.
 */
import { FormatParseError, type FormatWarning } from './types';
import { snippet } from './util';
import { MAX_IMPORT_ROWS } from './detect';
import { cappedWarn } from './xml-safe';

export type GlossaryKind = 'required' | 'preferred' | 'forbidden';

export type GlossaryFileTerm = {
  sourceTerm: string;
  /** As written in the file; empty means every target language. */
  languageCode: string;
  /** Empty for a forbidden term without a target. */
  targetTerm: string;
  kind: GlossaryKind;
  caseSensitive: boolean;
  notes: string;
  enabled: boolean;
};

export type GlossaryParseResult = {
  terms: GlossaryFileTerm[];
  warnings: FormatWarning[];
};

export const GLOSSARY_CSV_COLUMNS = [
  'sourceTerm',
  'languageCode',
  'targetTerm',
  'kind',
  'caseSensitive',
  'notes',
  'enabled',
] as const;

type Column = (typeof GLOSSARY_CSV_COLUMNS)[number];

const ALIASES: Record<string, Column> = {
  sourceterm: 'sourceTerm',
  source: 'sourceTerm',
  term: 'sourceTerm',
  languagecode: 'languageCode',
  language: 'languageCode',
  lang: 'languageCode',
  targetlanguage: 'languageCode',
  targetterm: 'targetTerm',
  target: 'targetTerm',
  translation: 'targetTerm',
  kind: 'kind',
  type: 'kind',
  status: 'kind',
  casesensitive: 'caseSensitive',
  case: 'caseSensitive',
  notes: 'notes',
  note: 'notes',
  comment: 'notes',
  enabled: 'enabled',
  active: 'enabled',
};

function foldHeader(name: string): string {
  return name
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

function detectDelimiter(text: string): string {
  const line = text.split(/\r?\n/, 1)[0] ?? '';
  let best = ',';
  let bestCount = 0;
  for (const d of [',', ';', '\t']) {
    const count = line.split(d).length - 1;
    if (count > bestCount) {
      best = d;
      bestCount = count;
    }
  }
  return best;
}

/** RFC 4180 style rows. Returns the line number (1-based) where each row starts. */
export function parseDelimited(
  text: string,
  delimiter: string,
  format: string,
): { cells: string[]; line: number }[] {
  const rows: { cells: string[]; line: number }[] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let line = 1;
  let rowLine = 1;
  let i = 0;
  const endRow = () => {
    row.push(field);
    rows.push({ cells: row, line: rowLine });
    row = [];
    field = '';
  };
  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i += 1;
        continue;
      }
      if (ch === '\n') line += 1;
      field += ch;
      i += 1;
      continue;
    }
    if (ch === '"' && field === '') {
      quoted = true;
      i += 1;
      continue;
    }
    if (ch === delimiter) {
      row.push(field);
      field = '';
      i += 1;
      continue;
    }
    if (ch === '\n' || ch === '\r') {
      endRow();
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      i += 1;
      line += 1;
      rowLine = line;
      continue;
    }
    field += ch;
    i += 1;
  }
  if (quoted) throw new FormatParseError(format, 'The CSV file has an unterminated quote.');
  if (field.length || row.length) endRow();
  return rows.filter((r) => r.cells.some((cell) => cell.trim() !== ''));
}

export function parseKind(raw: string): GlossaryKind | null {
  const v = raw.trim().toLowerCase();
  if (!v) return 'preferred';
  if (v === 'required' || v === 'preferred' || v === 'forbidden') return v;
  return null;
}

export function parseBool(raw: string): boolean | null {
  const v = raw.trim().toLowerCase();
  if (['true', 'yes', 'y', '1', 'ja', 'waar'].includes(v)) return true;
  if (['false', 'no', 'n', '0', 'nee', 'onwaar'].includes(v)) return false;
  return null;
}

export function parseGlossaryCsv(
  input: string,
  options?: { maxEntries?: number },
): GlossaryParseResult {
  const max = Math.min(options?.maxEntries ?? MAX_IMPORT_ROWS, MAX_IMPORT_ROWS);
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  if (!text.trim()) throw new FormatParseError('csv', 'The CSV document is empty.');
  if (text.includes('\0')) throw new FormatParseError('csv', 'The CSV document is not UTF-8.');
  const rows = parseDelimited(text, detectDelimiter(text), 'csv');
  const header = rows[0];
  if (!header) throw new FormatParseError('csv', 'The CSV document is empty.');
  const warnings: FormatWarning[] = [];
  const index = new Map<Column, number>();
  header.cells.forEach((name, i) => {
    const column = ALIASES[foldHeader(name)];
    if (!column) {
      if (name.trim()) {
        cappedWarn(
          warnings,
          'unknown_column',
          `Column ${snippet(name.trim())} is not a glossary column and was ignored.`,
        );
      }
      return;
    }
    if (!index.has(column)) index.set(column, i);
  });
  if (!index.has('sourceTerm')) {
    throw new FormatParseError(
      'csv',
      'The CSV header must include sourceTerm (or source). Columns: sourceTerm, languageCode, targetTerm, kind, caseSensitive, notes, enabled.',
    );
  }
  const terms: GlossaryFileTerm[] = [];
  for (const row of rows.slice(1)) {
    const get = (column: Column) => {
      const at = index.get(column);
      return at === undefined ? '' : (row.cells[at] ?? '').trim();
    };
    const path = `line ${row.line}`;
    const sourceTerm = get('sourceTerm');
    if (!sourceTerm) {
      cappedWarn(warnings, 'missing_source', `${path} has no source term and was left out.`, path);
      continue;
    }
    const kind = parseKind(get('kind'));
    if (!kind) {
      cappedWarn(
        warnings,
        'bad_kind',
        `${path} has kind ${snippet(get('kind'))}; use required, preferred or forbidden. It was left out.`,
        path,
      );
      continue;
    }
    const targetTerm = get('targetTerm');
    if (kind !== 'forbidden' && !targetTerm) {
      cappedWarn(
        warnings,
        'missing_target',
        `${path} (${snippet(sourceTerm)}) has no target term and was left out.`,
        path,
      );
      continue;
    }
    let caseSensitive = false;
    if (index.has('caseSensitive') && get('caseSensitive')) {
      const b = parseBool(get('caseSensitive'));
      if (b === null) {
        cappedWarn(
          warnings,
          'bad_boolean',
          `${path} has caseSensitive ${snippet(get('caseSensitive'))}; it was read as false.`,
          path,
        );
      } else caseSensitive = b;
    }
    let enabled = true;
    if (index.has('enabled') && get('enabled')) {
      const b = parseBool(get('enabled'));
      if (b === null) {
        cappedWarn(
          warnings,
          'bad_boolean',
          `${path} has enabled ${snippet(get('enabled'))}; it was read as true.`,
          path,
        );
      } else enabled = b;
    }
    if (terms.length >= max) {
      throw new FormatParseError('csv', `The file has more than ${max} glossary terms.`);
    }
    terms.push({
      sourceTerm,
      languageCode: get('languageCode'),
      targetTerm: kind === 'forbidden' ? '' : targetTerm,
      kind,
      caseSensitive,
      notes: get('notes'),
      enabled,
    });
  }
  return { terms, warnings };
}

function csvCell(value: string): string {
  // Keep spreadsheet apps from running a cell as a formula.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",;\t\n\r]/.test(safe) || safe !== safe.trim()) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

export function serializeGlossaryCsv(terms: readonly GlossaryFileTerm[]): string {
  const lines = [GLOSSARY_CSV_COLUMNS.join(',')];
  for (const t of terms) {
    lines.push(
      [
        t.sourceTerm,
        t.languageCode,
        t.targetTerm,
        t.kind,
        t.caseSensitive ? 'true' : 'false',
        t.notes,
        t.enabled ? 'true' : 'false',
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return lines.join('\n') + '\n';
}
