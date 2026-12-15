import { inspect, readTable, writeTable } from 'xlvane';
import {
  DEFAULT_NAMESPACE,
  FormatParseError,
  type FormatAdapter,
  type FormatEntry,
  type FormatWarning,
} from './types';
import { dedupeEntries, snippet, warn } from './util';

const COLUMNS = ['namespace', 'key', 'language', 'value', 'comment', 'source'] as const;

function cell(row: Record<string, unknown>, name: string): string {
  const value = row[name];
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  return String(value);
}

function bytesOf(input: string | Uint8Array): Uint8Array {
  if (typeof input === 'string') {
    throw new FormatParseError('xlsx', 'An XLSX file must be read as bytes, not text.');
  }
  return input;
}

export const xlsxFormat: FormatAdapter = {
  id: 'xlsx',
  extensions: ['xlsx'],
  mediaType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  parse(input) {
    const bytes = bytesOf(input);
    let info: ReturnType<typeof inspect>;
    try {
      info = inspect(bytes);
    } catch (error) {
      throw new FormatParseError('xlsx', error instanceof Error ? error.message : 'Invalid XLSX');
    }
    const warnings: FormatWarning[] = [];
    const names = info.sheets.map((sheet) => sheet.name);
    const primary = names.includes('translations') ? 'translations' : names[0];
    if (!primary) throw new FormatParseError('xlsx', 'The workbook has no sheets.');
    if (primary !== 'translations') {
      warn(
        warnings,
        'sheet_name',
        `Sheet "${primary}" was read. The usual name is "translations".`,
        primary,
      );
    }
    for (const name of names) {
      if (name === primary) continue;
      let extra = '';
      try {
        const table = readTable(bytes, { sheet: name });
        const headers = table.columns.map((column) => column.header).join(', ');
        extra = `${headers}${table.rows.length ? `; ${snippet(table.rows)}` : ''}`;
      } catch (error) {
        extra = error instanceof Error ? error.message : 'unreadable';
      }
      warn(warnings, 'extra_sheet', `Sheet "${name}" is not the catalog: ${extra}`, name);
    }
    let table: ReturnType<typeof readTable>;
    try {
      table = readTable(bytes, { sheet: primary });
    } catch (error) {
      throw new FormatParseError('xlsx', error instanceof Error ? error.message : 'Invalid XLSX');
    }
    const header = new Set(table.columns.map((column) => column.header));
    if (!header.has('key') || !header.has('value')) {
      throw new FormatParseError('xlsx', 'The sheet header must include key and value.');
    }
    for (const column of table.columns) {
      const headerName = column.header ?? '';
      if (!(COLUMNS as readonly string[]).includes(headerName)) {
        warn(warnings, 'extra_column', `Column ${headerName} is not a catalog field.`, headerName);
      }
    }
    const entries: FormatEntry[] = [];
    table.rows.forEach((row, index) => {
      const record = row as Record<string, unknown>;
      for (const column of table.columns) {
        const headerName = column.header ?? '';
        if ((COLUMNS as readonly string[]).includes(headerName)) continue;
        const extra = cell(record, column.key ?? headerName);
        if (extra) {
          warn(
            warnings,
            'extra_column',
            `Row ${index + 2} column ${headerName} is not imported: ${snippet(extra)}`,
            `row ${index + 2}`,
          );
        }
      }
      const key = cell(record, 'key');
      if (!key) {
        warn(
          warnings,
          'empty_key',
          `Row ${index + 2} has no key: ${snippet(cell(record, 'value'))}`,
          `row ${index + 2}`,
        );
        return;
      }
      if (typeof record.value === 'number' || typeof record.value === 'boolean') {
        warn(
          warnings,
          'scalar_coerced',
          `Value of ${key} was a ${typeof record.value}, stored as text: ${snippet(record.value)}`,
          key,
        );
      }
      const language = cell(record, 'language');
      const comment = cell(record, 'comment');
      const source = cell(record, 'source');
      entries.push({
        namespace: cell(record, 'namespace') || DEFAULT_NAMESPACE,
        key,
        value: cell(record, 'value'),
        ...(language ? { language } : {}),
        ...(comment ? { comment } : {}),
        ...(source ? { source } : {}),
      });
    });
    return { entries, warnings };
  },
  serialize(entries) {
    const warnings: FormatWarning[] = [];
    const kept = dedupeEntries(entries, warnings, true).filter((entry) => {
      if (entry.key) return true;
      warn(
        warnings,
        'empty_key',
        `An entry has an empty key: ${snippet(entry.value)}`,
        entry.namespace,
      );
      return false;
    });
    const rows = kept.map((entry) => ({
      namespace: entry.namespace || DEFAULT_NAMESPACE,
      key: entry.key,
      language: entry.language ?? '',
      value: entry.value,
      comment: entry.comment ?? '',
      source: entry.source ?? '',
    }));
    const output = writeTable(
      rows.length
        ? rows
        : [{ namespace: '', key: '', language: '', value: '', comment: '', source: '' }],
      {
        sheet: 'translations',
        preset: 'plain',
      },
    );
    if (!rows.length) {
      warn(warnings, 'empty_catalog', 'The workbook has a header row and no translations.');
    }
    return { output, warnings };
  },
};
