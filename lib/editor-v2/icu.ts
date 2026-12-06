/**
 * Editor v2 ICU support (ED-15, decision 1: ICU is only highlighted and
 * validated, never required). Splits a value into plain text and ICU
 * structure tokens (`{n, plural,`, `one {`, `}`, `#`) for highlighting, and
 * checks an ICU plural against the categories the row language needs.
 */
import { requiredCategories } from './plurals';

export type IcuSegment = { text: string; icu: boolean };
type Kind = 'plural' | 'select' | 'selectordinal';
type Token =
  | { t: 'text'; text: string }
  | { t: 'head'; text: string; kind: Kind }
  | { t: 'sel'; text: string; name: string; block: Kind }
  | { t: 'close'; text: string }
  | { t: 'hash'; text: string };

const HEAD = /\{\s*[\w.]+\s*,\s*(plural|select|selectordinal)\s*,(\s*offset:\d+)?/y;
const SELECTOR = /\s*(=\d+|[\w-]+)\s*\{/y;

export function hasIcu(s: string): boolean {
  return /\{\s*[\w.]+\s*,\s*(plural|select|selectordinal)\s*,/.test(s);
}

function tokens(text: string): Token[] {
  const out: Token[] = [];
  // Open blocks: an ICU block (expects selectors), a branch message, or a plain brace.
  const stack: ({ b: 'icu'; kind: Kind } | { b: 'branch' } | { b: 'brace' })[] = [];
  let i = 0;
  while (i < text.length) {
    const top = stack[stack.length - 1];
    const c = text[i];
    if (top?.b === 'icu') {
      SELECTOR.lastIndex = i;
      const m = SELECTOR.exec(text);
      if (m) {
        out.push({ t: 'sel', text: m[0], name: m[1], block: top.kind });
        stack.push({ b: 'branch' });
        i += m[0].length;
        continue;
      }
      if (c === '}') {
        out.push({ t: 'close', text: c });
        stack.pop();
      } else out.push({ t: 'text', text: c });
      i++;
      continue;
    }
    if (c === '{') {
      HEAD.lastIndex = i;
      const m = HEAD.exec(text);
      if (m) {
        out.push({ t: 'head', text: m[0], kind: m[1] as Kind });
        stack.push({ b: 'icu', kind: m[1] as Kind });
        i += m[0].length;
        continue;
      }
      stack.push({ b: 'brace' });
      out.push({ t: 'text', text: c });
    } else if (c === '}') {
      out.push(top?.b === 'branch' ? { t: 'close', text: c } : { t: 'text', text: c });
      stack.pop();
    } else if (c === '#' && stack.some((f) => f.b === 'branch')) {
      out.push({ t: 'hash', text: c });
    } else out.push({ t: 'text', text: c });
    i++;
  }
  return out;
}

/** Plain text and ICU structure, adjacent parts merged. */
export function icuSegments(text: string): IcuSegment[] {
  const out: IcuSegment[] = [];
  for (const tk of tokens(text)) {
    const icu = tk.t !== 'text';
    const last = out[out.length - 1];
    if (last && last.icu === icu) last.text += tk.text;
    else out.push({ text: tk.text, icu });
  }
  return out;
}

/** Required CLDR categories missing from the ICU plural(s) in this language. */
export function icuMissingCategories(value: string, lng: string): string[] {
  const used = new Set<string>();
  let plural = false;
  for (const tk of tokens(value)) {
    if (tk.t === 'head' && tk.kind === 'plural') plural = true;
    if (tk.t === 'sel' && tk.block === 'plural') used.add(tk.name);
  }
  if (!plural) return [];
  return requiredCategories(lng).filter((c) => !used.has(c));
}
