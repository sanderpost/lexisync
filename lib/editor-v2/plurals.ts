/**
 * Editor v2 plurals (ED-14): i18next suffix keys (decision 1).
 *
 * Keys `base_zero|_one|_two|_few|_many|_other` (and `base_ordinal_*`) in one
 * namespace form a plural group. The group is shown as one key block; each
 * language row gets tabs for the CLDR categories that language needs
 * (Intl.PluralRules). Nothing is stored: groups derive from identifiers and
 * the CDN keeps plain suffixed keys (1.x compatible).
 */

export const PLURAL_CATEGORIES = ['zero', 'one', 'two', 'few', 'many', 'other'] as const;
export type PluralCategory = (typeof PLURAL_CATEGORIES)[number];

const SUFFIX = /^(.+?)_(ordinal_)?(zero|one|two|few|many|other)$/;

export type PluralId = { base: string; ordinal: boolean; category: PluralCategory };

/** `cart.items_one` → { base: 'cart.items', ordinal: false, category: 'one' }. */
export function parsePluralId(identifier: string): PluralId | null {
  const m = SUFFIX.exec(identifier);
  if (!m) return null;
  return { base: m[1], ordinal: !!m[2], category: m[3] as PluralCategory };
}

export function pluralIdentifier(base: string, ordinal: boolean, category: PluralCategory) {
  return `${base}_${ordinal ? 'ordinal_' : ''}${category}`;
}

function byCanon(a: PluralCategory, b: PluralCategory) {
  return PLURAL_CATEGORIES.indexOf(a) - PLURAL_CATEGORIES.indexOf(b);
}

const RULES = new Map<string, Intl.PluralRules>();
function rules(lng: string, ordinal: boolean): Intl.PluralRules {
  const id = `${lng}|${ordinal ? 'o' : 'c'}`;
  let r = RULES.get(id);
  if (!r) {
    try {
      r = new Intl.PluralRules(lng, { type: ordinal ? 'ordinal' : 'cardinal' });
    } catch {
      r = new Intl.PluralRules('en', { type: ordinal ? 'ordinal' : 'cardinal' });
    }
    RULES.set(id, r);
  }
  return r;
}

/** The categories a language needs, in canonical order (pl: one few many other). */
export function requiredCategories(lng: string, ordinal = false): PluralCategory[] {
  return (rules(lng, ordinal).resolvedOptions().pluralCategories as PluralCategory[])
    .slice()
    .sort(byCanon);
}

/** The category i18next picks for a count (an existing `_zero` wins for 0). */
export function categoryFor(
  lng: string,
  count: number,
  ordinal = false,
  hasZero = false,
): PluralCategory {
  if (count === 0 && hasZero && !ordinal) return 'zero';
  return rules(lng, ordinal).select(count) as PluralCategory;
}

export const PREVIEW_COUNTS = [0, 1, 2, 5, 21];

/** Preview lines: the form for each sample count with {{count}} filled in. */
export function pluralPreview(
  lng: string,
  forms: Partial<Record<PluralCategory, string>>,
  ordinal = false,
): { count: number; category: PluralCategory; text: string }[] {
  const hasZero = !!forms.zero;
  return PREVIEW_COUNTS.map((count) => {
    const category = categoryFor(lng, count, ordinal, hasZero);
    const text = (forms[category] ?? '').replace(/\{\{\s*count\s*\}\}/g, String(count));
    return { count, category, text };
  });
}

type KeyLike = {
  id: string;
  identifier: string;
  namespace: string;
  translations: Record<string, string>;
  meta: Record<string, object>;
};

export type PluralGroup<K extends KeyLike> = {
  id: string;
  namespace: string;
  base: string;
  ordinal: boolean;
  forms: Partial<Record<PluralCategory, K>>;
};

export function pluralGroupId(namespace: string, base: string, ordinal: boolean) {
  return `pl:${namespace}:${base}${ordinal ? ':ordinal' : ''}`;
}

/**
 * Groups suffix keys. A group needs two or more forms, or an `_other`
 * form; a lone `x_one` stays a plain key.
 */
export function findPluralGroups<K extends KeyLike>(keys: K[]): Map<string, PluralGroup<K>> {
  const all = new Map<string, PluralGroup<K>>();
  for (const k of keys) {
    const p = parsePluralId(k.identifier);
    if (!p) continue;
    const id = pluralGroupId(k.namespace, p.base, p.ordinal);
    let g = all.get(id);
    if (!g) {
      g = { id, namespace: k.namespace, base: p.base, ordinal: p.ordinal, forms: {} };
      all.set(id, g);
    }
    g.forms[p.category] = k;
  }
  for (const [id, g] of all) {
    if (Object.keys(g.forms).length < 2 && !g.forms.other) all.delete(id);
  }
  return all;
}

/**
 * Tabs for one language: exactly the categories it needs. An existing
 * `_zero` form is shown too (i18next uses it for count 0 in any language).
 */
export function tabsFor<K extends KeyLike>(group: PluralGroup<K>, lng: string): PluralCategory[] {
  const tabs = requiredCategories(lng, group.ordinal);
  return group.forms.zero && !group.ordinal && !tabs.includes('zero') ? ['zero', ...tabs] : tabs;
}

export type PluralView<K extends KeyLike> = {
  group: PluralGroup<K>;
  /** Tabs per language (the required categories; plus an existing _zero). */
  tabs: Record<string, PluralCategory[]>;
  required: Record<string, PluralCategory[]>;
  /** Active tab per language. */
  active: Record<string, PluralCategory>;
  /** The key a row edits per language; a missing form is a new key (`isNew`). */
  formFor: Record<string, K & { isNew?: boolean }>;
  /** Source text to compare with, per language (same category, else other). */
  sourceFor: Record<string, string>;
};

export type ViewKey<K extends KeyLike> = K & { plural?: PluralView<K> };

/**
 * Replaces each plural group by one view key (at the position of its first
 * form) whose translations/meta per language are those of the active tab.
 * `tabs` maps `groupId|lang` → the chosen category.
 */
export function projectPlurals<K extends KeyLike>(
  keys: K[],
  opts: { languages: string[]; source: string; tabs: Record<string, PluralCategory> },
): ViewKey<K>[] {
  const groups = findPluralGroups(keys);
  if (!groups.size) return keys;
  const memberOf = new Map<string, PluralGroup<K>>();
  for (const g of groups.values()) for (const k of Object.values(g.forms)) memberOf.set(k!.id, g);
  const out: ViewKey<K>[] = [];
  const done = new Set<string>();
  for (const k of keys) {
    const g = memberOf.get(k.id);
    if (!g) {
      out.push(k);
      continue;
    }
    if (done.has(g.id)) continue;
    done.add(g.id);
    out.push(viewKey(g, opts));
  }
  return out;
}

function viewKey<K extends KeyLike>(
  g: PluralGroup<K>,
  opts: { languages: string[]; source: string; tabs: Record<string, PluralCategory> },
): ViewKey<K> {
  const first = g.forms.other ?? (Object.values(g.forms)[0] as K);
  const view: PluralView<K> = {
    group: g,
    tabs: {},
    required: {},
    active: {},
    formFor: {},
    sourceFor: {},
  };
  const translations: Record<string, string> = {};
  const meta: Record<string, object> = {};
  const langs = [...new Set([opts.source, ...opts.languages])];
  for (const lng of langs) {
    const tabs = tabsFor(g, lng);
    const chosen = opts.tabs[`${g.id}|${lng}`];
    const active = chosen && tabs.includes(chosen) ? chosen : tabs[0];
    view.tabs[lng] = tabs;
    view.required[lng] = requiredCategories(lng, g.ordinal);
    view.active[lng] = active;
    const form = g.forms[active];
    view.formFor[lng] =
      form ??
      ({
        ...first,
        id: `new:${g.namespace}:${pluralIdentifier(g.base, g.ordinal, active)}`,
        identifier: pluralIdentifier(g.base, g.ordinal, active),
        translations: {},
        meta: {},
        isNew: true,
      } as K & { isNew: boolean });
    if (form?.translations[lng] !== undefined) translations[lng] = form.translations[lng];
    if (form?.meta[lng]) meta[lng] = form.meta[lng];
    const src = (g.forms[active] ?? g.forms.other)?.translations[opts.source];
    if (src !== undefined) view.sourceFor[lng] = src;
  }
  return {
    ...first,
    id: g.id,
    identifier: g.base,
    translations,
    meta,
    plural: view,
  };
}

/** The real key behind a (view) key for one language. */
export function resolveForm<K extends KeyLike>(
  key: ViewKey<K>,
  lng: string,
): K & { isNew?: boolean } {
  return key.plural ? key.plural.formFor[lng] : key;
}

/** Real key ids of a view key (all existing forms; the key itself otherwise). */
export function realIds<K extends KeyLike>(key: ViewKey<K>): string[] {
  return key.plural ? Object.values(key.plural.group.forms).map((k) => k!.id) : [key.id];
}

/** Values of every form in one language (for the preview). */
export function formValues<K extends KeyLike>(
  view: PluralView<K>,
  lng: string,
): Partial<Record<PluralCategory, string>> {
  const out: Partial<Record<PluralCategory, string>> = {};
  for (const [c, k] of Object.entries(view.group.forms))
    out[c as PluralCategory] = k!.translations[lng];
  return out;
}

/** The next/previous tab (wraps). */
export function stepTab(tabs: PluralCategory[], current: PluralCategory, dir: 1 | -1) {
  const i = tabs.indexOf(current);
  return tabs[(i + dir + tabs.length) % tabs.length];
}

/**
 * Progress units for one language (ED-14): a plural group counts as one
 * unit, translated (or reviewed) only when every required category has a
 * translated (reviewed) form. `done` holds the ids of member keys that count.
 */
export function pluralUnits(
  groups: Iterable<PluralGroup<KeyLike>>,
  lng: string,
  done: ReadonlySet<string>,
): { members: number; doneMembers: number; groups: number; doneGroups: number } {
  let members = 0;
  let doneMembers = 0;
  let count = 0;
  let doneGroups = 0;
  for (const g of groups) {
    count++;
    const forms = Object.values(g.forms);
    members += forms.length;
    doneMembers += forms.filter((k) => done.has(k!.id)).length;
    if (requiredCategories(lng, g.ordinal).every((c) => g.forms[c] && done.has(g.forms[c]!.id))) {
      doneGroups++;
    }
  }
  return { members, doneMembers, groups: count, doneGroups };
}

export type PluralIndex = {
  /** Real form id → view (group) id. */
  toView: Map<string, string>;
  /** View (group) id → real form ids. */
  toReal: Map<string, string[]>;
};

export function pluralIndex<K extends KeyLike>(viewKeys: ViewKey<K>[]): PluralIndex {
  const toView = new Map<string, string>();
  const toReal = new Map<string, string[]>();
  for (const v of viewKeys) {
    if (!v.plural) continue;
    const ids = realIds(v);
    toReal.set(v.id, ids);
    for (const id of ids) toView.set(id, v.id);
  }
  return { toView, toReal };
}

/** Selection pair ids (`keyId|lang`) with form ids mapped to their group, deduplicated. */
export function viewPairIds(ids: string[], index: PluralIndex): string[] {
  const out = new Set<string>();
  for (const id of ids) {
    const at = id.lastIndexOf('|');
    const keyId = id.slice(0, at);
    out.add(`${index.toView.get(keyId) ?? keyId}${id.slice(at)}`);
  }
  return [...out];
}

/** Bulk pairs: a group pair becomes one pair per existing form. */
export function expandPairs(
  pairs: { keyId: string; lang: string }[],
  index: PluralIndex,
): { keyId: string; lang: string }[] {
  return pairs.flatMap((p) =>
    (index.toReal.get(p.keyId) ?? [p.keyId]).map((keyId) => ({ keyId, lang: p.lang })),
  );
}
