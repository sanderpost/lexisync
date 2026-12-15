import {
  DEFAULT_NAMESPACE,
  FormatParseError,
  type FormatEntry,
  type FormatOptions,
  type FormatWarning,
  type ParseResult,
} from './types';
import {
  dedupeEntries,
  forSingleLanguage,
  isPlainObject,
  isUnsafeKey,
  noteDroppedComment,
  noteDroppedSource,
  snippet,
  warn,
} from './util';

function store(entries: FormatEntry[], namespace: string, key: string, value: string) {
  if (!key) return;
  entries.push({ namespace, key, value });
}

function walk(
  node: unknown,
  namespace: string,
  keyPath: string,
  warnings: FormatWarning[],
  entries: FormatEntry[],
  seen: Set<object>,
) {
  const path = keyPath || namespace;

  if (typeof node === 'string') {
    if (!keyPath) {
      warn(warnings, 'empty_key', `A string at the root has no key: ${snippet(node)}`, path);
      return;
    }
    store(entries, namespace, keyPath, node);
    return;
  }

  if (typeof node === 'number' || typeof node === 'boolean') {
    warn(
      warnings,
      'scalar_coerced',
      `Value at ${path} is ${typeof node}, stored as text: ${snippet(node)}`,
      path,
    );
    if (keyPath) store(entries, namespace, keyPath, String(node));
    return;
  }

  if (node === null) {
    warn(warnings, 'null_value', `Value at ${path} is null, stored as an empty string.`, path);
    if (keyPath) store(entries, namespace, keyPath, '');
    return;
  }

  if (node instanceof Date) {
    const text = Number.isNaN(node.getTime()) ? String(node) : node.toISOString();
    warn(warnings, 'unsupported_type', `Date at ${path} is stored as text: ${text}`, path);
    if (keyPath) store(entries, namespace, keyPath, text);
    return;
  }

  if (ArrayBuffer.isView(node)) {
    const bytes = Buffer.from(node.buffer, node.byteOffset, node.byteLength);
    const text = bytes.toString('base64');
    warn(warnings, 'binary_value', `Binary at ${path} is stored as base64: ${snippet(text)}`, path);
    if (keyPath) store(entries, namespace, keyPath, text);
    return;
  }

  if (Array.isArray(node)) {
    warn(
      warnings,
      'unsupported_value',
      `Array at ${path} is not a translation: ${snippet(node)}`,
      path,
    );
    return;
  }

  if (isPlainObject(node)) {
    if (seen.has(node)) {
      warn(warnings, 'circular_value', `Circular value at ${path} was skipped.`, path);
      return;
    }
    seen.add(node);
    const keys = Object.keys(node);
    if (keys.length === 0 && keyPath) {
      warn(warnings, 'empty_object', `Empty object at ${path} has no strings.`, path);
      return;
    }
    for (const key of keys) {
      if (isUnsafeKey(key)) {
        warn(
          warnings,
          'unsafe_key',
          `Key ${key} at ${path} was not imported: ${snippet(node[key])}`,
          path,
        );
        continue;
      }
      const next = keyPath ? `${keyPath}.${key}` : key;
      walk(node[key], namespace, next, warnings, entries, seen);
    }
    return;
  }

  warn(
    warnings,
    'unsupported_type',
    `Value at ${path} (${typeof node}) is not a translation: ${snippet(node)}`,
    path,
  );
}

/**
 * Nested document.
 * When every root value is an object, each root key is a namespace.
 * Otherwise the file is one namespace (`options.namespace` or `default`).
 */
export function parseNested(value: unknown, format: string, options?: FormatOptions): ParseResult {
  if (!isPlainObject(value)) {
    throw new FormatParseError(format, 'The document must be an object of translations.');
  }
  const warnings: FormatWarning[] = [];
  const entries: FormatEntry[] = [];
  const keys = Object.keys(value);
  const allNamespaces = keys.length > 0 && keys.every((key) => isPlainObject(value[key]));
  if (allNamespaces) {
    for (const namespace of keys) {
      if (isUnsafeKey(namespace)) {
        warn(
          warnings,
          'unsafe_key',
          `Namespace ${namespace} was not imported: ${snippet(value[namespace])}`,
          namespace,
        );
        continue;
      }
      walk(value[namespace], namespace, '', warnings, entries, new Set());
    }
  } else {
    const namespace = options?.namespace || DEFAULT_NAMESPACE;
    const mixed =
      keys.some((key) => isPlainObject(value[key])) &&
      keys.some((key) => !isPlainObject(value[key]));
    if (mixed) {
      warn(
        warnings,
        'mixed_root',
        'The root mixes strings and objects. It is read as one namespace, and objects become dotted keys.',
      );
    }
    walk(value, namespace, '', warnings, entries, new Set());
  }
  return { entries, warnings };
}

function put(
  root: Record<string, unknown>,
  namespace: string,
  key: string,
  value: string,
  warnings: FormatWarning[],
) {
  const parts = key.split('.');
  if (parts.some((part) => part === '')) {
    warn(
      warnings,
      'empty_key',
      `Key ${namespace}:${key} has an empty segment: ${snippet(value)}`,
      `${namespace}:${key}`,
    );
    return;
  }
  if (isUnsafeKey(namespace) || parts.some((part) => isUnsafeKey(part))) {
    warn(
      warnings,
      'unsafe_key',
      `Key ${namespace}:${key} was not written: ${snippet(value)}`,
      `${namespace}:${key}`,
    );
    return;
  }
  let node: Record<string, unknown>;
  const existingNs = root[namespace];
  if (isPlainObject(existingNs)) node = existingNs;
  else {
    node = Object.create(null);
    root[namespace] = node;
  }
  for (let i = 0; i < parts.length - 1; i += 1) {
    const part = parts[i];
    const current = node[part];
    if (typeof current === 'string') {
      warn(
        warnings,
        'key_conflict',
        `String at ${namespace}:${parts.slice(0, i + 1).join('.')} (${snippet(current)}) was replaced so ${key} can be nested.`,
        `${namespace}:${key}`,
      );
      node[part] = Object.create(null);
    } else if (!isPlainObject(current)) {
      node[part] = Object.create(null);
    }
    node = node[part] as Record<string, unknown>;
  }
  const leaf = parts[parts.length - 1];
  const existing = node[leaf];
  if (isPlainObject(existing)) {
    warn(
      warnings,
      'key_conflict',
      `Could not store ${namespace}:${key} because that path holds nested keys: ${snippet(value)}`,
      `${namespace}:${key}`,
    );
    return;
  }
  node[leaf] = value;
}

export function nestedTree(
  entries: readonly FormatEntry[],
  warnings: FormatWarning[],
  options?: FormatOptions,
): Record<string, unknown> {
  const kept = dedupeEntries(forSingleLanguage(entries, options?.language, warnings), warnings);
  const root: Record<string, unknown> = Object.create(null);
  for (const entry of kept) {
    const path = `${entry.namespace || DEFAULT_NAMESPACE}:${entry.key}`;
    noteDroppedSource(entry, warnings, path);
    noteDroppedComment(entry, warnings, path);
    const namespace = entry.namespace || DEFAULT_NAMESPACE;
    put(root, namespace, entry.key, entry.value, warnings);
  }
  return root;
}

export function plainTree(value: unknown): unknown {
  if (!isPlainObject(value)) return value;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) out[key] = plainTree(value[key]);
  return out;
}
