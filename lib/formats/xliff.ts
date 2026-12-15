import {
  DEFAULT_NAMESPACE,
  FormatParseError,
  type FormatAdapter,
  type FormatEntry,
  type FormatOptions,
  type FormatWarning,
} from './types';
import { isPluralCategory } from './plurals';
import { dedupeEntries, forSingleLanguage, warn } from './util';
import { asList, attr, elementText, escapeXml, isNode, parseXml } from './xml';

type UnitSink = {
  entries: FormatEntry[];
  warnings: FormatWarning[];
  namespace: string;
};

function pushUnit(unit: unknown, sink: UnitSink, keyOverride?: string) {
  const id = keyOverride || attr(unit, 'id');
  const path = `${sink.namespace}:${id || '(no id)'}`;
  if (!id) {
    warn(
      sink.warnings,
      'empty_key',
      `A unit has no id: ${elementText(isNode(unit) ? unit.target : '', sink.warnings, path)}`,
      path,
    );
    return;
  }
  if (!isNode(unit)) return;
  const source =
    unit.source !== undefined
      ? elementText(unit.source, sink.warnings, `${path} source`)
      : undefined;
  const target =
    unit.target !== undefined
      ? elementText(unit.target, sink.warnings, `${path} target`)
      : undefined;
  const notes = asList(unit.note)
    .map((note) => elementText(note, sink.warnings, path))
    .filter(Boolean);
  for (const alt of asList(unit['alt-trans'])) {
    const altTarget = isNode(alt)
      ? elementText(alt.target, sink.warnings, `${path} alt-trans`)
      : '';
    warn(
      sink.warnings,
      'alt_trans',
      `Alternate translation of ${path} is not stored: ${altTarget}`,
      path,
    );
  }
  sink.entries.push({
    namespace: sink.namespace,
    key: id,
    value: target !== undefined ? target : (source ?? ''),
    ...(source !== undefined ? { source } : {}),
    ...(notes.length ? { comment: notes.join('\n') } : {}),
  });
}

function walk12(node: unknown, sink: UnitSink) {
  if (!isNode(node)) return;
  for (const unit of asList(node['trans-unit'])) pushUnit(unit, sink);
  for (const group of asList(node.group)) {
    if (!isNode(group)) continue;
    const restype = attr(group, 'restype');
    const groupId = attr(group, 'id');
    if (restype && restype !== 'x-gettext-plurals') {
      warn(
        sink.warnings,
        'unsupported_group',
        `Group ${groupId || '(unnamed)'} has restype ${restype}, which is not a plural group. Its units were imported.`,
        `${sink.namespace}:${groupId || '(unnamed)'}`,
      );
    }
    for (const unit of asList(group['trans-unit'])) {
      const id = attr(unit, 'id');
      const pluralId =
        restype === 'x-gettext-plurals' && groupId && isPluralCategory(id)
          ? `${groupId}_${id}`
          : '';
      pushUnit(unit, sink, pluralId || undefined);
    }
    if (group.group) walk12({ group: group.group }, sink);
  }
}

function walk20(file: unknown, sink: UnitSink) {
  if (!isNode(file)) return;
  for (const group of asList(file.group)) walk20(group, sink);
  for (const unit of asList(file.unit)) {
    if (!isNode(unit)) continue;
    const id = attr(unit, 'id');
    const notes = isNode(unit.notes)
      ? asList(unit.notes.note)
          .map((note) => elementText(note, sink.warnings, `${sink.namespace}:${id}`))
          .filter(Boolean)
      : [];
    const segments = asList(unit.segment);
    if (!id) {
      warn(sink.warnings, 'empty_key', 'A unit has no id.', `${sink.namespace}:(no id)`);
      continue;
    }
    segments.forEach((segment, index) => {
      if (!isNode(segment)) return;
      const source =
        segment.source !== undefined
          ? elementText(segment.source, sink.warnings, `${sink.namespace}:${id} source`)
          : undefined;
      const target =
        segment.target !== undefined
          ? elementText(segment.target, sink.warnings, `${sink.namespace}:${id} target`)
          : undefined;
      const key = index === 0 ? id : `${id}#${index + 1}`;
      if (index > 0) {
        warn(
          sink.warnings,
          'multiple_segments',
          `Extra segment of ${sink.namespace}:${id} is stored as ${key}: ${target ?? source ?? ''}`,
          `${sink.namespace}:${id}`,
        );
      }
      sink.entries.push({
        namespace: sink.namespace,
        key,
        value: target !== undefined ? target : (source ?? ''),
        ...(source !== undefined ? { source } : {}),
        ...(index === 0 && notes.length ? { comment: notes.join('\n') } : {}),
      });
    });
    if (segments.length === 0) {
      warn(
        sink.warnings,
        'incomplete_entry',
        `Unit ${sink.namespace}:${id} has no segment.`,
        `${sink.namespace}:${id}`,
      );
    }
  }
}

function filesOf(root: Record<string, unknown>, version: string, format: string): unknown[] {
  const xliff = root.xliff;
  if (!isNode(xliff)) throw new FormatParseError(format, 'The document is not an XLIFF file.');
  const found = attr(xliff, 'version');
  if (found && found !== version) {
    throw new FormatParseError(format, `This file is XLIFF ${found}, not ${version}.`);
  }
  return asList(xliff.file);
}

function parseXliff(
  input: string,
  format: string,
  version: '1.2' | '2.0',
): { entries: FormatEntry[]; warnings: FormatWarning[] } {
  const root = parseXml(input, format);
  const files = filesOf(root, version, format);
  const warnings: FormatWarning[] = [];
  const entries: FormatEntry[] = [];
  for (const file of files) {
    const namespace =
      (version === '1.2' ? attr(file, 'original') : attr(file, 'id')) || DEFAULT_NAMESPACE;
    const sink = { entries, warnings, namespace };
    if (version === '1.2') walk12(isNode(file) ? file.body : undefined, sink);
    else walk20(file, sink);
  }
  return { entries, warnings };
}

function serializeXliff(
  version: '1.2' | '2.0',
  entries: readonly FormatEntry[],
  options: FormatOptions | undefined,
): { output: string; warnings: FormatWarning[] } {
  const warnings: FormatWarning[] = [];
  const kept = dedupeEntries(
    forSingleLanguage(entries, options?.language, warnings),
    warnings,
  ).filter((entry) => {
    if (entry.key) return true;
    warn(warnings, 'empty_key', `An entry has an empty key: ${entry.value}`, entry.namespace);
    return false;
  });
  const byNs = new Map<string, FormatEntry[]>();
  for (const entry of kept) {
    const namespace = entry.namespace || DEFAULT_NAMESPACE;
    const list = byNs.get(namespace) ?? [];
    list.push(entry);
    byNs.set(namespace, list);
  }
  const sourceLanguage = options?.sourceLanguage || 'en';
  const language = options?.language || 'en';
  const files = [...byNs.keys()]
    .sort()
    .map((namespace) => {
      const units = (byNs.get(namespace) ?? [])
        .slice()
        .sort((a, b) => a.key.localeCompare(b.key))
        .map((entry) => unitXml(version, entry))
        .join('\n');
      if (version === '1.2') {
        return `  <file original="${escapeXml(namespace)}" source-language="${escapeXml(sourceLanguage)}" target-language="${escapeXml(language)}" datatype="plaintext">\n    <body>\n${units}\n    </body>\n  </file>`;
      }
      return `  <file id="${escapeXml(namespace)}">\n${units}\n  </file>`;
    })
    .join('\n');
  const root =
    version === '1.2'
      ? `<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2">`
      : `<xliff xmlns="urn:oasis:names:tc:xliff:document:2.0" version="2.0" srcLang="${escapeXml(sourceLanguage)}" trgLang="${escapeXml(language)}">`;
  return {
    output: `<?xml version="1.0" encoding="UTF-8"?>\n${root}\n${files}\n</xliff>\n`,
    warnings,
  };
}

function unitXml(version: '1.2' | '2.0', entry: FormatEntry): string {
  const source = escapeXml(entry.source ?? entry.value);
  const target = escapeXml(entry.value);
  if (version === '1.2') {
    const note = entry.comment ? `\n        <note>${escapeXml(entry.comment)}</note>` : '';
    return `      <trans-unit id="${escapeXml(entry.key)}">\n        <source>${source}</source>\n        <target>${target}</target>${note}\n      </trans-unit>`;
  }
  const notes = entry.comment
    ? `\n      <notes>\n        <note>${escapeXml(entry.comment)}</note>\n      </notes>`
    : '';
  return `    <unit id="${escapeXml(entry.key)}">${notes}\n      <segment>\n        <source>${source}</source>\n        <target>${target}</target>\n      </segment>\n    </unit>`;
}

export const xliff12: FormatAdapter = {
  id: 'xliff-1.2',
  extensions: ['xlf', 'xliff'],
  mediaType: 'application/x-xliff+xml',
  parse(input) {
    return parseXliff(
      typeof input === 'string' ? input : new TextDecoder().decode(input),
      'xliff-1.2',
      '1.2',
    );
  },
  serialize(entries, options) {
    return serializeXliff('1.2', entries, options);
  },
};

export const xliff20: FormatAdapter = {
  id: 'xliff-2.0',
  extensions: ['xlf', 'xliff'],
  mediaType: 'application/xliff+xml',
  parse(input) {
    return parseXliff(
      typeof input === 'string' ? input : new TextDecoder().decode(input),
      'xliff-2.0',
      '2.0',
    );
  },
  serialize(entries, options) {
    return serializeXliff('2.0', entries, options);
  },
};
