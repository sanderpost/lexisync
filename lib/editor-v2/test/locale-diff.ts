/** Helpers for the ED-28 locale-completeness tests (not part of the app). */

export type Copy = { [k: string]: string | Copy };

/** `{ a: { b: 'x' } }` → `{ 'a.b': 'x' }`. */
export function flattenCopy(o: Copy, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'string') out[`${prefix}${k}`] = v;
    else Object.assign(out, flattenCopy(v, `${prefix}${k}.`));
  }
  return out;
}

/** The `{{variables}}` of a message, sorted. */
export function vars(s: string): string[] {
  return [...new Set([...s.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map((m) => m[1]))].sort();
}

/**
 * Everything wrong between a reference locale and another one: keys missing,
 * keys that should not exist, empty values and different `{{variables}}`.
 */
export function diffLocales(
  reference: Record<string, string>,
  other: Record<string, string>,
  name = 'locale',
): string[] {
  const problems: string[] = [];
  for (const k of Object.keys(reference)) {
    if (!(k in other)) problems.push(`${name}: missing key "${k}"`);
  }
  for (const k of Object.keys(other)) {
    if (!(k in reference)) problems.push(`${name}: unknown key "${k}"`);
  }
  for (const [k, v] of Object.entries(other)) {
    if (!v.trim()) problems.push(`${name}: empty value for "${k}"`);
    const ref = reference[k];
    if (ref !== undefined && vars(ref).join() !== vars(v).join()) {
      problems.push(`${name}: "${k}" uses {{${vars(v)}}} but the reference uses {{${vars(ref)}}}`);
    }
  }
  return problems;
}
