import {
  DEFAULT_NAMESPACE,
  FormatParseError,
  type FormatAdapter,
  type FormatEntry,
  type FormatWarning,
} from './types';
import { asText, dedupeEntries, snippet, warn } from './util';

const COLUMNS = ['namespace', 'key', 'language', 'value', 'comment', 'source'] as const;

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let i = 0;
  let quoted = false;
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
      field += ch;
      i += 1;
      continue;
    }
    if (ch === '"') {
      quoted = true;
      i += 1;
      continue;
    }
    if (ch === ',') {
      row.push(field);
      field = '';
      i += 1;
      continue;
    }
    if (ch === '\n' || ch === '\r') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      i += 1;
      continue;
    }
    field += ch;
    i += 1;
  }
  if (quoted) throw new FormatParseError('csv', 'The CSV file has an unterminated quote.');
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell !== ''));
}

function csvField(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export const csvFormat: FormatAdapter = {
  id: 'csv',
  extensions: ['csv'],
  mediaType: 'text/csv',
  parse(input) {
    const text = asText(input);
    if (!text.trim()) throw new FormatParseError('csv', 'The CSV document is empty.');
    const rows = parseCsv(text);
    const header = rows[0];
    if (!header) throw new FormatParseError('csv', 'The CSV document is empty.');
    const index = new Map(header.map((name, i) => [name.trim(), i]));
    if (!index.has('key') || !index.has('value')) {
      throw new FormatParseError('csv', 'The CSV header must include key and value.');
    }
    const warnings: FormatWarning[] = [];
    const known = new Set<string>(COLUMNS);
    header.forEach((name, column) => {
      if (!known.has(name.trim())) {
        warn(
          warnings,
          'extra_column',
          `Column ${name || column + 1} is not a catalog field.`,
          name,
        );
      }
    });
    const entries: FormatEntry[] = [];
    rows.slice(1).forEach((cells, rowIndex) => {
      const cell = (name: string) => {
        const at = index.get(name);
        return at === undefined ? '' : (cells[at] ?? '');
      };
      header.forEach((name, column) => {
        if (known.has(name.trim())) return;
        const extra = cells[column];
        if (extra) {
          warn(
            warnings,
            'extra_column',
            `Row ${rowIndex + 2} column ${name} is not imported: ${snippet(extra)}`,
            `row ${rowIndex + 2}`,
          );
        }
      });
      const key = cell('key');
      if (!key) {
        warn(
          warnings,
          'empty_key',
          `Row ${rowIndex + 2} has no key: ${snippet(cell('value'))}`,
          `row ${rowIndex + 2}`,
        );
        return;
      }
      const namespace = cell('namespace') || DEFAULT_NAMESPACE;
      const language = cell('language');
      const comment = cell('comment');
      const source = cell('source');
      entries.push({
        namespace,
        key,
        value: cell('value'),
        ...(language ? { language } : {}),
        ...(comment ? { comment } : {}),
        ...(source ? { source } : {}),
      });
    });
    return { entries, warnings };
  },
  serialize(entries) {
    const warnings: FormatWarning[] = [];
    const kept = dedupeEntries(entries, warnings, true);
    const lines = [COLUMNS.join(',')];
    for (const entry of kept) {
      if (!entry.key) {
        warn(
          warnings,
          'empty_key',
          `An entry has an empty key: ${snippet(entry.value)}`,
          entry.namespace,
        );
        continue;
      }
      lines.push(
        [
          entry.namespace || DEFAULT_NAMESPACE,
          entry.key,
          entry.language ?? '',
          entry.value,
          entry.comment ?? '',
          entry.source ?? '',
        ]
          .map(csvField)
          .join(','),
      );
    }
    return { output: `${lines.join('\n')}\n`, warnings };
  },
};
