'use client';

import { useVirtualizer } from '@tanstack/react-virtual';
import {
  createContext,
  lazy,
  memo,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { PANE_LIMITS } from '@/lib/editor-v2/layout';
import {
  FULL_ACCESS,
  canEditLanguage,
  canReviewLanguage,
  type EditorAccess,
} from '@/lib/editor-v2/access';
import {
  adjacentKey,
  attentionKey,
  sameLangInKey,
  buildGridItems,
  enterTarget,
  firstStop,
  hasStop,
  itemIndexForPos,
  moveFocus,
  posId,
  samePos,
  shouldPage,
  type FocusPos,
  type GridItem,
  withKeyRows,
} from '@/lib/editor-v2/navigation';
import { countRender } from '@/lib/editor-v2/render-probe';
import { canApprove, liveChecks, splitTokens } from '@/lib/editor-v2/live-checks';
import { hasIcu, icuSegments } from '@/lib/editor-v2/icu';
import { formValues, pluralPreview, type PluralCategory } from '@/lib/editor-v2/plurals';
import { missingPluralCategories } from 'lexisync/plurals';
import { resolveRow, rowContent, stepFlat } from '@/lib/editor-v2/variants';
import { rowOpenComments } from '@/lib/editor-v2/comments';
import { cellId, initials, type PresenceEntry } from '@/lib/editor-v2/live';
import { rowLabel } from '@/lib/editor-v2/a11y';
import {
  glossaryFindings,
  glossaryHits,
  glossarySegments,
  quickAddTerm,
  termHint,
  termsForLanguage,
  type EditorGlossaryTerm,
} from '@/lib/editor-v2/glossary';
import { mergeText, type SaveConflict } from '@/lib/editor-v2/undo-stack';
import type { AssistPick } from '@/lib/editor-v2/assist';
import type { EditorCommand } from './cm-editor';
import { findShortcut, isAiCombo } from '@/lib/editor-v2/shortcuts';
import { rowFlags, rowStatus, type RowStatus } from '@/lib/editor-v2/row-status';
import { computeKeyRows, type KeyRow, type ViewSettings } from '@/lib/editor-v2/view-settings';
import { addIds, checkState, pairId, parsePairId, toggleIds } from '@/lib/editor-v2/selection';
import { RejectReasonDialog } from './reject-reason-dialog';
import { useEditorT } from './use-editor-t';
import { findingMessage } from '@/lib/editor-v2/i18n/format';
import {
  conflictTitleText,
  noAttentionText,
  variantName,
  variantTabText,
} from '@/lib/editor-v2/i18n/format';
import { PaneSplitter } from './pane-splitter';
import type { CellEditorProps, FinishHow } from './cm-editor';
import type { CatalogKey } from './use-catalog';

// CodeMirror is loaded lazily, and only ever mounted for the active row.
const loadCm = () => import('./cm-editor');
const CmEditor = lazy(loadCm);

export type SaveStatus = 'active' | 'draft';
export type SaveEntry = {
  value: string;
  status: SaveStatus;
  state: 'pending' | 'saved' | 'failed' | 'conflict';
  /** ED-8: the newer server value that blocked this save. */
  conflict?: { theirs: string; author: string | null };
};
export type ConflictChoice = 'mine' | 'theirs' | 'merge';
/** ED-9: apply an accepted Assist suggestion to a cell. */
export type AssistCommand = {
  keyId: string;
  lang: string;
  mode: 'replace' | 'insert';
  text: string;
  /** Absent for a plain copy (ED-16: another language's value). */
  pick?: AssistPick;
  n: number;
};
/** Sent with a save that started from a suggestion (server derives provenance). */
export type SaveAssist = AssistPick & { text?: string };

export const GRID_HEADER_HEIGHT = 32;
const GROUP_HEIGHT = 32;

const STRIP: Record<RowStatus, string> = {
  untranslated: 'border-l-rose-400',
  draft: 'border-l-amber-400',
  needs_review: 'border-l-sky-400',
  reviewed: 'border-l-emerald-500',
};
const DOT: Record<RowStatus, string> = {
  untranslated: 'bg-rose-400',
  draft: 'bg-amber-400',
  needs_review: 'bg-sky-400',
  reviewed: 'bg-emerald-500',
};

/** A value long enough to (probably) clamp gets the fade. */
function likelyOverflows(v: string) {
  return v.length > 180 || v.split('\n').length > 3;
}

/** ED-13: glossary terms for every row, without threading them through KeyBlock. */
const GlossaryContext = createContext<EditorGlossaryTerm[]>([]);
const NO_TERMS: EditorGlossaryTerm[] = [];
/** ED-19: who else is editing a cell, per `realKeyId:lang`. */
const PresenceContext = createContext<Record<string, PresenceEntry[]>>({});
/** P2-02: may this member edit the language? Rows of other languages are read-only. */
const EditAccessContext = createContext<(lang: string) => boolean>(() => true);
const NO_PRESENCE: Record<string, PresenceEntry[]> = {};
/** ED-14/15: a tab change inside a row: a variant, and/or a plural form of a plural view key. */
type TabChange = { variant?: string; pluralId?: string; cat?: PluralCategory };
const PluralTabContext = createContext<(rowId: string, lang: string, change: TabChange) => void>(
  () => {},
);

/** The source text a language row compares with (active variant, same plural form). */
function rowSource(key: CatalogKey, lang: string, source: string): string | undefined {
  const content = rowContent(key, lang);
  return content.plural?.sourceFor[lang] ?? content.translations[source];
}

export type LanguageGridProps = {
  keys: CatalogKey[];
  source: string;
  visible: string[];
  hidden: string[];
  view: ViewSettings;
  keyColumnWidth: number;
  onKeyColumnWidth: (w: number) => void;
  namespaceCounts?: Record<string, number>;
  hasMore: boolean;
  loadingMore: boolean;
  onEndReached: () => void;
  /** Resolves true when saved, a conflict when the server has a newer value (ED-8). */
  onSave: (
    key: CatalogKey,
    lang: string,
    value: string,
    status: SaveStatus,
    assist?: SaveAssist,
  ) => Promise<boolean | SaveConflict>;
  /** Alt+1..9 (ED-9): accept Assist suggestion n for the focused row. */
  onAssistKey?: (n: number) => void;
  /** ED-14: choose the plural form a language row shows (view key id). */
  onPluralTab?: (keyId: string, lang: string, cat: PluralCategory) => void;
  /** ED-15: choose the gender variant a language row shows (row key id). */
  onVariantTab?: (rowId: string, lang: string, variant: string) => void;
  /** ED-13: enabled glossary terms (source underlines, cell warnings). */
  glossary?: EditorGlossaryTerm[];
  /** Cmd/Ctrl+Shift+G: add the selected source text as a glossary term. */
  onGlossaryAdd?: (sourceTerm: string, lang: string | null) => void;
  /** ED-10: A (grid) / Mod+G (editing) asks for an AI suggestion for the focused cell. */
  onAiRequest?: () => void;
  /** An accepted suggestion for one cell: opens (or updates) its editor. */
  assistCmd?: AssistCommand | null;
  /** Cmd/Ctrl+Z (ED-8): undo the last saved change. */
  onUndo?: () => void;
  /** ED-11: selected (key × language) pairs, as pairId strings. */
  selected?: ReadonlySet<string>;
  onSelect?: (update: (prev: ReadonlySet<string>) => ReadonlySet<string>) => void;
  /** Cmd/Ctrl+A: select every visible pair matching the filter (server side). */
  onSelectAll?: () => void;
  /** Bumped by the shell after an undo so the row drops its local value. */
  undone?: { keyId: string; lang: string; n: number } | null;
  /** E: edit the focused key's description (Context panel). */
  onEditDescription?: (key: CatalogKey) => void;
  onActiveChange?: (key: CatalogKey | null, lang: string | null) => void;
  /** ED-21/21b: move focus to a row (e.g. a key that was just added); `n` re-triggers. */
  focusRequest?: { keyId: string; lang: string; n: number; namespace?: string } | null;
  /** ED-19: others editing a cell, per `realKeyId:lang` (presenceByCell). */
  presence?: Record<string, PresenceEntry[]>;
  /** ED-19: the cell being edited here (view key + language), or null. */
  onEditingChange?: (key: CatalogKey | null, lang: string | null) => void;
  /** ED-16: hidden languages revealed per row key (context panel), this key only. */
  revealed?: Record<string, string[]>;
  /** R / U (ED-6): approve the current value or reopen. Resolves true when done. */
  /** P2-02: what this member may edit and review; everything when absent. */
  access?: EditorAccess;
  onReview?: (
    key: CatalogKey,
    lang: string,
    action: 'approve' | 'reopen' | 'reject',
    value: string,
    reason?: string,
  ) => Promise<boolean>;
};

/** Suffix forms of a plural group that have a non-empty value in `lang`. */
function filledPluralForms(
  plural: NonNullable<CatalogKey['plural']>,
  lang: string,
  active: PluralCategory,
  activeValue: string,
): string[] {
  const filled: string[] = [];
  for (const cat of Object.keys(plural.group.forms) as PluralCategory[]) {
    const raw = cat === active ? activeValue : plural.group.forms[cat]?.translations[lang];
    if (typeof raw === 'string' && raw.trim()) filled.push(cat);
  }
  if (activeValue.trim() && !filled.includes(active)) filled.push(active);
  return filled;
}

/** CLDR categories this language cell is still missing (i18next falls back to _other). */
function pluralGapsFor(
  plural: NonNullable<CatalogKey['plural']>,
  lang: string,
  active: PluralCategory,
  activeValue: string,
): string[] {
  return missingPluralCategories(lang, filledPluralForms(plural, lang, active, activeValue), {
    ordinal: plural.group.ordinal,
  });
}

/**
 * Editor v2 grid (ED-2): two columns (Key | Vertalingen). Each key is one
 * variable-height block with a sub-row per visible language, source first.
 * Key blocks (and namespace group rows) are virtualised and measured;
 * focus is a real DOM focus that roves over language rows.
 *
 * Editing here is a plain auto-growing textarea; ED-4 swaps in CodeMirror.
 */
export function LanguageGrid(props: LanguageGridProps) {
  const t = useEditorT();
  countRender('LanguageGrid');
  const { keys, source, visible, hidden, view, hasMore, loadingMore, onEndReached } = props;
  const access = props.access ?? FULL_ACCESS;
  const mayEdit = useCallback(
    (lang: string) => canEditLanguage(access, lang, source),
    [access, source],
  );
  const mayReview = useCallback(
    (lang: string) => canReviewLanguage(access, lang, source),
    [access, source],
  );
  const scrollRef = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState<FocusPos | null>(null);
  const [editing, setEditing] = useState<{
    keyId: string;
    lang: string;
    /** Editor start text when it differs from the stored value (accepted suggestion). */
    initial?: string;
  } | null>(null);
  const [editorCmd, setEditorCmd] = useState<EditorCommand | null>(null);
  const editingRef = useRef(editing);
  editingRef.current = editing;
  // ED-9: the suggestion a cell's current edit started from.
  const picks = useRef(new Map<string, SaveAssist>());
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  // Per-row, non-blocking save state (ED-4): other rows stay editable meanwhile.
  const [saves, setSaves] = useState<Record<string, SaveEntry>>({});
  const wantFocus = useRef(false);

  const activeKeyId = focus?.type === 'cell' ? focus.keyId : null;
  const activeLang = focus?.type === 'cell' ? focus.lang : null;

  // ED-27: rows only depend on focus in collapse mode (unfocused keys show the
  // active language, the focused key shows all). Otherwise a focus move keeps
  // the same items array, so indexes, row numbers, virtualiser measurements
  // and memoised key blocks all stay put.
  const rowsLang = view.collapse ? activeLang : null;
  const rowsKeyId = view.collapse ? activeKeyId : null;
  const revealed = props.revealed;
  const rowsFor = useCallback(
    (k: CatalogKey, focused: boolean) =>
      computeKeyRows({
        source,
        visible,
        hidden,
        view,
        translations: k.translations,
        focused,
        activeLang: rowsLang,
        revealed: revealed?.[k.id],
      }),
    [source, visible, hidden, view, rowsLang, revealed],
  );
  const baseItems = useMemo(
    () =>
      buildGridItems(keys, {
        group: view.group,
        collapsed,
        counts: props.namespaceCounts,
        rowsFor: (k) => rowsFor(k, false),
      }),
    [keys, view.group, collapsed, props.namespaceCounts, rowsFor],
  );
  const items = useMemo(
    () => withKeyRows(baseItems, rowsKeyId, (k) => rowsFor(k, true)),
    [baseItems, rowsKeyId, rowsFor],
  );
  const pluralGaps = useMemo(() => {
    let n = 0;
    for (const it of items) {
      if (it.type !== 'key') continue;
      for (const row of it.rows) {
        const content = rowContent(it.key, row.lang);
        if (!content.plural) continue;
        const value = content.translations[row.lang] ?? '';
        if (pluralGapsFor(content.plural, row.lang, content.plural.active[row.lang], value).length)
          n++;
      }
    }
    return n;
  }, [items]);
  const keyById = useMemo(() => new Map(keys.map((k) => [k.id, k])), [keys]);

  // ED-11: selected languages per key (a stable string keeps KeyBlock memoised).
  const selectedByKey = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const id of props.selected ?? []) {
      const p = parsePairId(id);
      m.set(p.keyId, [...(m.get(p.keyId) ?? []), p.lang]);
    }
    return new Map([...m].map(([k, v]) => [k, v.sort().join(',')]));
  }, [props.selected]);
  const onSelect = props.onSelect;
  const toggleKey = useCallback(
    (ids: string[]) => onSelect?.((prev) => toggleIds(prev, ids)),
    [onSelect],
  );

  const rowHeight = view.density === 'comfortable' ? 64 : 48;
  // Stable per items array: the virtualiser recomputes all measurements when
  // getItemKey changes identity.
  const estimateSize = useCallback(
    (i: number) => {
      const it = items[i];
      return !it || it.type === 'group' ? GROUP_HEIGHT : Math.max(1, it.rows.length) * rowHeight;
    },
    [items, rowHeight],
  );
  const getItemKey = useCallback(
    (i: number) => {
      const it = items[i];
      return it.type === 'group' ? `g:${it.name}` : `k:${it.key.id}`;
    },
    [items],
  );
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize,
    getItemKey,
    overscan: 6,
    scrollPaddingStart: GRID_HEADER_HEIGHT,
  });
  const virtualItems = virtualizer.getVirtualItems();

  // Cursor paging before the end is reached.
  const lastIndex = virtualItems.length ? virtualItems[virtualItems.length - 1].index : -1;
  useEffect(() => {
    if (
      shouldPage({
        lastRenderedIndex: lastIndex,
        count: items.length,
        hasMore,
        loading: loadingMore,
      })
    ) {
      onEndReached();
    }
  }, [lastIndex, items.length, hasMore, loadingMore, onEndReached]);

  // Report the active key (Context panel).
  const onActiveChange = props.onActiveChange;
  const activeKey = useMemo(
    () => (activeKeyId ? (keyById.get(activeKeyId) ?? null) : null),
    [keyById, activeKeyId],
  );
  useEffect(() => {
    onActiveChange?.(activeKey, activeLang);
  }, [activeKey, activeLang, onActiveChange]);

  // ED-19: report the edited cell (live updates leave it alone; presence).
  const onEditingChange = props.onEditingChange;
  const editingKey = useMemo(
    () => (editing ? (keyById.get(editing.keyId) ?? null) : null),
    [keyById, editing],
  );
  const editingLang = editing?.lang ?? null;
  useEffect(() => {
    onEditingChange?.(editingKey, editingKey ? editingLang : null);
  }, [editingKey, editingLang, onEditingChange]);

  // Real DOM focus: scroll the item into view, then focus the row once rendered.
  useLayoutEffect(() => {
    if (!wantFocus.current || !focus || editing) return;
    const idx = itemIndexForPos(items, focus);
    if (idx < 0) return;
    const el = scrollRef.current?.querySelector<HTMLElement>(`[data-row-id="${posId(focus)}"]`);
    if (el) {
      wantFocus.current = false;
      if (document.activeElement !== el) el.focus();
      el.scrollIntoView?.({ block: 'nearest' });
    } else {
      virtualizer.scrollToIndex(idx, { align: 'auto' });
    }
  });

  const go = useCallback((pos: FocusPos | null) => {
    if (!pos) return;
    wantFocus.current = true;
    setFocus(pos);
  }, []);

  // ED-21/21b: focus a requested row once it is in the item list; expand its
  // namespace group first if it was collapsed.
  const focusRequest = props.focusRequest;
  const handledFocus = useRef(0);
  useEffect(() => {
    if (!focusRequest || handledFocus.current === focusRequest.n) return;
    const ns = focusRequest.namespace;
    if (ns && collapsed.has(ns)) {
      setCollapsed((prev) => {
        if (!prev.has(ns)) return prev;
        const next = new Set(prev);
        next.delete(ns);
        return next;
      });
      return;
    }
    const pos: FocusPos = { type: 'cell', keyId: focusRequest.keyId, lang: focusRequest.lang };
    if (itemIndexForPos(items, pos) < 0) return;
    handledFocus.current = focusRequest.n;
    go(pos);
  }, [focusRequest, items, go, collapsed]);

  const toggleGroup = useCallback((name: string, open?: boolean) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      const shouldOpen = open ?? next.has(name);
      if (shouldOpen) next.delete(name);
      else next.add(name);
      return next;
    });
  }, []);

  const [announcement, setAnnouncement] = useState('');
  const [rejecting, setRejecting] = useState<{
    key: CatalogKey;
    lang: string;
    value: string;
  } | null>(null);

  // ED-27: stable callbacks for key blocks and rows (memo stays effective).
  // A row's onFocus after a keyboard move reports the position we already
  // have; keeping the same state object skips a second grid render.
  const focusRef = useRef(focus);
  focusRef.current = focus;
  const focusCell = useCallback((keyId: string, lang: string) => {
    const f = focusRef.current;
    if (f?.type === 'cell' && f.keyId === keyId && f.lang === lang) return;
    setFocus({ type: 'cell', keyId, lang });
  }, []);
  const focusGroup = useCallback((name: string) => {
    const f = focusRef.current;
    if (f?.type === 'group' && f.name === name) return;
    setFocus({ type: 'group', name });
  }, []);
  const startEdit = useCallback(
    (keyId: string, lang: string) => {
      focusCell(keyId, lang);
      if (!mayEdit(lang)) return setAnnouncement(t('readOnlyAnnounce', { lang }));
      setEditing({ keyId, lang });
    },
    [focusCell, mayEdit, t],
  );

  const onGridKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (editing || (e.target as HTMLElement).tagName === 'TEXTAREA') return;
    // Buttons in a conflict popover handle their own keys.
    if ((e.target as HTMLElement).closest('[data-conflict]')) return;
    const sc = findShortcut(e, 'grid', { singleKeys: view.singleKeys, typing: false });
    if (!sc) {
      // Space toggles a group row as well (button semantics).
      if (e.key === ' ' && focus?.type === 'group') {
        e.preventDefault();
        toggleGroup(focus.name);
      }
      return;
    }
    const cellKey = focus?.type === 'cell' ? keyById.get(focus.keyId) : undefined;
    let next: FocusPos | null = null;
    const selectable = (pos: FocusPos | null) =>
      pos?.type === 'cell' && pos.lang !== source ? [pairId(pos.keyId, pos.lang)] : [];
    switch (sc.id) {
      case 'select.toggle':
        e.preventDefault();
        if (focus?.type === 'group') return toggleGroup(focus.name);
        if (focus?.type === 'cell' && focus.lang === source) {
          return setAnnouncement(t('selectSource'));
        }
        props.onSelect?.((prev) => toggleIds(prev, selectable(focus)));
        return;
      case 'select.extendDown':
      case 'select.extendUp': {
        next = moveFocus(items, focus, sc.id === 'select.extendDown' ? 1 : -1);
        const ids = [...selectable(focus), ...selectable(next)];
        props.onSelect?.((prev) => addIds(prev, ids));
        break;
      }
      case 'select.all':
        e.preventDefault();
        props.onSelectAll?.();
        return;
      case 'nav.down':
        next = moveFocus(items, focus, 1);
        break;
      case 'nav.up':
        next = moveFocus(items, focus, -1);
        break;
      case 'nav.pageDown':
        next = moveFocus(items, focus, 10);
        break;
      case 'nav.pageUp':
        next = moveFocus(items, focus, -10);
        break;
      case 'nav.first':
        next = moveFocus(items, focus, 'first');
        break;
      case 'nav.last':
        next = moveFocus(items, focus, 'last');
        break;
      case 'nav.sameLangNext':
      case 'nav.sameLangPrev': {
        const r = sameLangInKey(items, focus, sc.id === 'nav.sameLangNext' ? 1 : -1);
        if (r?.fallback && focus?.type === 'cell' && r.pos.type === 'cell') {
          setAnnouncement(t('langNotInKey', { lang: focus.lang, landed: r.pos.lang }));
        }
        next = r?.pos ?? null;
        break;
      }
      case 'nav.nextKey':
      case 'nav.prevKey':
        next = adjacentKey(items, focus, sc.id === 'nav.nextKey' ? 1 : -1);
        break;
      case 'group.collapse':
      case 'group.expand':
        if (focus?.type !== 'group') return;
        e.preventDefault();
        toggleGroup(focus.name, sc.id === 'group.expand');
        return;
      case 'edit.start':
        e.preventDefault();
        if (focus?.type === 'group') {
          if (e.key === 'Enter') toggleGroup(focus.name);
          return;
        }
        if (!focus || !cellKey) return;
        {
          const failed = saves[posId(focus)];
          if (e.key === 'Enter' && failed?.state === 'failed') {
            void persist(cellKey, focus.lang, failed.value, failed.status); // retry
          } else if (!mayEdit(focus.lang)) {
            setAnnouncement(t('readOnlyAnnounce', { lang: focus.lang }));
          } else {
            setEditing({ keyId: focus.keyId, lang: focus.lang });
          }
        }
        return;
      case 'nav.nextAttention':
      case 'nav.prevAttention': {
        if (focus?.type !== 'cell') return;
        next = attentionKey(items, focus, sc.id === 'nav.nextAttention' ? 1 : -1, (k, lang) => {
          const v = saves[posId({ type: 'cell', keyId: k.id, lang })];
          const meta = v ? { ...k.meta[lang], contentStatus: v.status } : k.meta[lang];
          return rowStatus(v?.value ?? k.translations[lang], meta, lang === source) !== 'reviewed';
        });
        if (!next) {
          e.preventDefault();
          setAnnouncement(noAttentionText(t, focus.lang, sc.id === 'nav.nextAttention' && hasMore));
          return;
        }
        break;
      }
      case 'assist.ai':
        e.preventDefault();
        if (focus?.type === 'cell' && !mayEdit(focus.lang)) {
          setAnnouncement(t('readOnlyAnnounce', { lang: focus.lang }));
          return;
        }
        props.onAiRequest?.();
        return;
      case 'plural.next':
      case 'plural.prev': {
        if (focus?.type !== 'cell' || !cellKey) return;
        e.preventDefault();
        // ED-15: walks the variant × plural tabs of the row.
        const next = stepFlat(cellKey, focus.lang, sc.id === 'plural.next' ? 1 : -1);
        if (!next) return setAnnouncement(t('notPlural'));
        const variantNow = cellKey.variant?.active[focus.lang];
        switchTab(cellKey.id, focus.lang, {
          ...(next.variant !== null && next.variant !== variantNow
            ? { variant: next.variant }
            : {}),
          ...(next.pluralId ? { pluralId: next.pluralId, cat: next.cat! } : {}),
        });
        return;
      }
      case 'glossary.quickAdd': {
        e.preventDefault();
        const term = quickAddTerm(window.getSelection()?.toString());
        if (!term) return setAnnouncement(t('glossarySelect'));
        props.onGlossaryAdd?.(
          term,
          focus?.type === 'cell' && focus.lang !== source ? focus.lang : null,
        );
        return;
      }
      case 'assist.accept': {
        const m = /^Digit([1-9])$/.exec(e.code ?? '');
        e.preventDefault();
        props.onAssistKey?.(Number(m![1]));
        return;
      }
      case 'edit.undo':
        e.preventDefault();
        props.onUndo?.();
        return;
      case 'review.approve':
      case 'review.reopen':
        if (!cellKey || focus?.type !== 'cell') return;
        e.preventDefault();
        void review(cellKey, focus.lang, sc.id === 'review.approve' ? 'approve' : 'reopen');
        return;
      case 'review.reject':
        if (!cellKey || focus?.type !== 'cell') return;
        e.preventDefault();
        void beginReject(cellKey, focus.lang);
        return;
      case 'meta.description':
        if (!cellKey) return;
        e.preventDefault();
        props.onEditDescription?.(cellKey);
        return;
      /* c8 ignore next 2 -- every grid-mode shortcut is handled above */
      default:
        return;
    }
    e.preventDefault();
    go(next);
  };

  const onReview = props.onReview;
  const cellValue = (key: CatalogKey, lang: string) => {
    const entry = saves[posId({ type: 'cell', keyId: key.id, lang })];
    return { entry, value: entry?.value ?? key.translations[lang] ?? '' };
  };
  const beginReject = async (key: CatalogKey, lang: string) => {
    if (lang === source) return setAnnouncement(t('approveSource'));
    if (!mayReview(lang)) return setAnnouncement(t('reviewNotAllowed', { lang }));
    const { entry, value } = cellValue(key, lang);
    if (!value.trim()) return setAnnouncement(t('rejectEmpty'));
    if ((entry?.status ?? key.meta[lang]?.contentStatus) === 'draft') {
      return setAnnouncement(t('rejectDraft'));
    }
    setRejecting({ key, lang, value });
  };
  const confirmReject = async (reason: string) => {
    const pending = rejecting;
    if (!pending) return;
    setRejecting(null);
    let ok = false;
    try {
      ok = (await onReview?.(pending.key, pending.lang, 'reject', pending.value, reason)) ?? false;
    } catch {
      ok = false;
    }
    setAnnouncement(ok ? t('rejected') : t('reviewFailed'));
  };
  const review = async (key: CatalogKey, lang: string, action: 'approve' | 'reopen') => {
    if (lang === source) return setAnnouncement(t('approveSource'));
    if (!mayReview(lang)) return setAnnouncement(t('reviewNotAllowed', { lang }));
    const { entry, value } = cellValue(key, lang);
    if (action === 'approve') {
      if (!value.trim()) return setAnnouncement(t('approveEmpty'));
      if ((entry?.status ?? key.meta[lang]?.contentStatus) === 'draft') {
        return setAnnouncement(t('approveDraft'));
      }
      const findings = liveChecks({
        source: rowSource(key, lang, source),
        value,
        isSource: false,
        maxLength: key.maxLength,
        lang,
      });
      if (!canApprove(findings)) {
        const why = findings.filter((f) => f.severity === 'error').map((f) => findingMessage(t, f));
        return setAnnouncement(t('approveBlocked', { why: why.join(' ') }));
      }
    }
    let ok = false;
    try {
      ok = (await onReview?.(key, lang, action, value)) ?? false;
    } catch {
      ok = false;
    }
    setAnnouncement(
      ok ? (action === 'approve' ? t('approved') : t('reopened')) : t('reviewFailed'),
    );
  };

  const onSave = props.onSave;
  const persist = useCallback(
    async (
      key: CatalogKey,
      lang: string,
      value: string,
      status: SaveStatus,
      assist?: SaveAssist,
    ) => {
      const id = posId({ type: 'cell', keyId: key.id, lang });
      setSaves((m) => ({ ...m, [id]: { value, status, state: 'pending' } }));
      let result: boolean | SaveConflict = false;
      try {
        // Callers without a suggestion keep the 4-argument contract.
        result = await (assist
          ? onSave(key, lang, value, status, assist)
          : onSave(key, lang, value, status));
      } catch {
        result = false;
      }
      const next: SaveEntry =
        typeof result === 'object'
          ? {
              value,
              status,
              state: 'conflict',
              conflict: { theirs: result.theirs, author: result.author },
            }
          : { value, status, state: result ? 'saved' : 'failed' };
      // ED-20: save results go to the polite live region.
      setAnnouncement(
        next.state === 'conflict'
          ? t('saveConflictSaid', { key: key.identifier, lang })
          : next.state === 'saved'
            ? t('savedSaid', { key: key.identifier, lang })
            : t('saveFailedSaid', { key: key.identifier, lang }),
      );
      // A newer edit of the same row wins.
      setSaves((m) =>
        m[id]?.value !== value || m[id]?.status !== status ? m : { ...m, [id]: next },
      );
    },
    [onSave],
  );

  const finishEdit = useCallback(
    (key: CatalogKey, lang: string, value: string, how: FinishHow) => {
      setEditing(null);
      const here: FocusPos = { type: 'cell', keyId: key.id, lang };
      const moves = how === 'enter' || how === 'draft';
      if (how !== 'blur') go(moves ? (enterTarget(items, here, view.enter) ?? here) : here);
      const assist = picks.current.get(posId(here));
      picks.current.delete(posId(here));
      if (how === 'cancel') return;
      const entry = saves[posId(here)];
      const base = entry?.value ?? key.translations[lang] ?? '';
      const current: SaveStatus =
        entry?.status ?? (key.meta[lang]?.contentStatus === 'draft' ? 'draft' : 'active');
      // Enter (and blur) store an active value; Alt+Enter stores a draft.
      const status: SaveStatus = how === 'draft' ? 'draft' : 'active';
      const statusChange = how !== 'blur' && status !== current && !!base;
      const retry = entry?.state === 'failed' || entry?.state === 'conflict';
      if (value === base && !statusChange && !retry) return;
      void persist(key, lang, value, value === base && how === 'blur' ? current : status, assist);
    },
    [go, items, view.enter, saves, persist],
  );

  // ED-9: an accepted suggestion opens the cell's editor with it, or
  // updates the open editor.
  const assistCmd = props.assistCmd;
  useEffect(() => {
    if (!assistCmd) return;
    const key = keys.find((k) => k.id === assistCmd.keyId);
    if (!key) return;
    const id = posId({ type: 'cell', keyId: key.id, lang: assistCmd.lang });
    if (!assistCmd.pick) picks.current.delete(id);
    else
      picks.current.set(
        id,
        assistCmd.mode === 'replace' ? { ...assistCmd.pick, text: assistCmd.text } : assistCmd.pick,
      );
    if (!mayEdit(assistCmd.lang)) return;
    const cur = editingRef.current;
    if (cur && cur.keyId === key.id && cur.lang === assistCmd.lang) {
      setEditorCmd({ mode: assistCmd.mode, text: assistCmd.text, n: assistCmd.n });
      return;
    }
    const stored = saves[id]?.value ?? key.translations[assistCmd.lang] ?? '';
    const initial =
      assistCmd.mode === 'replace'
        ? assistCmd.text
        : `${stored}${stored && !/\s$/.test(stored) ? ' ' : ''}${assistCmd.text}`;
    setFocus({ type: 'cell', keyId: key.id, lang: assistCmd.lang });
    setEditing({ keyId: key.id, lang: assistCmd.lang, initial });
    // Only a new command acts; the rest is read at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assistCmd]);

  // ED-8: resolve a save conflict on a row.
  const resolveConflict = useCallback(
    (key: CatalogKey, lang: string, choice: ConflictChoice) => {
      const id = posId({ type: 'cell', keyId: key.id, lang });
      const entry = saves[id];
      if (!entry?.conflict) return;
      if (choice === 'mine') {
        void persist(key, lang, entry.value, entry.status);
      } else if (choice === 'theirs') {
        setSaves(({ [id]: _drop, ...rest }) => rest);
        go({ type: 'cell', keyId: key.id, lang });
      } else {
        setSaves((m) => ({
          ...m,
          [id]: { ...entry, value: mergeText(entry.value, entry.conflict!.theirs) },
        }));
        setFocus({ type: 'cell', keyId: key.id, lang });
        setEditing({ keyId: key.id, lang });
      }
    },
    [saves, persist, go],
  );
  const finishRef = useRef(finishEdit);
  finishRef.current = finishEdit;
  const resolveRef = useRef(resolveConflict);
  resolveRef.current = resolveConflict;
  const onRowFinish = useCallback(
    (key: CatalogKey, lang: string, value: string, how: FinishHow) =>
      finishRef.current(key, lang, value, how),
    [],
  );
  const onRowResolve = useCallback(
    (key: CatalogKey, lang: string, choice: ConflictChoice) =>
      resolveRef.current(key, lang, choice),
    [],
  );

  // ED-14/15: switch a plural/variant tab of a row. A row with an unsettled save keeps its tab.
  const onPluralTab = props.onPluralTab;
  const onVariantTab = props.onVariantTab;
  const switchTab = useCallback(
    (rowId: string, lang: string, change: TabChange) => {
      const id = posId({ type: 'cell', keyId: rowId, lang });
      const entry = saves[id];
      if (entry && entry.state !== 'saved') return setAnnouncement(t('pluralBusy'));
      if (entry) setSaves(({ [id]: _drop, ...rest }) => rest);
      const said: string[] = [];
      if (change.variant !== undefined) {
        onVariantTab?.(rowId, lang, change.variant);
        said.push(variantTabText(t, lang, change.variant));
      }
      if (change.pluralId && change.cat) {
        onPluralTab?.(change.pluralId, lang, change.cat);
        said.push(t('pluralTab', { lang, cat: change.cat }));
      }
      setAnnouncement(said.join(' · '));
    },
    [saves, onPluralTab, onVariantTab],
  );

  // After an undo the server value is the truth again.
  const undone = props.undone;
  useEffect(() => {
    if (!undone) return;
    const id = posId({ type: 'cell', keyId: undone.keyId, lang: undone.lang });
    setSaves((m) => {
      if (!(id in m)) return m;
      const { [id]: _drop, ...rest } = m;
      return rest;
    });
  }, [undone]);

  // Warm the editor chunk as soon as the grid is used.
  useEffect(() => {
    if (focus) void loadCm();
  }, [focus]);

  // ED-20: ARIA row numbers: header 1, a group row is one row, a key block
  // one row per language sub-row.
  const rowStarts = useMemo(() => gridRowStarts(items), [items]);
  const tabStop = hasStop(items, focus) ? focus : firstStop(items);

  return (
    <PluralTabContext.Provider value={switchTab}>
      <GlossaryContext.Provider value={props.glossary ?? NO_TERMS}>
        <PresenceContext.Provider value={props.presence ?? NO_PRESENCE}>
          <EditAccessContext.Provider value={mayEdit}>
            <div
              ref={scrollRef}
              role="grid"
              aria-label={t('gridLabel')}
              aria-colcount={2}
              aria-rowcount={rowStarts.total}
              data-testid="language-grid"
              data-scroll-region="grid"
              onKeyDown={onGridKeyDown}
              className="relative min-h-0 flex-1 overflow-auto text-sm"
            >
              <div
                role="row"
                aria-rowindex={1}
                className="sticky top-0 z-20 grid border-b border-lx-line bg-slate-50 text-xs font-medium text-slate-600 dark:bg-lx-surface-subtle dark:text-slate-300"
                style={{
                  gridTemplateColumns: `${props.keyColumnWidth}px 1fr`,
                  height: GRID_HEADER_HEIGHT,
                }}
              >
                <div
                  role="columnheader"
                  className="sticky left-0 flex items-center bg-slate-50 px-3 dark:bg-lx-surface-subtle"
                >
                  <span className="flex-1">{t('colKey')}</span>
                </div>
                <div role="columnheader" className="relative flex items-center px-3">
                  <div className="absolute inset-y-0 left-0 -translate-x-1/2">
                    <PaneSplitter
                      label={t('resizeKeyColumn')}
                      value={props.keyColumnWidth}
                      limits={PANE_LIMITS.keyColumn}
                      onChange={props.onKeyColumnWidth}
                      testId="splitter-key-column"
                    />
                  </div>
                  {t('colTranslations')}
                  {pluralGaps > 0 && (
                    <span
                      data-testid="plural-gap-count"
                      className="ml-2 whitespace-nowrap rounded bg-amber-50 px-1 text-[11px] font-medium text-amber-900 dark:bg-amber-950/60 dark:text-amber-200"
                    >
                      {t('pluralGapCount', { count: pluralGaps })}
                    </span>
                  )}
                </div>
              </div>
              <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
                {virtualItems.map((vi) => {
                  const it = items[vi.index];
                  if (!it) return null;
                  return (
                    <div
                      key={vi.key}
                      data-index={vi.index}
                      ref={virtualizer.measureElement}
                      className="absolute left-0 top-0 w-full"
                      style={{ transform: `translateY(${vi.start}px)` }}
                    >
                      {it.type === 'group' ? (
                        <GroupRow
                          item={it}
                          rowIndex={rowStarts.starts[vi.index]}
                          tabbable={samePos(tabStop, { type: 'group', name: it.name })}
                          onFocusRow={() => focusGroup(it.name)}
                          onToggle={() => toggleGroup(it.name)}
                        />
                      ) : (
                        <KeyBlock
                          item={it}
                          rowIndex={rowStarts.starts[vi.index]}
                          source={source}
                          view={view}
                          keyColumnWidth={props.keyColumnWidth}
                          focusLang={activeKeyId === it.key.id ? activeLang : null}
                          tabLang={
                            tabStop?.type === 'cell' && tabStop.keyId === it.key.id
                              ? tabStop.lang
                              : null
                          }
                          editingLang={editing?.keyId === it.key.id ? editing.lang : null}
                          selectedLangs={selectedByKey.get(it.key.id) ?? ''}
                          onToggleKey={props.onSelect ? toggleKey : undefined}
                          editor={
                            editing?.keyId === it.key.id
                              ? {
                                  initial: editing.initial,
                                  command: editorCmd,
                                  onAssist: props.onAssistKey,
                                  onAi: props.onAiRequest,
                                }
                              : undefined
                          }
                          onFocusRow={focusCell}
                          onStartEdit={startEdit}
                          saves={saves}
                          onFinish={onRowFinish}
                          onResolve={onRowResolve}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
              {loadingMore && (
                // Visual only: a grid may only hold rows (ED-20).
                <p
                  aria-hidden="true"
                  className="px-3 py-2 text-xs text-slate-500 dark:text-slate-400"
                >
                  {t('loadMore')}
                </p>
              )}
            </div>
            {/* Outside the grid (only rows allowed there); polite: save results, hints. */}
            <div aria-live="polite" data-testid="grid-announcer" className="sr-only">
              {announcement}
            </div>
            {rejecting && (
              <RejectReasonDialog
                lang={rejecting.lang}
                onCancel={() => setRejecting(null)}
                onConfirm={(reason) => void confirmReject(reason)}
              />
            )}
          </EditAccessContext.Provider>
        </PresenceContext.Provider>
      </GlossaryContext.Provider>
    </PluralTabContext.Provider>
  );
}

/** ED-15: ICU structure highlighted; the message text keeps placeholder chips. */
function IcuText({ text }: { text: string }) {
  const t = useEditorT();
  return (
    <>
      {icuSegments(text).map((seg, i) =>
        seg.icu ? (
          <span
            key={i}
            data-testid="icu-token"
            title={t('icuLegend')}
            className="font-mono text-[12px] text-sky-700 dark:text-sky-300"
          >
            {seg.text}
          </span>
        ) : (
          <Chips key={i} text={seg.text} />
        ),
      )}
    </>
  );
}

/** Plain text with placeholder chips. */
function Chips({ text }: { text: string }) {
  return (
    <>
      {splitTokens(text).map((part, i) =>
        part.token ? (
          <span
            key={i}
            data-testid="value-chip"
            className="mx-px rounded border border-violet-200 bg-violet-50 px-1 font-mono text-[12px] text-violet-800 dark:border-violet-800/60 dark:bg-violet-950/60 dark:text-violet-300"
          >
            {part.text}
          </span>
        ) : (
          part.text
        ),
      )}
    </>
  );
}

/** The plural view of a row: its own, or the first plural variant (badge only). */
function pluralOf(key: CatalogKey) {
  if (key.plural) return key.plural;
  const v = key.variant;
  return v?.variants.map((x) => v.members[x].plural).find(Boolean);
}

/** ED-20: DOM id of a key block's (visual) key column, the rows' description. */
const keyColumnId = (keyId: string) => `kcol-${keyId}`;

/** ARIA row numbers per grid item (header row is 1). */
function gridRowStarts(items: GridItem<CatalogKey>[]): { starts: number[]; total: number } {
  const starts: number[] = [];
  let n = 2;
  for (const it of items) {
    starts.push(n);
    n += it.type === 'group' ? 1 : Math.max(1, it.rows.length);
  }
  return { starts, total: n - 1 };
}

function GroupRow({
  item,
  rowIndex,
  tabbable,
  onFocusRow,
  onToggle,
}: {
  item: Extract<GridItem, { type: 'group' }>;
  rowIndex: number;
  tabbable: boolean;
  onFocusRow: () => void;
  onToggle: () => void;
}) {
  const t = useEditorT();
  return (
    <div
      role="row"
      aria-rowindex={rowIndex}
      aria-label={`${item.name} · ${t('keysCount', { count: item.count })}`}
      tabIndex={tabbable ? 0 : -1}
      data-row-id={posId({ type: 'group', name: item.name })}
      data-testid="namespace-group"
      data-namespace={item.name}
      onFocus={onFocusRow}
      className="flex items-center gap-2 border-b border-lx-line bg-slate-100 px-2 text-xs font-medium text-slate-700 outline-none focus:ring-2 focus:ring-inset focus:ring-sky-500 dark:bg-lx-surface-subtle dark:text-slate-200"
      style={{ height: GROUP_HEIGHT }}
    >
      <div role="gridcell" aria-colindex={1} aria-colspan={2} className="flex items-center gap-2">
        <button
          type="button"
          tabIndex={-1}
          aria-label={item.name}
          aria-expanded={!item.collapsed}
          onClick={onToggle}
          className="w-4 text-slate-500 dark:text-slate-400"
        >
          {item.collapsed ? '▸' : '▾'}
        </button>
        <span className="font-mono">{item.name}</span>
        <span className="text-slate-600 dark:text-slate-400">
          {t('keysCount', { count: item.count })}
        </span>
      </div>
    </div>
  );
}

type KeyBlockProps = {
  item: Extract<GridItem<CatalogKey>, { type: 'key' }>;
  rowIndex: number;
  source: string;
  view: ViewSettings;
  keyColumnWidth: number;
  focusLang: string | null;
  tabLang: string | null;
  editingLang: string | null;
  saves: Record<string, SaveEntry>;
  onFocusRow: (keyId: string, lang: string) => void;
  onStartEdit: (keyId: string, lang: string) => void;
  onFinish: (key: CatalogKey, lang: string, value: string, how: FinishHow) => void;
  onResolve: (key: CatalogKey, lang: string, choice: ConflictChoice) => void;
  /** Only for the key being edited. */
  editor?: EditorExtras;
  /** ED-11: comma-joined selected languages of this key. */
  selectedLangs: string;
  onToggleKey?: (ids: string[]) => void;
};

type EditorExtras = {
  initial?: string;
  command: EditorCommand | null;
  onAssist?: (n: number) => void;
  onAi?: () => void;
};

const KeyBlock = memo(function KeyBlock(p: KeyBlockProps) {
  const t = useEditorT();
  countRender('KeyBlock');
  const { key, rows } = p.item;
  const { onFocusRow, onStartEdit, onFinish, onResolve } = p;
  const focusRow = useCallback((lang: string) => onFocusRow(key.id, lang), [onFocusRow, key.id]);
  const startEdit = useCallback((lang: string) => onStartEdit(key.id, lang), [onStartEdit, key.id]);
  const finish = useCallback(
    (lang: string, value: string, how: FinishHow) => onFinish(key, lang, value, how),
    [onFinish, key],
  );
  const resolve = useCallback(
    (lang: string, choice: ConflictChoice) => onResolve(key, lang, choice),
    [onResolve, key],
  );
  const showMeta =
    p.view.meta && (!!key.description || !!key.maxLength || (key.tags?.length ?? 0) > 0);
  const selected = new Set(p.selectedLangs ? p.selectedLangs.split(',') : []);
  const ownIds = rows.filter((r) => r.kind !== 'source').map((r) => pairId(key.id, r.lang));
  const state = checkState(new Set([...selected].map((l) => pairId(key.id, l))), ownIds);
  return (
    <div
      role="rowgroup"
      aria-label={key.identifier}
      data-testid="key-block"
      data-key-id={key.id}
      className="grid border-b border-slate-200 dark:border-lx-line"
      style={{ gridTemplateColumns: `${p.keyColumnWidth}px 1fr` }}
    >
      {/* ED-20: the key column is visual (a "rowspan" over the language rows);
          every language row names the key itself and is described by it. */}
      <div
        id={keyColumnId(key.id)}
        aria-hidden="true"
        className="sticky left-0 z-10 border-r border-slate-200 bg-white dark:border-lx-line dark:bg-lx-surface"
      >
        <div className="sticky px-3 py-1.5" style={{ top: GRID_HEADER_HEIGHT }}>
          <div className="flex items-start gap-1.5">
            {p.onToggleKey && ownIds.length > 0 && (
              <input
                type="checkbox"
                tabIndex={-1}
                data-testid="key-select"
                aria-label={t('selectKey', { id: key.identifier })}
                checked={state === 'all'}
                ref={(el) => {
                  if (el) el.indeterminate = state === 'some';
                }}
                onChange={() => p.onToggleKey!(ownIds)}
                className="mt-0.5"
              />
            )}
            <div
              className="break-all font-mono text-xs text-slate-800 dark:text-slate-100"
              data-testid="key-identifier"
            >
              {key.identifier}
            </div>
          </div>
          {key.variant && (
            <span
              data-testid="variant-badge"
              title={t('variantBadgeHint')}
              className="mt-0.5 mr-1 inline-block rounded bg-pink-50 px-1 text-[11px] text-pink-800 dark:bg-pink-950/60 dark:text-pink-300"
            >
              {t('variantBadge')}
            </span>
          )}
          {pluralOf(key) && (
            <span
              data-testid="plural-badge"
              title={t('pluralBadgeHint')}
              className="mt-0.5 mr-1 inline-block rounded bg-violet-50 px-1 text-[11px] text-violet-800 dark:bg-violet-950/60 dark:text-violet-300"
            >
              {pluralOf(key)!.group.ordinal ? t('ordinalBadge') : t('pluralBadge')}
            </span>
          )}
          {(key.duplicates ?? 0) > 1 && (
            <span
              data-testid="dup-badge"
              className="mt-0.5 inline-block rounded bg-amber-50 px-1 text-[11px] text-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
            >
              {t('dupBadge', { n: key.duplicates! })}
            </span>
          )}
          {showMeta && (
            <div
              data-testid="key-meta"
              className="mt-1 space-y-1 text-[11px] text-slate-500 dark:text-slate-400"
            >
              {key.description && <p className="line-clamp-2">{key.description}</p>}
              <div className="flex flex-wrap gap-1">
                {key.maxLength ? (
                  <span className="rounded bg-slate-100 px-1 text-slate-600 dark:bg-lx-surface-subtle dark:text-slate-300">
                    {t('maxLengthShort', { n: key.maxLength })}
                  </span>
                ) : null}
                {(key.tags || []).map((t) => (
                  <span
                    key={t}
                    className="rounded bg-sky-50 px-1 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300"
                  >
                    {t}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="min-w-0">
        {rows.map((r, i) => (
          <LanguageRow
            key={r.lang}
            rowIndex={p.rowIndex + i}
            row={r}
            keyData={key}
            source={p.source}
            view={p.view}
            focused={p.focusLang === r.lang}
            tabbable={p.tabLang === r.lang}
            editing={p.editingLang === r.lang}
            save={p.saves[posId({ type: 'cell', keyId: key.id, lang: r.lang })]}
            onFocusRow={focusRow}
            onStartEdit={startEdit}
            onFinish={finish}
            onResolve={resolve}
            editor={p.editingLang === r.lang ? p.editor : undefined}
            selected={selected.has(r.lang)}
          />
        ))}
      </div>
    </div>
  );
});

const LanguageRow = memo(function LanguageRow({
  rowIndex,
  row,
  keyData,
  source,
  view,
  focused,
  tabbable,
  editing,
  save,
  onFocusRow,
  onStartEdit,
  onFinish,
  onResolve,
  editor,
  selected,
}: {
  rowIndex: number;
  selected: boolean;
  row: KeyRow;
  keyData: CatalogKey;
  source: string;
  view: ViewSettings;
  focused: boolean;
  tabbable: boolean;
  editing: boolean;
  save?: SaveEntry;
  onFocusRow: (lang: string) => void;
  onStartEdit: (lang: string) => void;
  onFinish: (lang: string, value: string, how: FinishHow) => void;
  onResolve: (lang: string, choice: ConflictChoice) => void;
  editor?: EditorExtras;
}) {
  const t = useEditorT();
  countRender('LanguageRow');
  const isSource = row.kind === 'source';
  const [draft, setDraft] = useState<string | null>(null);
  useEffect(() => {
    if (!editing) setDraft(null);
  }, [editing]);
  const stored = save?.value ?? keyData.translations[row.lang] ?? '';
  const value = editing && draft !== null ? draft : stored;
  const content = rowContent(keyData, row.lang);
  const sourceText = rowSource(keyData, row.lang, source);
  const plural = content.plural;
  const missing = plural ? pluralGapsFor(plural, row.lang, plural.active[row.lang], value) : [];
  const missingLabel = missing.length ? t('pluralMissing', { list: missing.join(', ') }) : '';
  const variant = keyData.variant;
  // ED-17: open comments of the key this row edits (its language + key-level).
  const realRow = resolveRow(keyData, row.lang);
  const openComments = rowOpenComments(realRow.openComments, row.lang);
  // ED-19: others editing this exact cell.
  const others = useContext(PresenceContext)[cellId(realRow.id, row.lang)];
  const readOnly = !useContext(EditAccessContext)(row.lang);
  const switchTab = useContext(PluralTabContext);
  const meta = save
    ? { ...keyData.meta[row.lang], contentStatus: save.status }
    : keyData.meta[row.lang];
  const status = rowStatus(value, meta, isSource);
  const flags = rowFlags({
    value,
    source: sourceText,
    meta,
    isSource,
    maxLength: keyData.maxLength,
  });
  const glossary = useContext(GlossaryContext);
  const rowTerms = isSource ? glossary : termsForLanguage(glossary, row.lang);
  // Glossary warnings show in the cell even when not focused (never blocking).
  const termFindings = isSource ? [] : glossaryFindings(sourceText, value, rowTerms);
  const findings =
    focused || editing
      ? [
          ...liveChecks({
            source: sourceText,
            value,
            isSource,
            maxLength: keyData.maxLength,
            lang: row.lang,
          }),
          ...termFindings,
        ]
      : termFindings;
  const hints = focused && !editing && sourceText ? glossaryHits(sourceText, rowTerms) : [];
  const failed = save?.state === 'failed';
  const clamped = view.clamp && !focused && !editing;
  const pad = view.density === 'comfortable' ? 'py-2' : 'py-1';
  return (
    <div
      tabIndex={tabbable ? 0 : -1}
      data-testid="lang-row"
      data-row-id={posId({ type: 'cell', keyId: keyData.id, lang: row.lang })}
      data-lang={row.lang}
      data-kind={row.kind}
      data-status={status}
      data-clamped={clamped ? 'true' : 'false'}
      data-save={save?.state ?? 'idle'}
      data-selected={selected ? 'true' : undefined}
      data-readonly={readOnly ? 'true' : undefined}
      aria-readonly={readOnly || undefined}
      role="row"
      aria-rowindex={rowIndex}
      aria-label={`${rowLabel({
        identifier: keyData.identifier,
        lang: row.lang,
        sourceLabel: isSource ? t('sourceLabel') : undefined,
        status: t(`status.${status}`),
        value,
        emptyLabel: t('emptyValue'),
      })}${selected ? ` (${t('selectedLabel')})` : ''}${readOnly ? ` (${t('readOnlyLabel')})` : ''}${
        missingLabel ? ` (${missingLabel})` : ''
      }`}
      aria-describedby={keyColumnId(keyData.id)}
      aria-selected={selected}
      onFocus={(e) => {
        if (e.target === e.currentTarget) onFocusRow(row.lang);
      }}
      onDoubleClick={() => onStartEdit(row.lang)}
      className={`border-l-[3px] ${failed ? 'border-l-rose-600' : STRIP[status]} px-3 ${pad} outline-none focus:ring-2 focus:ring-inset focus:ring-sky-500 ${
        failed
          ? 'bg-rose-50 dark:bg-rose-950/40'
          : selected
            ? 'bg-sky-50 dark:bg-sky-950/40'
            : isSource
              ? 'bg-slate-50 dark:bg-lx-surface-subtle/60'
              : 'bg-white dark:bg-lx-surface'
      } ${row.kind === 'outside' ? 'opacity-75' : ''} border-b border-b-slate-100 last:border-b-0 dark:border-b-lx-line/60`}
    >
      <div role="gridcell" aria-colindex={2}>
        {view.chrome && (
          <div
            className="mb-0.5 flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400"
            data-testid="row-chrome"
          >
            <span className="font-mono font-medium text-slate-700 dark:text-slate-200">
              {row.lang}
            </span>
            <span
              className={`inline-block h-2 w-2 rounded-full ${DOT[status]}`}
              title={t(`status.${status}`)}
              aria-label={t(`status.${status}`)}
              role="img"
            />
            {isSource && (
              <span className="rounded bg-slate-200 px-1 text-slate-600 dark:bg-lx-surface-subtle dark:text-slate-300">
                {t('sourceLabel')}
              </span>
            )}
            {readOnly && (
              <span
                data-testid="row-readonly"
                className="rounded bg-slate-200 px-1 text-slate-600 dark:bg-lx-surface-subtle dark:text-slate-300"
              >
                {t('readOnlyLabel')}
              </span>
            )}
            {row.kind === 'outside' && <span className="italic">{t('outsideLabel')}</span>}
            {others?.map((p) => (
              <span
                key={p.userId}
                data-testid="row-presence"
                role="img"
                aria-label={t('rowPresence', { name: p.name })}
                title={t('rowPresence', { name: p.name })}
                className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-semibold text-white"
              >
                {initials(p.name)}
              </span>
            ))}
            {openComments > 0 && (
              <span
                data-testid="row-comments"
                role="img"
                aria-label={t('rowComments', { count: openComments })}
                title={t('rowComments', { count: openComments })}
                className="text-sky-700 dark:text-sky-300"
              >
                💬 {openComments}
              </span>
            )}
            <span
              data-testid="char-count"
              className={
                flags.lengthState === 'over'
                  ? 'text-rose-600 dark:text-rose-400'
                  : flags.lengthState === 'warn'
                    ? 'text-amber-600 dark:text-amber-400'
                    : ''
              }
            >
              {keyData.maxLength ? `${flags.length} / ${keyData.maxLength}` : flags.length}
            </span>
            {flags.placeholdersOk !== null && (
              <span
                data-testid="placeholder-check"
                role="img"
                aria-label={flags.placeholdersOk ? t('placeholdersOk') : t('placeholdersBad')}
                title={flags.placeholdersOk ? t('placeholdersOk') : t('placeholdersBad')}
                className={
                  flags.placeholdersOk
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }
              >
                {flags.placeholdersOk ? '{✓}' : '{✗}'}
              </span>
            )}
            {flags.stale && (
              <span
                role="img"
                data-testid="flag-stale"
                aria-label={t('flagStale')}
                title={t('flagStale')}
              >
                ↻
              </span>
            )}
            {flags.issue && (
              <span
                role="img"
                data-testid="flag-issue"
                aria-label={t('flagIssue')}
                title={t('flagIssue')}
                className="text-rose-600 dark:text-rose-400"
              >
                ⚠
              </span>
            )}
            {flags.lengthState === 'over' && (
              <span
                role="img"
                data-testid="flag-over-length"
                aria-label={t('flagOverLength')}
                title={t('flagOverLength')}
                className="text-rose-600 dark:text-rose-400"
              >
                ⤢
              </span>
            )}
          </div>
        )}
        {variant && (
          <div
            role="tablist"
            aria-label={t('variantTabs')}
            data-testid="variant-tabs"
            className="mb-0.5 flex flex-wrap gap-1 text-[11px]"
          >
            {variant.variants.map((v) => {
              const on = variant.active[row.lang] === v;
              return (
                <button
                  key={v}
                  type="button"
                  role="tab"
                  tabIndex={-1}
                  aria-selected={on}
                  data-variant={v}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.stopPropagation();
                    switchTab(keyData.id, row.lang, { variant: v });
                  }}
                  className={`rounded px-1.5 ${
                    on
                      ? 'bg-pink-600 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-lx-surface-subtle dark:text-slate-200 dark:hover:bg-lx-surface-hover'
                  }`}
                >
                  {variantName(t, v)}
                </button>
              );
            })}
          </div>
        )}
        {plural && (
          <div
            role="tablist"
            aria-label={t('pluralTabs')}
            data-testid="plural-tabs"
            className="mb-0.5 flex flex-wrap gap-1 text-[11px]"
          >
            {plural.tabs[row.lang].map((cat) => {
              const on = plural.active[row.lang] === cat;
              const filled = !!(on ? value : plural.group.forms[cat]?.translations[row.lang]);
              const required = plural.required[row.lang].includes(cat);
              return (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  tabIndex={-1}
                  aria-selected={on}
                  data-category={cat}
                  data-filled={filled ? 'true' : 'false'}
                  title={required ? t('pluralRequired') : t('pluralOptional')}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.stopPropagation();
                    switchTab(keyData.id, row.lang, { pluralId: content.id, cat });
                  }}
                  className={`rounded px-1.5 font-mono ${
                    on
                      ? 'bg-violet-600 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-lx-surface-subtle dark:text-slate-200 dark:hover:bg-lx-surface-hover'
                  } ${!filled && required && !on ? 'ring-1 ring-inset ring-amber-400' : ''} ${
                    required ? '' : 'italic'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        )}
        {missingLabel && (
          <span
            data-testid="missing-plural"
            title={t('pluralMissingHint')}
            className="mb-0.5 inline-block rounded bg-amber-50 px-1 text-[11px] font-medium text-amber-900 dark:bg-amber-950/60 dark:text-amber-200"
          >
            {missingLabel}
          </span>
        )}
        {editing ? (
          <CellEditor
            initial={editor?.initial ?? value}
            label={`${keyData.identifier} · ${row.lang}`}
            source={sourceText}
            onChange={setDraft}
            onFinish={(v, how) => onFinish(row.lang, v, how)}
            onAssist={editor?.onAssist}
            onAi={editor?.onAi}
            command={editor?.command}
          />
        ) : value ? (
          <div className="relative">
            <p
              data-testid="row-value"
              className={`whitespace-pre-wrap break-words ${isSource ? 'text-slate-600 dark:text-slate-300' : 'text-slate-900 dark:text-lx-ink'} ${
                clamped ? 'line-clamp-3' : ''
              }`}
            >
              {hasIcu(value) ? (
                <IcuText text={value} />
              ) : isSource && glossary.length > 0 ? (
                glossarySegments(value, glossary).map((seg, i) =>
                  seg.terms.length > 0 ? (
                    <span
                      key={i}
                      data-testid="glossary-term"
                      title={seg.terms.map((term) => termHint(t, term)).join('\n')}
                      className="underline decoration-sky-500 decoration-dotted decoration-2 underline-offset-2"
                    >
                      {seg.text}
                    </span>
                  ) : (
                    <Chips key={i} text={seg.text} />
                  ),
                )
              ) : (
                <Chips text={value} />
              )}
            </p>
            {clamped && likelyOverflows(value) && (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-4 bg-gradient-to-t from-white dark:from-lx-surface" />
            )}
          </div>
        ) : (
          <p data-testid="row-placeholder" className="italic text-slate-600 dark:text-slate-400">
            {readOnly ? t('emptyReadOnly') : isSource ? t('emptySource') : t('emptyTarget')}
          </p>
        )}
        {plural && (focused || editing) && (
          <p
            data-testid="plural-preview"
            className="mt-1 text-[11px] text-slate-500 dark:text-slate-400"
          >
            {t('pluralPreview')}{' '}
            {pluralPreview(
              row.lang,
              { ...formValues(plural, row.lang), [plural.active[row.lang]]: value },
              plural.group.ordinal,
            )
              .map((p) => `${p.count}: ${p.text || '—'}`)
              .join(' · ')}
          </p>
        )}
        {hints.length > 0 && (
          <ul
            data-testid="glossary-hints"
            aria-label={t('glossaryHints')}
            className="mt-1 space-y-0.5 text-[11px] text-sky-800 dark:text-sky-300"
          >
            {hints.map((term) => (
              <li key={term.id}>
                <span className="font-medium">{term.sourceTerm}</span> → {termHint(t, term)}
              </li>
            ))}
          </ul>
        )}
        {findings.length > 0 && (
          <ul data-testid="row-findings" className="mt-1 space-y-0.5 text-[11px]">
            {findings.map((f, i) => (
              <li
                key={`${f.code}-${i}`}
                data-code={f.code}
                data-severity={f.severity}
                className={
                  f.severity === 'error'
                    ? 'text-rose-700 dark:text-rose-300'
                    : 'text-amber-700 dark:text-amber-300'
                }
              >
                {f.severity === 'error' ? '✗ ' : '! '}
                {findingMessage(t, f)}
              </li>
            ))}
          </ul>
        )}
        {save?.state === 'conflict' && save.conflict && (
          <div
            data-conflict
            role="group"
            aria-label={t('conflictLabel')}
            data-testid="conflict-popover"
            className="mt-1 rounded border border-amber-300 bg-amber-50 p-2 text-[12px] text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-200"
          >
            <p role="alert">{conflictTitleText(t, save.conflict.author)}</p>
            <p className="mt-1">
              <span className="font-medium">{t('conflictTheirs')}:</span>{' '}
              <span data-testid="conflict-their-value" className="whitespace-pre-wrap">
                {save.conflict.theirs}
              </span>
            </p>
            <div className="mt-1.5 flex gap-1.5">
              {(
                [
                  ['mine', t('conflictMine')],
                  ['theirs', t('conflictTheirs')],
                  ['merge', t('conflictMerge')],
                ] as const
              ).map(([choice, label]) => (
                <button
                  key={choice}
                  type="button"
                  data-testid={`conflict-${choice}`}
                  className="rounded border border-amber-400 bg-white px-2 py-0.5 hover:bg-amber-100 dark:border-amber-700 dark:bg-lx-surface dark:text-amber-100 dark:hover:bg-amber-900/50"
                  onClick={(e) => {
                    e.stopPropagation();
                    onResolve(row.lang, choice);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
        {save && save.state !== 'conflict' && (
          <p
            data-testid="save-indicator"
            role={failed ? 'alert' : undefined}
            className={`mt-0.5 text-[11px] ${failed ? 'text-rose-700 dark:text-rose-300' : 'text-slate-500 dark:text-slate-400'}`}
          >
            {save.state === 'pending'
              ? t('saving')
              : save.state === 'saved'
                ? t('rowSaved')
                : t('rowSaveFailed')}
          </p>
        )}
      </div>
    </div>
  );
});

/**
 * The active row's editor: CodeMirror (lazy chunk), with a plain textarea
 * while the chunk loads so typing never waits on the network.
 */
function CellEditor(props: CellEditorProps) {
  const latest = useRef(props.initial);
  const onChange = (v: string) => {
    latest.current = v;
    props.onChange(v);
  };
  return (
    <Suspense fallback={<TextareaEditor {...props} onChange={onChange} />}>
      <CmEditor {...props} initial={latest.current} onChange={onChange} />
    </Suspense>
  );
}

/** Fallback editor while CodeMirror loads: auto-growing textarea, same keys. */
function TextareaEditor({
  initial,
  label,
  onChange,
  onFinish,
  onAssist,
  onAi,
  command,
}: CellEditorProps) {
  const t = useEditorT();
  const [value, setValue] = useState(initial);
  const applied = useRef(command?.n ?? 0);
  useEffect(() => {
    if (!command || command.n === applied.current) return;
    applied.current = command.n;
    const el = ref.current!;
    const next =
      command.mode === 'replace'
        ? command.text
        : el.value.slice(0, el.selectionStart) + command.text + el.value.slice(el.selectionEnd);
    setValue(next);
    onChange(next);
  }, [command, onChange]);
  const done = useRef(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  // Swapped out for CodeMirror: never treat the unmount as a blur-save.
  useLayoutEffect(
    () => () => {
      done.current = true;
    },
    [],
  );
  const finish = (how: FinishHow) => {
    if (done.current) return;
    done.current = true;
    onFinish(value, how);
  };
  const lines = Math.min(12, Math.max(1, value.split('\n').length));
  return (
    <textarea
      ref={ref}
      aria-label={label}
      title={t('editHint')}
      data-testid="row-editor"
      rows={lines}
      value={value}
      onChange={(e) => {
        setValue(e.target.value);
        onChange(e.target.value);
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        const digit = /^Digit([1-9])$/.exec(e.code);
        if (digit && e.altKey && !e.shiftKey && !e.metaKey && !e.ctrlKey && onAssist) {
          e.preventDefault();
          onAssist(Number(digit[1]));
        } else if (isAiCombo(e) && onAi) {
          e.preventDefault();
          onAi();
        } else if (e.key === 'Enter' && e.altKey && !e.shiftKey) {
          e.preventDefault();
          finish('draft');
        } else if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          finish('enter');
        } else if (e.key === 'Escape') {
          e.preventDefault();
          finish('cancel');
        }
      }}
      onBlur={() => finish('blur')}
      className="w-full resize-none rounded border border-sky-400 bg-white px-1.5 py-1 text-sm text-lx-ink outline-none dark:border-sky-500 dark:bg-lx-surface"
    />
  );
}
