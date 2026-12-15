import type { FormatEntry, FormatWarning } from './types';
import { snippet, warn } from './util';

/** CLDR categories, in the order i18next suffixes use. */
export const PLURAL_CATEGORIES = ['zero', 'one', 'two', 'few', 'many', 'other'] as const;
export type PluralCategory = (typeof PLURAL_CATEGORIES)[number];

const SUFFIX = /^(.+?)_(ordinal_)?(zero|one|two|few|many|other)$/;

export function isPluralCategory(value: string): value is PluralCategory {
  return (PLURAL_CATEGORIES as readonly string[]).includes(value);
}

/** `cart.items_one` → base `cart.items`. A lone suffix with no base is not a plural. */
export function splitPluralKey(
  key: string,
): { base: string; ordinal: boolean; category: PluralCategory } | null {
  const match = SUFFIX.exec(key);
  if (!match) return null;
  return { base: match[1], ordinal: Boolean(match[2]), category: match[3] as PluralCategory };
}

export function pluralKey(base: string, category: PluralCategory): string {
  return `${base}_${category}`;
}

const RULES = new Map<string, Intl.PluralRules>();

export function categoriesFor(language: string): PluralCategory[] {
  const tag = language || 'en';
  let rules = RULES.get(tag);
  if (!rules) {
    try {
      rules = new Intl.PluralRules(tag);
    } catch {
      rules = new Intl.PluralRules('en');
    }
    RULES.set(tag, rules);
  }
  const have = new Set(rules.resolvedOptions().pluralCategories);
  return PLURAL_CATEGORIES.filter((category) => have.has(category));
}

function rulesFor(language: string): Intl.PluralRules {
  const tag = language || 'en';
  let rules = RULES.get(tag);
  if (!rules) {
    categoriesFor(tag);
    rules = RULES.get(tag)!;
  }
  return rules;
}

type Tok =
  { t: 'num'; v: number } | { t: 'n' } | { t: 'op'; v: string } | { t: 'lp' } | { t: 'rp' };

function tokenize(expr: string): Tok[] | null {
  if (expr.length === 0 || expr.length > 500) return null;
  const out: Tok[] = [];
  let i = 0;
  while (i < expr.length) {
    const c = expr[i];
    if (c === ' ' || c === '\t' || c === '\n') {
      i += 1;
      continue;
    }
    if (c === 'n' && !/[A-Za-z0-9_]/.test(expr[i + 1] ?? '')) {
      out.push({ t: 'n' });
      i += 1;
      continue;
    }
    if (c >= '0' && c <= '9') {
      let j = i + 1;
      while ((expr[j] ?? '') >= '0' && (expr[j] ?? '') <= '9') j += 1;
      out.push({ t: 'num', v: Number(expr.slice(i, j)) });
      i = j;
      continue;
    }
    const two = expr.slice(i, i + 2);
    if (
      two === '==' ||
      two === '!=' ||
      two === '<=' ||
      two === '>=' ||
      two === '&&' ||
      two === '||'
    ) {
      out.push({ t: 'op', v: two });
      i += 2;
      continue;
    }
    if ('+-*/%<>!?:()'.includes(c)) {
      if (c === '(') out.push({ t: 'lp' });
      else if (c === ')') out.push({ t: 'rp' });
      else out.push({ t: 'op', v: c });
      i += 1;
      continue;
    }
    return null;
  }
  return out;
}

function applyOp(op: string, left: number, right: number): number | null {
  switch (op) {
    case '*':
      return left * right;
    case '/':
      return right === 0 ? null : Math.trunc(left / right);
    case '%':
      return right === 0 ? null : left % right;
    case '+':
      return left + right;
    case '-':
      return left - right;
    case '<':
      return left < right ? 1 : 0;
    case '<=':
      return left <= right ? 1 : 0;
    case '>':
      return left > right ? 1 : 0;
    case '>=':
      return left >= right ? 1 : 0;
    case '==':
      return left === right ? 1 : 0;
    case '!=':
      return left !== right ? 1 : 0;
    case '&&':
      return left && right ? 1 : 0;
    case '||':
      return left || right ? 1 : 0;
    default:
      return null;
  }
}

/** Gettext `plural=` expression. Null when the expression is not safe to run. */
export function evalPluralFormula(expression: string, n: number): number | null {
  const toks = tokenize(expression);
  if (!toks) return null;
  let i = 0;
  let depth = 0;

  function peek(): Tok | undefined {
    return toks![i];
  }
  function eatOp(op: string): boolean {
    const tok = peek();
    if (tok && tok.t === 'op' && tok.v === op) {
      i += 1;
      return true;
    }
    return false;
  }
  function parseBinary(ops: readonly string[], next: () => number | null): number | null {
    let left = next();
    if (left === null) return null;
    for (;;) {
      const tok = peek();
      if (!tok || tok.t !== 'op' || !ops.includes(tok.v)) break;
      i += 1;
      const right = next();
      if (right === null) return null;
      const value = applyOp(tok.v, left, right);
      if (value === null) return null;
      left = value;
    }
    return left;
  }
  function parseExpr(): number | null {
    return parseTernary();
  }
  function parseTernary(): number | null {
    const cond = parseOr();
    if (cond === null) return null;
    if (!eatOp('?')) return cond;
    const yes = parseExpr();
    if (yes === null || !eatOp(':')) return null;
    const no = parseTernary();
    if (no === null) return null;
    return cond ? yes : no;
  }
  function parseOr(): number | null {
    return parseBinary(['||'], parseAnd);
  }
  function parseAnd(): number | null {
    return parseBinary(['&&'], parseEq);
  }
  function parseEq(): number | null {
    return parseBinary(['==', '!='], parseRel);
  }
  function parseRel(): number | null {
    return parseBinary(['<', '<=', '>', '>='], parseAdd);
  }
  function parseAdd(): number | null {
    return parseBinary(['+', '-'], parseMul);
  }
  function parseMul(): number | null {
    return parseBinary(['*', '/', '%'], parseUnary);
  }
  function parseUnary(): number | null {
    if (eatOp('!')) {
      const value = parseUnary();
      return value === null ? null : value ? 0 : 1;
    }
    if (eatOp('+')) return parseUnary();
    if (eatOp('-')) {
      const value = parseUnary();
      return value === null ? null : -value;
    }
    return parsePrimary();
  }
  function parsePrimary(): number | null {
    if (depth > 40) return null;
    const tok = peek();
    if (!tok) return null;
    if (tok.t === 'num') {
      i += 1;
      return tok.v;
    }
    if (tok.t === 'n') {
      i += 1;
      return n;
    }
    if (tok.t === 'lp') {
      i += 1;
      depth += 1;
      const value = parseExpr();
      depth -= 1;
      if (value === null || peek()?.t !== 'rp') return null;
      i += 1;
      return value;
    }
    return null;
  }

  const value = parseExpr();
  if (value === null || i !== toks.length || !Number.isFinite(value)) return null;
  return value;
}

export type PluralIndexMap = {
  /** msgstr index → category. Holes are indexes the formula never produced. */
  order: (PluralCategory | undefined)[];
  /** CLDR categories that share a gettext index with another category. */
  collapsed: { index: number; kept: PluralCategory; also: PluralCategory; n: number }[];
};

/**
 * Which CLDR category each gettext index holds for integer n.
 * The smallest n wins when several categories share an index (French `many`
 * shares the general plural with `other`).
 */
export function pluralIndexMap(language: string, formula: string): PluralIndexMap | null {
  const rules = rulesFor(language);
  const order: (PluralCategory | undefined)[] = [];
  const collapsed: PluralIndexMap['collapsed'] = [];
  const seenAlso = new Set<string>();
  const samples: number[] = [];
  for (let n = 0; n <= 200; n += 1) samples.push(n);
  samples.push(1_000_000);

  for (const n of samples) {
    const index = evalPluralFormula(formula, n);
    if (index === null || !Number.isInteger(index) || index < 0 || index > 50) return null;
    const category = rules.select(n) as PluralCategory;
    const current = order[index];
    if (!current) {
      order[index] = category;
      continue;
    }
    if (current !== category) {
      const id = `${index}:${category}`;
      if (!seenAlso.has(id)) {
        seenAlso.add(id);
        collapsed.push({ index, kept: current, also: category, n });
      }
    }
  }
  return { order, collapsed };
}

export function pushCollapsedWarnings(warnings: FormatWarning[], map: PluralIndexMap) {
  for (const row of map.collapsed) {
    warn(
      warnings,
      'plural_category_collapsed',
      `Gettext plural index ${row.index} is ${row.kept}; ${row.also} (n=${row.n}) shares that form and has no string of its own.`,
    );
  }
}

export type OrderedItem =
  | { type: 'entry'; entry: FormatEntry }
  | {
      type: 'plural';
      namespace: string;
      base: string;
      forms: Partial<Record<PluralCategory, FormatEntry>>;
    };

/**
 * Cardinal plurals become one group when there are two forms, or an `_other`
 * form (a lone `x_one` stays a plain key). Ordinal suffixes stay plain keys:
 * gettext and Android have no ordinal slot, and the suffix is already on the key.
 */
export function orderEntries(entries: readonly FormatEntry[]): OrderedItem[] {
  const groups = new Map<
    string,
    { base: string; namespace: string; forms: Partial<Record<PluralCategory, FormatEntry>> }
  >();
  for (const entry of entries) {
    const plural = splitPluralKey(entry.key);
    if (!plural || plural.ordinal) continue;
    const id = `${entry.namespace}\0${plural.base}`;
    let group = groups.get(id);
    if (!group) {
      group = { base: plural.base, namespace: entry.namespace, forms: {} };
      groups.set(id, group);
    }
    group.forms[plural.category] = entry;
  }
  const grouped = new Set<string>();
  for (const [id, group] of groups) {
    const count = Object.keys(group.forms).length;
    if (count >= 2 || group.forms.other) grouped.add(id);
  }

  const emitted = new Set<string>();
  const out: OrderedItem[] = [];
  for (const entry of entries) {
    const plural = splitPluralKey(entry.key);
    const id = plural && !plural.ordinal ? `${entry.namespace}\0${plural.base}` : '';
    if (!id || !grouped.has(id)) {
      out.push({ type: 'entry', entry });
      continue;
    }
    if (emitted.has(id)) continue;
    emitted.add(id);
    out.push({ type: 'plural', ...groups.get(id)! });
  }
  return out;
}

export function pluralComment(
  forms: Partial<Record<PluralCategory, FormatEntry>>,
  warnings: FormatWarning[],
  path: string,
): string | undefined {
  let comment: string | undefined;
  for (const category of PLURAL_CATEGORIES) {
    const text = forms[category]?.comment;
    if (!text) continue;
    if (comment === undefined) comment = text;
    else if (text !== comment) {
      warn(
        warnings,
        'comment_mismatch',
        `Comment on ${path}_${category} differs and is not written on the plural: ${snippet(text)}`,
        `${path}_${category}`,
      );
    }
  }
  return comment;
}
