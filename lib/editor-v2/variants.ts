/**
 * Editor v2 context/gender variants (ED-15): i18next context keys
 * `base_male`, `base_female` (also combined with plural suffixes, e.g.
 * `base_male_one`) are shown as variant tabs inside the language row, the
 * same pattern as plurals (ED-14). Nothing is stored; the CDN keeps plain keys.
 *
 * Only known gender contexts are grouped: any `_word` suffix could be a
 * context, and `error` + `error_title` must stay two keys.
 */
import { resolveForm, type PluralCategory, type ViewKey } from './plurals';

export const CONTEXTS = ['male', 'female'] as const;
const CONTEXT_ID = new RegExp(`^(.+)_(${CONTEXTS.join('|')})$`);

type KeyLike = Parameters<typeof resolveForm>[0];

export type VariantView<K extends KeyLike> = {
  base: string;
  /** '' = the base key itself, then the contexts in CONTEXTS order. */
  variants: string[];
  members: Record<string, ViewKey<K>>;
  active: Record<string, string>;
  /** The member a language row shows. */
  memberFor: Record<string, ViewKey<K>>;
};

export type RowKey<K extends KeyLike> = ViewKey<K> & { variant?: VariantView<K> };

export function variantGroupId(namespace: string, base: string) {
  return `vr:${namespace}:${base}`;
}

/** `friend_male` → { base: 'friend', context: 'male' }. */
export function parseContextId(identifier: string): { base: string; context: string } | null {
  const m = CONTEXT_ID.exec(identifier);
  return m ? { base: m[1], context: m[2] } : null;
}

/**
 * Replaces each variant group (base key and/or its gender contexts, each
 * plain or a plural view key) by one row key at the first member's position.
 * `tabs` maps `groupId|lang` → chosen variant.
 */
export function projectVariants<K extends KeyLike>(
  keys: ViewKey<K>[],
  opts: { languages: string[]; source: string; tabs: Record<string, string> },
): RowKey<K>[] {
  const groups = new Map<
    string,
    { ns: string; base: string; members: Record<string, ViewKey<K>> }
  >();
  for (const k of keys) {
    const c = parseContextId(k.identifier);
    if (!c) continue;
    const id = variantGroupId(k.namespace, c.base);
    const g = groups.get(id) ?? { ns: k.namespace, base: c.base, members: {} };
    g.members[c.context] = k;
    groups.set(id, g);
  }
  if (!groups.size) return keys;
  for (const k of keys) {
    const g = groups.get(variantGroupId(k.namespace, k.identifier));
    if (g) g.members[''] = k;
  }
  const memberOf = new Map<string, string>();
  for (const [id, g] of groups) for (const m of Object.values(g.members)) memberOf.set(m.id, id);
  const out: RowKey<K>[] = [];
  const done = new Set<string>();
  for (const k of keys) {
    const id = memberOf.get(k.id);
    if (!id) {
      out.push(k);
      continue;
    }
    if (done.has(id)) continue;
    done.add(id);
    const g = groups.get(id)!;
    const variants = ['', ...CONTEXTS].filter((v) => g.members[v]);
    const view: VariantView<K> = {
      base: g.base,
      variants,
      members: g.members,
      active: {},
      memberFor: {},
    };
    const translations: Record<string, string> = {};
    const meta: Record<string, object> = {};
    for (const lng of [...new Set([opts.source, ...opts.languages])]) {
      const chosen = opts.tabs[`${id}|${lng}`];
      const v = chosen !== undefined && g.members[chosen] ? chosen : variants[0];
      const m = g.members[v];
      view.active[lng] = v;
      view.memberFor[lng] = m;
      if (m.translations[lng] !== undefined) translations[lng] = m.translations[lng];
      if (m.meta[lng]) meta[lng] = m.meta[lng];
    }
    const first = g.members[variants[0]];
    out.push({
      ...first,
      id,
      identifier: g.base,
      translations,
      meta,
      plural: undefined,
      variant: view,
    });
  }
  return out;
}

/** The (plural or plain) view key a language row shows. */
export function rowContent<K extends KeyLike>(key: RowKey<K>, lng: string): ViewKey<K> {
  return key.variant ? key.variant.memberFor[lng] : key;
}

/** The real key a language row edits (plural form inside the active variant). */
export function resolveRow<K extends KeyLike>(key: RowKey<K>, lng: string) {
  return resolveForm(rowContent(key, lng), lng);
}

/** Every real key id behind a row key. */
export function rowRealIds<K extends KeyLike>(key: RowKey<K>): string[] {
  const members = key.variant ? key.variant.variants.map((v) => key.variant!.members[v]) : [key];
  return members.flatMap((m) =>
    m.plural ? Object.values(m.plural.group.forms).map((f) => f!.id) : [m.id],
  );
}

export type KeyIndex = { toView: Map<string, string>; toReal: Map<string, string[]> };

/** Real id ↔ row id for plural and variant groups (selection, bulk, undo). */
export function keyIndex<K extends KeyLike>(rows: RowKey<K>[]): KeyIndex {
  const toView = new Map<string, string>();
  const toReal = new Map<string, string[]>();
  for (const r of rows) {
    if (!r.plural && !r.variant) continue;
    const ids = rowRealIds(r);
    toReal.set(r.id, ids);
    for (const id of ids) toView.set(id, r.id);
  }
  return { toView, toReal };
}

export type FlatTab = {
  variant: string | null;
  pluralId: string | null;
  cat: PluralCategory | null;
};

/** Variant × plural tabs of one row, in order (Alt+Left/Right walks these). */
export function flatTabs<K extends KeyLike>(key: RowKey<K>, lng: string): FlatTab[] {
  const variants: (string | null)[] = key.variant ? key.variant.variants : [null];
  return variants.flatMap((v): FlatTab[] => {
    const m = v === null ? key : key.variant!.members[v];
    return m.plural
      ? m.plural.tabs[lng].map((cat) => ({ variant: v, pluralId: m.id, cat }))
      : [{ variant: v, pluralId: null, cat: null }];
  });
}

/** The next/previous flat tab (wraps); null when the row has one tab. */
export function stepFlat<K extends KeyLike>(key: RowKey<K>, lng: string, dir: 1 | -1) {
  const tabs = flatTabs(key, lng);
  if (tabs.length < 2) return null;
  const v = key.variant ? key.variant.active[lng] : null;
  const m = rowContent(key, lng);
  const cat = m.plural ? m.plural.active[lng] : null;
  const i = tabs.findIndex((t) => t.variant === v && t.cat === cat);
  return tabs[(i + dir + tabs.length) % tabs.length];
}
