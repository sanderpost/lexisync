import {
  DEFAULT_NAMESPACE,
  type FormatAdapter,
  type FormatEntry,
  type FormatOptions,
  type FormatWarning,
  FormatParseError,
} from './types';
import { isPluralCategory, orderEntries, type PluralCategory } from './plurals';
import {
  dedupeEntries,
  entryPath,
  forSingleLanguage,
  noteDroppedComment,
  noteDroppedSource,
  snippet,
  warn,
} from './util';
import { asList, attr, elementText, escapeXml, isNode, parseXml } from './xml';

function unescapeAndroid(value: string, warnings: FormatWarning[], path: string): string {
  let out = '';
  for (let i = 0; i < value.length; i += 1) {
    if (value[i] !== '\\') {
      out += value[i];
      continue;
    }
    const next = value[i + 1];
    if (next === undefined) {
      warn(warnings, 'unknown_escape', `Trailing backslash in ${path}.`, path);
      break;
    }
    i += 1;
    if (next === 'n') out += '\n';
    else if (next === 't') out += '\t';
    else if (next === "'") out += "'";
    else if (next === '"') out += '"';
    else if (next === '\\') out += '\\';
    else if (next === 'u') {
      const hex = value.slice(i + 1, i + 5);
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
        warn(warnings, 'unknown_escape', `Unknown escape \\u in ${path}.`, path);
        out += 'u';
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
  return out;
}

function escapeAndroid(value: string): string {
  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t')
    .replace(/'/g, "\\'")
    .replace(/"/g, '\\"');
  return escapeXml(escaped);
}

function nameParts(name: string, fallback: string): { namespace: string; key: string } | null {
  const colon = name.indexOf(':');
  if (colon === -1) return { namespace: fallback, key: name };
  const namespace = name.slice(0, colon);
  const key = name.slice(colon + 1);
  if (!namespace || !key) return null;
  return { namespace, key };
}

export const androidXml: FormatAdapter = {
  id: 'android-xml',
  extensions: ['xml'],
  mediaType: 'application/xml',
  parse(input, options) {
    const text = typeof input === 'string' ? input : new TextDecoder().decode(input);
    const root = parseXml(text, 'android-xml');
    const resources = root.resources;
    if (!isNode(resources)) {
      throw new FormatParseError(
        'android-xml',
        'The document must be an Android <resources> file.',
      );
    }
    const warnings: FormatWarning[] = [];
    const entries: FormatEntry[] = [];
    const fallback = options?.namespace || DEFAULT_NAMESPACE;

    const add = (name: string, value: string, path: string) => {
      const parts = nameParts(name, fallback);
      if (!parts) {
        warn(
          warnings,
          'empty_key',
          `Name ${name} has an empty namespace or key: ${snippet(value)}`,
          path,
        );
        return;
      }
      entries.push({
        namespace: parts.namespace,
        key: parts.key,
        value: unescapeAndroid(value, warnings, path),
      });
    };

    for (const node of asList(resources.string)) {
      const name = attr(node, 'name');
      const path = name || '(no name)';
      if (attr(node, 'translatable') === 'false') {
        warn(
          warnings,
          'not_translatable',
          `String ${path} is marked translatable="false". It was imported.`,
          path,
        );
      }
      const value = elementText(node, warnings, path);
      if (!name) {
        warn(warnings, 'empty_key', `A string has no name: ${snippet(value)}`, path);
        continue;
      }
      add(name, value, path);
    }

    for (const node of asList(resources.plurals)) {
      if (!isNode(node)) continue;
      const name = attr(node, 'name');
      for (const item of asList(node.item)) {
        const quantity = attr(item, 'quantity');
        const value = elementText(item, warnings, `${name}:${quantity}`);
        if (!isPluralCategory(quantity)) {
          warn(
            warnings,
            'unknown_quantity',
            `Quantity "${quantity || '(none)'}" of ${name || '(no name)'} is not a CLDR category: ${snippet(value)}`,
            name,
          );
          continue;
        }
        if (!name) {
          warn(warnings, 'empty_key', `A plural item has no name: ${snippet(value)}`, quantity);
          continue;
        }
        const before = entries.length;
        add(name, value, `${name}_${quantity}`);
        const last = entries[entries.length - 1];
        if (entries.length > before && last) last.key = `${last.key}_${quantity}`;
      }
    }

    for (const node of asList(resources['string-array'])) {
      if (!isNode(node)) continue;
      const name = attr(node, 'name') || '(no name)';
      const items = asList(node.item).map((item, index) => {
        const value = elementText(item, warnings, `${name}[${index}]`);
        add(`${name}.${index}`, value, `${name}[${index}]`);
        return value;
      });
      warn(
        warnings,
        'string_array',
        `String array ${name} is stored as ${name}.0, ${name}.1, …: ${snippet(items)}`,
        name,
      );
    }

    for (const key of Object.keys(resources)) {
      if (
        key.startsWith('@_') ||
        key === '#text' ||
        key === 'string' ||
        key === 'plurals' ||
        key === 'string-array'
      ) {
        continue;
      }
      warn(
        warnings,
        'unsupported_tag',
        `Tag <${key}> is not imported: ${snippet(resources[key])}`,
        key,
      );
    }

    return { entries, warnings };
  },
  serialize(entries, options) {
    return serializeAndroid(entries, options);
  },
};

function resourceName(entry: FormatEntry): string {
  const namespace = entry.namespace || DEFAULT_NAMESPACE;
  return namespace === DEFAULT_NAMESPACE ? entry.key : `${namespace}:${entry.key}`;
}

function serializeAndroid(
  entries: readonly FormatEntry[],
  options?: FormatOptions,
): {
  output: string;
  warnings: FormatWarning[];
} {
  const warnings: FormatWarning[] = [];
  const kept = dedupeEntries(forSingleLanguage(entries, options?.language, warnings), warnings);
  const lines: string[] = [];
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
      lines.push(
        `  <string name="${escapeXml(resourceName(item.entry))}">${escapeAndroid(item.entry.value)}</string>`,
      );
      continue;
    }
    const sample = Object.values(item.forms).find(Boolean);
    if (!sample) continue;
    const name = resourceName({ ...sample, key: item.base });
    const items = (['zero', 'one', 'two', 'few', 'many', 'other'] as PluralCategory[])
      .filter((category) => item.forms[category])
      .map((category) => {
        const form = item.forms[category]!;
        noteDroppedSource(form, warnings, `${item.namespace}:${item.base}_${category}`);
        noteDroppedComment(form, warnings, `${item.namespace}:${item.base}_${category}`);
        return `    <item quantity="${category}">${escapeAndroid(form.value)}</item>`;
      });
    lines.push(`  <plurals name="${escapeXml(name)}">\n${items.join('\n')}\n  </plurals>`);
  }
  return {
    output: `<?xml version="1.0" encoding="UTF-8"?>\n<resources>\n${lines.join('\n')}\n</resources>\n`,
    warnings,
  };
}
