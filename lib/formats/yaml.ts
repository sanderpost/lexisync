import { parseAllDocuments, stringify } from 'yaml';
import { FormatParseError, type FormatAdapter, type FormatWarning } from './types';
import { nestedTree, parseNested, plainTree } from './nested';
import { asText, snippet, warn } from './util';

export const yamlFormat: FormatAdapter = {
  id: 'yaml',
  extensions: ['yaml', 'yml'],
  mediaType: 'application/yaml',
  parse(input) {
    const text = asText(input);
    const warnings: FormatWarning[] = [];
    if (!text.trim()) return { entries: [], warnings };
    const docs = parseAllDocuments(text, {
      version: '1.2',
      schema: 'core',
      uniqueKeys: true,
    });
    if (docs.length > 1) {
      warn(
        warnings,
        'multiple_documents',
        `The YAML file has ${docs.length} documents. Every document is read.`,
      );
    }
    const entries = [];
    const seen = new Set<string>();
    for (const doc of docs) {
      for (const error of doc.errors) warn(warnings, 'yaml_error', error.message);
      for (const item of doc.warnings) warn(warnings, 'yaml_warning', item.message);
      let value: unknown;
      try {
        value = doc.toJS({ maxAliasCount: 100 });
      } catch (error) {
        warn(
          warnings,
          'yaml_error',
          error instanceof Error ? error.message : 'Could not read YAML.',
        );
        continue;
      }
      if (value === null || value === undefined) continue;
      let parsed;
      try {
        parsed = parseNested(value, 'yaml');
      } catch (error) {
        const message =
          error instanceof FormatParseError ? error.message : 'This YAML document is not a map.';
        warn(warnings, 'unsupported_value', `${message} Contents: ${snippet(value)}`);
        continue;
      }
      warnings.push(...parsed.warnings);
      for (const entry of parsed.entries) {
        const id = `${entry.namespace}\0${entry.key}`;
        if (seen.has(id)) {
          warn(
            warnings,
            'duplicate_key',
            `Duplicate ${entry.namespace}:${entry.key} dropped ${entry.value}`,
            `${entry.namespace}:${entry.key}`,
          );
          continue;
        }
        seen.add(id);
        entries.push(entry);
      }
    }
    return { entries, warnings };
  },
  serialize(entries, options) {
    const warnings: FormatWarning[] = [];
    const output = stringify(plainTree(nestedTree(entries, warnings, options)), {
      sortMapEntries: true,
      lineWidth: 0,
    });
    return { output, warnings };
  },
};
