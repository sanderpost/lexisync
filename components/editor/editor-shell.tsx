'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Lock, Tag } from 'lucide-react';
import { RELEASE_CHANGE_EVENT } from '@/components/project-layout-chrome';
import { PANE_LIMITS } from '@/lib/editor-v2/layout';
import { resolveLanguages, sourcePlusOne } from '@/lib/editor-v2/view-settings';
import {
  SHORTCUTS,
  findShortcut,
  formatCombo,
  isTypingTarget,
  type ShortcutId,
} from '@/lib/editor-v2/shortcuts';
import { registerPaletteActions } from '@/components/palette-registry';
import {
  parseConflict,
  popUndo,
  pushUndo,
  type SaveConflict,
  type UndoEntry,
} from '@/lib/editor-v2/undo-stack';
import {
  hasFilters,
  percent,
  readFilters,
  writeFilters,
  type EditorFilters,
} from '@/lib/editor-v2/filter-url';
import { useEditorLocale, useEditorT } from './use-editor-t';
import { shortcutLabel, spaceKeyName, withChord } from '@/lib/editor-v2/i18n/format';
import { aiReadyText, bulkResultText, jobStartedText } from '@/lib/editor-v2/i18n/format';
import { EditorRightPanel, type PanelTab } from './editor-right-panel';
import { ContentVariantGrid } from './content-variant-grid';
import { KeyHistoryPanel } from './key-history-panel';
import { KeyCommentsPanel } from './key-comments-panel';
import { useKeyComments } from './use-key-comments';
import { openCommentCounts, type CommentDto } from '@/lib/editor-v2/comments';
import { useKeyHistory } from './use-key-history';
import {
  catalogPatchesAfterRestore,
  otherLanguages,
  staleSourceDiff,
  timeline,
  type OtherLanguage,
  type TimelineEntry,
} from '@/lib/editor-v2/history';
import { EditorSidebar } from './editor-sidebar';
import { EditorStatusBar, type SaveState } from './editor-statusbar';
import { EditorTopBar } from './editor-topbar';
import { AddKeyDialog } from './add-key-dialog';
import { PublishDialog } from './publish-dialog';
import {
  addKeyFilterAdjustments,
  focusLangAfterAdd,
  type AddKeyRequest,
} from '@/lib/editor-v2/add-key';
import { KeyContextPanel } from './key-context-panel';
import { KeyScreenshots } from './key-screenshots';
import { useLiveUpdates } from './use-live-updates';
import {
  cellId,
  mergeDeferred,
  planMerge,
  presenceByCell,
  type CellChange,
} from '@/lib/editor-v2/live';
import {
  LanguageGrid,
  type AssistCommand,
  type SaveAssist,
  type SaveStatus,
} from './language-grid';
import { AssistPanel } from './assist-panel';
import { useAiSuggestion, useAssist } from './use-assist';
import { withAiSuggestions } from '@/lib/editor-v2/ai-assist';
import type { Suggestion } from '@/lib/editor-v2/assist';
import { ShortcutHelp, isMacPlatform } from './shortcut-help';
import { PaneSplitter } from './pane-splitter';
import { buildCatalogParams, useCatalog, type CatalogKey, type CatalogQuery } from './use-catalog';
import { BulkBar } from './bulk-bar';
import { PropagateOffer, type PropagateOfferState } from './propagate-offer';
import { useTranslateJob } from './use-translate-job';
import { useGlossary } from './use-glossary';
import {
  expandPairs,
  parsePluralId,
  projectPlurals,
  viewPairIds,
  type PluralCategory,
} from '@/lib/editor-v2/plurals';
import type { EditorAccess } from '@/lib/editor-v2/access';
import { keyIndex, parseContextId, projectVariants, resolveRow } from '@/lib/editor-v2/variants';
import { GlossaryQuickAdd, type QuickAddState, type QuickAddValue } from './glossary-quick-add';
import {
  SELECTION_MAX,
  parsePairId,
  pruneSelection,
  selectionSummary,
  visiblePairs,
  type BulkAction,
} from '@/lib/editor-v2/selection';
import { usePaneLayout } from './use-pane-layout';
import { useStatusCounts } from './use-status-counts';
import { useViewSettings } from './use-view-settings';
import { PresetLanguagePicker, ViewSettingsPopover } from './view-settings-popover';

/**
 * Editor v2 shell (ED-1), behind NEXT_PUBLIC_EDITOR_V2. Three panes that fill
 * the viewport below the app header: filter sidebar | grid | right panel,
 * with draggable + keyboard-resizable splitters persisted per user, a
 * compact top bar and a bottom status bar.
 *
 * Quality, Intelligence, Releases and CDN & audit are their own routes
 * (ED-22, /projects/[id]/…); the top bar links to them as tabs.
 */
type ShellProps = { projectId: string; userId?: string | null; access?: EditorAccess };

export function EditorShell({ projectId, userId, access }: ShellProps) {
  return <EditorWorkspace projectId={projectId} userId={userId} access={access} />;
}

function EditorWorkspace({ projectId, userId, access }: ShellProps) {
  const t = useEditorT();
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [top, setTop] = useState(0);
  const { layout, update } = usePaneLayout(userId);
  const { view, setView } = useViewSettings(projectId, userId);
  const [popover, setPopover] = useState<'view' | 'preset' | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState<CatalogQuery>({
    q: '',
    namespace: '',
    status: 'all',
    language: '',
  });
  useEffect(() => {
    const q = searchInput.trim();
    if (q.length === 1) return;
    const id = window.setTimeout(
      () => setQuery((prev) => (prev.q === q ? prev : { ...prev, q })),
      250,
    );
    return () => window.clearTimeout(id);
  }, [searchInput]);

  // ED-6 filters, persisted in the URL next to the view settings.
  const [filters, setFilters] = useState<EditorFilters>(() =>
    readFilters(typeof window === 'undefined' ? '' : window.location.search),
  );
  useEffect(() => {
    const url = new URL(window.location.href);
    const next = writeFilters(url.search, filters);
    if (next !== url.search) {
      url.search = next;
      window.history.replaceState(window.history.state, '', url.toString());
    }
  }, [filters]);
  const flagKey = filters.flags.join(',');
  // P2-12: ?task= shows only that task's keys, with its progress.
  // UX-04: ?release= filters to an open release or enters frozen-release hotfix pin mode.
  // Read after mount: the server render has no window, and hydration keeps that state.
  const [taskId, setTaskId] = useState('');
  const [releaseName, setReleaseName] = useState('');
  const [republishingRelease, setRepublishingRelease] = useState(false);
  const [releaseFeedback, setReleaseFeedback] = useState<{
    kind: 'ok' | 'err';
    text: string;
  } | null>(null);
  useEffect(() => {
    const readParams = () => {
      const p = new URLSearchParams(window.location.search);
      setTaskId(p.get('task')?.trim() || '');
      setReleaseName(p.get('release')?.trim() || '');
    };
    readParams();
    const onReleaseChange = (e: Event) => {
      const detail = (e as CustomEvent<{ release?: string }>).detail;
      setReleaseName(
        typeof detail?.release === 'string'
          ? detail.release
          : new URLSearchParams(window.location.search).get('release')?.trim() || '',
      );
      setReleaseFeedback(null);
    };
    window.addEventListener('popstate', readParams);
    window.addEventListener(RELEASE_CHANGE_EVENT, onReleaseChange);
    return () => {
      window.removeEventListener('popstate', readParams);
      window.removeEventListener(RELEASE_CHANGE_EVENT, onReleaseChange);
    };
  }, []);
  type TaskBanner = {
    type: 'translate' | 'review';
    languageCode: string;
    deadline: string;
    progress: { done: number; total: number; percent: number };
  };
  const [taskBanner, setTaskBanner] = useState<TaskBanner | 'missing' | null>(null);
  const locale = useEditorLocale();
  const catalogQuery = useMemo<CatalogQuery>(() => {
    const base: CatalogQuery =
      (!filters.status && !flagKey) || !filters.lang
        ? query
        : {
            ...query,
            status: filters.status ?? 'all',
            language: filters.lang,
            flags: flagKey ? flagKey.split(',') : [],
          };
    return {
      ...base,
      ...(taskId ? { task: taskId } : {}),
      ...(releaseName ? { release: releaseName } : {}),
    };
  }, [query, filters.status, filters.lang, flagKey, taskId, releaseName]);

  const catalog = useCatalog(projectId, catalogQuery);
  const isFrozenRelease = Boolean(releaseName && catalog.release?.status === 'frozen');
  const isOpenRelease = Boolean(releaseName && catalog.release?.status === 'open');

  const clearReleaseContext = useCallback(() => {
    setReleaseName('');
    setReleaseFeedback(null);
    const url = new URL(window.location.href);
    url.searchParams.delete('release');
    window.history.replaceState(window.history.state, '', url.toString());
    window.dispatchEvent(new CustomEvent(RELEASE_CHANGE_EVENT, { detail: { release: '' } }));
  }, []);

  const republishFrozenRelease = useCallback(async () => {
    if (!releaseName) return;
    setRepublishingRelease(true);
    setReleaseFeedback(null);
    try {
      const res = await fetch('/api/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, version: releaseName }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        unchanged?: boolean;
      };
      if (!res.ok) {
        setReleaseFeedback({
          kind: 'err',
          text: body.error || t('releaseEditor.republishFailed', { name: releaseName }),
        });
        return;
      }
      setReleaseFeedback({
        kind: 'ok',
        text: body.unchanged
          ? t('publishUnchanged', { version: releaseName })
          : t('releaseEditor.republished', { name: releaseName }),
      });
    } catch {
      setReleaseFeedback({
        kind: 'err',
        text: t('releaseEditor.republishFailed', { name: releaseName }),
      });
    } finally {
      setRepublishingRelease(false);
    }
  }, [projectId, releaseName, t]);
  const [pendingSaves, setPendingSaves] = useState(0);
  const [lastSaveFailed, setLastSaveFailed] = useState(false);
  const [message, setMessage] = useState('');
  const [publishOpen, setPublishOpen] = useState(false);
  useEffect(() => {
    if (!taskId) {
      setTaskBanner(null);
      return;
    }
    let alive = true;
    fetch('/api/projects/' + projectId + '/tasks/' + taskId, { cache: 'no-store' })
      .then(async (res) => {
        if (!alive) return;
        if (!res.ok) {
          setTaskBanner('missing');
          return;
        }
        const body = (await res.json()) as { task?: TaskBanner };
        setTaskBanner(body.task ?? 'missing');
      })
      .catch(() => {
        if (alive) setTaskBanner('missing');
      });
    return () => {
      alive = false;
    };
  }, [projectId, taskId, pendingSaves]);

  // Fill the viewport below whatever sits above the shell (app header).
  useLayoutEffect(() => {
    const measure = () => {
      const el = rootRef.current;
      if (!el) return;
      setTop(Math.max(0, Math.round(el.getBoundingClientRect().top + window.scrollY)));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const toggleSidebar = useCallback(
    () => update({ sidebarCollapsed: !layout.sidebarCollapsed }),
    [layout.sidebarCollapsed, update],
  );
  const togglePanel = useCallback(
    () => update({ panelCollapsed: !layout.panelCollapsed }),
    [layout.panelCollapsed, update],
  );

  const refLang = catalog.project?.referenceLng || catalog.languages[0]?.code || 'en';
  // ED-14: plural groups become one view key; tabs choose the form per language.
  const [pluralTabs, setPluralTabs] = useState<Record<string, PluralCategory>>({});
  // ED-15: gender context keys then become one row key with variant tabs.
  const [variantTabs, setVariantTabs] = useState<Record<string, string>>({});
  const viewKeys = useMemo(() => {
    const languages = catalog.languages.map((l) => l.code);
    const plurals = projectPlurals(catalog.keys, { languages, source: refLang, tabs: pluralTabs });
    return projectVariants(plurals, { languages, source: refLang, tabs: variantTabs });
  }, [catalog.keys, catalog.languages, refLang, pluralTabs, variantTabs]);
  const plIndex = useMemo(() => keyIndex(viewKeys), [viewKeys]);
  const onPluralTab = useCallback((keyId: string, lang: string, cat: PluralCategory) => {
    setPluralTabs((t) => ({ ...t, [`${keyId}|${lang}`]: cat }));
  }, []);
  const onVariantTab = useCallback((rowId: string, lang: string, variant: string) => {
    setVariantTabs((t) => ({ ...t, [`${rowId}|${lang}`]: variant }));
  }, []);
  const targetLangs = useMemo(
    () =>
      catalog.languages
        .filter((l) => l.code !== refLang)
        .map((l) => ({ code: l.code, name: l.name || l.code })),
    [catalog.languages, refLang],
  );
  const { visible: visibleTargets, hidden: hiddenTargets } = useMemo(
    () =>
      resolveLanguages(
        view,
        refLang,
        catalog.languages.map((l) => l.code),
      ),
    [view, refLang, catalog.languages],
  );

  const allLangs = useMemo(() => catalog.languages.map((l) => l.code), [catalog.languages]);
  const filterLang =
    filters.lang && allLangs.includes(filters.lang)
      ? filters.lang
      : (visibleTargets[0] ?? (catalog.project ? refLang : ''));
  // A hand-written URL with filters but no flang: apply once languages are known.
  useEffect(() => {
    if (hasFilters(filters) && !filters.lang && filterLang) {
      setFilters((f) => ({ ...f, lang: filterLang }));
    }
  }, [filters, filterLang]);
  const [countsTick, setCountsTick] = useState(0);
  const counts = useStatusCounts(projectId, filterLang, query.namespace, countsTick);

  const applyPreset = useCallback(
    (code: string) => {
      setView((v) => sourcePlusOne(v, code));
      setPopover(null);
    },
    [setView],
  );

  const [helpOpen, setHelpOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<PanelTab>('context');
  const [describeTick, setDescribeTick] = useState(0);
  const editDescription = useCallback(() => {
    update({ panelCollapsed: false });
    setPanelTab('context');
    setDescribeTick((n) => n + 1);
  }, [update]);

  // ED-23: search sits in the sidebar; '/' opens a collapsed sidebar first.
  const [searchFocusTick, setSearchFocusTick] = useState(0);
  const focusSearch = useCallback(() => {
    if (layout.sidebarCollapsed) update({ sidebarCollapsed: false });
    setSearchFocusTick((n) => n + 1);
  }, [layout.sidebarCollapsed, update]);
  useEffect(() => {
    if (searchFocusTick) searchRef.current?.focus();
  }, [searchFocusTick, layout.sidebarCollapsed]);

  // ED-21: Add key (toolbar button, Alt+N, palette).
  const [addKeyOpen, setAddKeyOpen] = useState(false);
  const [addKeyBusy, setAddKeyBusy] = useState(false);
  const [addKeyError, setAddKeyError] = useState('');
  const [focusRequest, setFocusRequest] = useState<{
    keyId: string;
    lang: string;
    n: number;
  } | null>(null);
  const addKeyReturn = useRef<HTMLElement | null>(null);
  const openAddKey = useCallback(() => {
    addKeyReturn.current = document.activeElement as HTMLElement | null;
    setAddKeyError('');
    setAddKeyOpen(true);
  }, []);
  const cancelAddKey = useCallback(() => {
    setAddKeyOpen(false);
    addKeyReturn.current?.focus?.();
  }, []);

  // One dispatcher for global shortcuts and palette commands (ED-3).
  const runCommand = useCallback(
    (id: ShortcutId) => {
      if (id === 'view.toggleSidebar') toggleSidebar();
      else if (id === 'view.togglePanel') togglePanel();
      else if (id === 'view.settings') setPopover((p) => (p === 'view' ? null : 'view'));
      else if (id === 'view.presetSourcePlusOne') {
        if (targetLangs.length === 1) applyPreset(targetLangs[0].code);
        else if (targetLangs.length > 1) setPopover('preset');
      } else if (id === 'search.focus') focusSearch();
      else if (id === 'help.open') setHelpOpen(true);
      else if (id === 'meta.description') editDescription();
      else if (id === 'key.add') openAddKey();
    },
    [
      toggleSidebar,
      togglePanel,
      targetLangs,
      applyPreset,
      editDescription,
      focusSearch,
      openAddKey,
    ],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const sc = findShortcut(e, 'global', {
        singleKeys: view.singleKeys,
        typing: isTypingTarget(e.target),
      });
      if (!sc) return;
      e.preventDefault();
      runCommand(sc.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view.singleKeys, runCommand]);

  // Editor commands in the Cmd/Ctrl+K palette (+ ED-14 "Maak meervoud").
  const makePluralRef = useRef<() => void>(() => {});
  const makeVariantsRef = useRef<() => void>(() => {});
  useEffect(() => {
    const mac = isMacPlatform();
    return registerPaletteActions('editor-v2', [
      ...SHORTCUTS.filter((s) => s.palette).map((s) => ({
        id: `editor-v2:${s.id}`,
        label: shortcutLabel(t, s.id),
        hint: formatCombo(s.keys[0], mac, spaceKeyName(t)),
        run: () => runCommand(s.id),
      })),
      { id: 'editor-v2:plural.make', label: t('pluralMake'), run: () => makePluralRef.current() },
      {
        id: 'editor-v2:variant.make',
        label: t('variantMake'),
        run: () => makeVariantsRef.current(),
      },
    ]);
  }, [runCommand, t]);

  const [active, setActive] = useState<{ keyId: string; lang: string | null } | null>(null);
  const onActiveChange = useCallback((key: CatalogKey | null, lang: string | null) => {
    setActive(key ? { keyId: key.id, lang } : null);
  }, []);
  // The grid reports view keys; Assist, AI and the Context panel use the real key.
  const activeView = active ? viewKeys.find((k) => k.id === active.keyId) : undefined;
  const activeKey = activeView ? resolveRow(activeView, active?.lang ?? refLang) : undefined;
  const activeRealId = activeKey && !activeKey.isNew ? activeKey.id : null;

  // ED-16: Context panel (other languages, stale source diff) and History tab.
  const activeLang = active?.lang ?? null;
  const activeStale =
    !!activeKey && !!activeLang && activeLang !== refLang && !!activeKey.meta[activeLang]?.stale;
  const keyHistory = useKeyHistory(
    projectId,
    activeRealId,
    !layout.panelCollapsed && (panelTab === 'history' || (panelTab === 'context' && activeStale)),
  );
  const historyEntries = useMemo(
    () =>
      keyHistory.data && activeLang
        ? timeline(
            keyHistory.data.translationRevisions,
            activeLang,
            activeKey?.meta[activeLang]?.currentRevisionId,
          )
        : null,
    [keyHistory.data, activeLang, activeKey],
  );
  const others = useMemo(
    () =>
      activeKey
        ? otherLanguages({
            languages: allLangs,
            source: refLang,
            active: activeLang,
            hidden: hiddenTargets,
            translations: activeKey.translations,
          })
        : [],
    [activeKey, allLangs, refLang, activeLang, hiddenTargets],
  );
  const [revealed, setRevealed] = useState<Record<string, string[]>>({});

  // ED-17: comments of the focused key; fresh lists update the row icons.
  const { patchKey } = catalog;
  const onComments = useCallback(
    (keyId: string, list: CommentDto[]) =>
      patchKey(keyId, { openComments: openCommentCounts(list) }),
    [patchKey],
  );
  const keyComments = useKeyComments(
    projectId,
    activeRealId,
    !layout.panelCollapsed && panelTab === 'comments',
    onComments,
  );

  // ED-9 Assist for the active target row.
  const assistLang = active?.lang && active.lang !== refLang ? active.lang : null;
  const assist = useAssist(projectId, assistLang ? activeRealId : null, assistLang);
  const [assistCmd, setAssistCmd] = useState<AssistCommand | null>(null);
  // ED-10: single-key AI suggestion, merged into the Assist list.
  const aiCell = useAiSuggestion(projectId, assistLang ? activeRealId : null, assistLang);
  const suggestions = useMemo(
    () => (assist.data ? withAiSuggestions(assist.data.suggestions, aiCell.suggestions) : []),
    [assist.data, aiCell.suggestions],
  );
  const aiRequest = aiCell.request;
  const aiEnabled = !!assist.data?.aiEnabled;
  const requestAi = useCallback(async () => {
    if (!aiEnabled) {
      setMessage(t('aiUnavailable'));
      return;
    }
    setPanelTab('assist');
    setMessage(t('aiLoading'));
    const r = await aiRequest();
    if (typeof r === 'string') {
      setMessage(t(`aiError.${r}`));
      return;
    }
    const merged = withAiSuggestions(assist.data!.suggestions, r);
    setMessage(aiReadyText(t, merged.find((s) => s.kind === 'ai')?.n ?? null));
  }, [aiEnabled, aiRequest, assist.data]);
  const acceptSuggestion = useCallback(
    (s: Suggestion) => {
      if (!active?.lang) return;
      setAssistCmd((prev) => ({
        keyId: active.keyId,
        lang: active.lang!,
        mode: s.kind === 'glossary' ? 'insert' : 'replace',
        text: s.text,
        pick: s.pick,
        n: (prev?.n ?? 0) + 1,
      }));
      setMessage(s.n !== null ? t('assistTaken', { n: s.n }) : '');
    },
    [active],
  );
  const copyOther = useCallback(
    (o: OtherLanguage) => {
      if (!active?.lang) return;
      setAssistCmd((prev) => ({
        keyId: active.keyId,
        lang: active.lang!,
        mode: 'replace',
        text: o.value,
        n: (prev?.n ?? 0) + 1,
      }));
      setMessage(t('ctxCopied', { code: o.code }));
    },
    [active],
  );
  const onAssistKey = useCallback(
    (n: number) => {
      // ED-16: with the Context tab open, Alt+n copies language n from the panel.
      if (panelTab === 'context' && !layout.panelCollapsed) {
        const o = others.find((x) => x.n === n);
        if (!o) return setMessage(t('ctxNoOther', { n }));
        return copyOther(o);
      }
      const s = suggestions.find((x) => x.n === n);
      if (!s) {
        setMessage(t('assistNoSuggestion', { n }));
        return;
      }
      acceptSuggestion(s);
    },
    [suggestions, acceptSuggestion, panelTab, layout.panelCollapsed, others, copyOther],
  );
  const namespaceCounts = useMemo(
    () => Object.fromEntries(catalog.namespaceSummary.map((n) => [n.name, n.keyCount])),
    [catalog.namespaceSummary],
  );
  const { loadMore } = catalog;
  const onEndReached = useCallback(() => void loadMore(), [loadMore]);

  // ED-8: last known head per cell (saves to one cell run one after another,
  // each based on the revision the previous one created).
  const cells = useRef(
    new Map<string, { value: string; status: SaveStatus; rev: string | null }>(),
  );
  const queue = useRef(new Map<string, Promise<unknown>>());

  // ED-19: live updates from other users. The edited cell and cells with a
  // save in flight are deferred (local input is never overwritten; a later
  // save meets the server's conflict check); a change fetched before our own
  // last save of that cell is older than what we have and is dropped.
  const savedAt = useRef(new Map<string, number>());
  const deferred = useRef<{ change: CellChange; fetchedAt: number }[]>([]);
  const [editingCell, setEditingCell] = useState<string | null>(null);
  const editingCellRef = useRef<string | null>(null);
  editingCellRef.current = editingCell;
  const keysRef = useRef(catalog.keys);
  keysRef.current = catalog.keys;
  const { patchCell } = catalog;
  const mergeLive = useCallback(
    (incoming: { change: CellChange; fetchedAt: number }[]) => {
      const byId = new Map(keysRef.current.map((k) => [k.id, k]));
      const { apply, defer } = planMerge(mergeDeferred(deferred.current, incoming), {
        loaded: (keyId, lang) => {
          const k = byId.get(keyId);
          if (!k) return null;
          return lang in k.translations
            ? { value: k.translations[lang], meta: k.meta[lang] }
            : undefined;
        },
        blocked: (id) => id === editingCellRef.current || queue.current.has(id),
        savedAt: (id) => savedAt.current.get(id),
      });
      deferred.current = defer;
      for (const c of apply) patchCell(c.keyId, c.lang, c.value, c.meta);
      if (apply.length) setCountsTick((n) => n + 1);
    },
    [patchCell],
  );
  const mergeLiveRef = useRef(mergeLive);
  mergeLiveRef.current = mergeLive;
  const onLiveChanges = useCallback(
    (changes: CellChange[], fetchedAt: number) =>
      mergeLive(changes.map((change) => ({ change, fetchedAt }))),
    [mergeLive],
  );
  const onEditingChange = useCallback((key: CatalogKey | null, lang: string | null) => {
    setEditingCell(key && lang ? cellId(resolveRow(key, lang).id, lang) : null);
  }, []);
  // Editing ended: apply what was held back for that cell.
  useEffect(() => {
    if (deferred.current.length) mergeLiveRef.current([]);
  }, [editingCell]);
  const live = useLiveUpdates(projectId, !!catalog.project, editingCell, onLiveChanges);
  const presenceMap = useMemo(() => presenceByCell(live.presence), [live.presence]);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [toast, setToast] = useState<{ text: string; undo: boolean; n: number } | null>(null);
  const [undone, setUndone] = useState<{ keyId: string; lang: string; n: number } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 8000);
    return () => window.clearTimeout(t);
  }, [toast]);
  const showToast = (text: string, undo = false) =>
    setToast((prev) => ({ text, undo, n: (prev?.n ?? 0) + 1 }));

  type WriteResult =
    | {
        ok: true;
        changed: boolean;
        rev: string | null;
        before: { value: string; status: SaveStatus };
        /** The key written (ED-14: a new plural form gets its id here). */
        keyId?: string;
      }
    | { ok: false; conflict?: SaveConflict };

  function writeCell(
    key: { id: string; namespace: string; identifier: string },
    lang: string,
    value: string,
    status: SaveStatus,
    known: { value: string; status: SaveStatus; rev: string | null },
    base?: string | null,
    assist?: SaveAssist,
  ): Promise<WriteResult> {
    const id = `${key.id}:${lang}`;
    const run = async (): Promise<WriteResult> => {
      const head = cells.current.get(id) ?? known;
      setPendingSaves((n) => n + 1);
      try {
        const res = await fetch('/api/catalog', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId,
            namespace: key.namespace,
            identifier: key.identifier,
            languageCode: lang,
            value,
            contentStatus: status,
            baseRevisionId: base !== undefined ? base : head.rev,
            ...(assist ? { assist } : {}),
          }),
        });
        const body = (await res.json().catch(() => ({}))) as {
          currentRevisionId?: string | null;
          changed?: boolean;
          keyId?: string;
        };
        if (res.status === 409) {
          const c = parseConflict(body);
          if (c) {
            savedAt.current.set(id, Date.now());
            cells.current.set(id, { value: c.value, status: head.status, rev: c.revisionId });
            catalog.patchCell(key.id, lang, c.value, { currentRevisionId: c.revisionId });
            setLastSaveFailed(false);
            return {
              ok: false,
              conflict: { conflict: true, theirs: c.value, author: c.authorEmail },
            };
          }
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const rev = body.currentRevisionId ?? head.rev;
        savedAt.current.set(id, Date.now());
        cells.current.set(id, { value, status, rev });
        setLastSaveFailed(false);
        catalog.patchCell(key.id, lang, value, { contentStatus: status, currentRevisionId: rev });
        setCountsTick((n) => n + 1);
        return { ok: true, changed: body.changed !== false, rev, before: head, keyId: body.keyId };
      } catch {
        setLastSaveFailed(true);
        return { ok: false };
      } finally {
        setPendingSaves((n) => n - 1);
      }
    };
    const p: Promise<WriteResult> = (queue.current.get(id) ?? Promise.resolve())
      .then(run)
      .finally(() => {
        // Idle again: the patched catalog row is the source of truth.
        if (queue.current.get(id) === p) {
          queue.current.delete(id);
          cells.current.delete(id);
          // ED-19: changes held back while this save ran.
          if (deferred.current.length) mergeLiveRef.current([]);
        }
      });
    queue.current.set(id, p);
    return p;
  }

  async function saveCell(
    viewKey: CatalogKey,
    lang: string,
    value: string,
    status: SaveStatus = 'active',
    assist?: SaveAssist,
  ): Promise<boolean | SaveConflict> {
    // ED-14/15: a group saves its active variant/form; a missing form is created.
    const form = resolveRow(viewKey, lang);
    // UX-04: in frozen-release hotfix mode, edits write to the release pins API, never the working copy.
    if (isFrozenRelease) {
      const { isNew: _isNew, ...key } = form;
      setPendingSaves((n) => n + 1);
      setLastSaveFailed(false);
      try {
        const res = await fetch(
          `/api/projects/${encodeURIComponent(projectId)}/releases/${encodeURIComponent(releaseName)}/pins`,
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ keyId: key.id, languageCode: lang, value }),
          },
        );
        if (!res.ok) {
          setLastSaveFailed(true);
          showToast(t('releaseEditor.pinSaveFailed'));
          return false;
        }
        const body = (await res.json().catch(() => ({}))) as {
          pin?: { translationRevisionId?: string | null };
        };
        catalog.patchCell(key.id, lang, value, {
          origin: 'pin',
          contentStatus: 'active',
          reviewStatus: 'approved',
          currentRevisionId: body.pin?.translationRevisionId ?? null,
        });
        showToast(t('savedToast'), true);
        return true;
      } catch {
        setLastSaveFailed(true);
        showToast(t('releaseEditor.pinSaveFailed'));
        return false;
      } finally {
        setPendingSaves((n) => Math.max(0, n - 1));
      }
    }
    const { isNew, ...key } = form;
    const known = {
      value: key.translations[lang] ?? '',
      status: (key.meta[lang]?.contentStatus === 'draft' ? 'draft' : 'active') as SaveStatus,
      rev: key.meta[lang]?.currentRevisionId ?? null,
    };
    const r = await writeCell(key, lang, value, status, known, undefined, assist);
    if (!r.ok) return r.conflict ?? false;
    if (isNew && r.keyId) {
      catalog.addKey({
        ...key,
        id: r.keyId,
        translations: { [lang]: value },
        meta: { [lang]: { contentStatus: status, currentRevisionId: r.rev } },
      });
      setCountsTick((n) => n + 1);
      return true;
    }
    if (r.changed && r.before.value !== value) {
      setUndoStack((s) =>
        pushUndo(s, {
          keyId: key.id,
          lang,
          namespace: key.namespace,
          identifier: key.identifier,
          previous: r.before.value,
          previousStatus: r.before.status,
          revisionId: r.rev,
        }),
      );
      showToast(t('savedToast'), true);
    }
    // ED-12: offer to copy the new value to keys with the same source.
    if (lang !== refLang && status === 'active' && value.trim() && (key.duplicates ?? 0) > 1) {
      void offerPropagation(key, lang, value);
    }
    return true;
  }

  const [offer, setOffer] = useState<PropagateOfferState | null>(null);
  async function offerPropagation(key: CatalogKey, lang: string, value: string) {
    const params = new URLSearchParams({ keyId: key.id, lng: lang });
    const res = await fetch(`/api/projects/${projectId}/propagate?${params.toString()}`).catch(
      () => null,
    );
    if (!res?.ok) return;
    const { others } = (await res.json()) as { others: PropagateOfferState['empty'] };
    const empty = others.filter((o) => !o.value.trim());
    const different = others.filter((o) => o.value.trim() && o.value !== value);
    if (!empty.length && !different.length) return;
    setOffer({ fromKeyId: key.id, lang, value, empty, different, chosen: new Set() });
  }
  const offerRef = useRef(offer);
  offerRef.current = offer;
  const acceptOffer = useCallback(async () => {
    const o = offerRef.current;
    if (!o) return;
    setOffer(null);
    const keyIds = [...o.empty.map((e) => e.keyId), ...o.chosen];
    if (!keyIds.length) return;
    try {
      const res = await fetch(`/api/projects/${projectId}/propagate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fromKeyId: o.fromKeyId,
          lng: o.lang,
          keyIds,
          overwriteKeyIds: [...o.chosen],
        }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as { written: string[]; value: string };
      for (const id of body.written) {
        patchCell(id, o.lang, body.value, {
          origin: 'human',
          reviewStatus: 'unreviewed',
          contentStatus: 'active',
        });
      }
      setMessage(t('propagated', { count: body.written.length }));
      setCountsTick((n) => n + 1);
    } catch {
      setMessage(t('propagateFailed'));
    }
  }, [projectId, patchCell]);
  const dismissOffer = useCallback(() => setOffer(null), []);

  // ED-13: glossary underlines/warnings and quick add.
  const glossary = useGlossary(projectId);
  const [quickAdd, setQuickAdd] = useState<QuickAddState | null>(null);
  const [quickBusy, setQuickBusy] = useState(false);
  const quickReturn = useRef<HTMLElement | null>(null);
  function openQuickAdd(sourceTerm: string, lang: string | null) {
    quickReturn.current = document.activeElement as HTMLElement | null;
    setQuickAdd({ sourceTerm, lang });
  }
  function closeQuickAdd() {
    setQuickAdd(null);
    quickReturn.current?.focus?.();
  }
  async function submitQuickAdd(v: QuickAddValue) {
    setQuickBusy(true);
    try {
      const res = await fetch('/api/intelligence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, action: 'upsert_glossary_term', enabled: true, ...v }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || String(res.status));
      setMessage(t('glossaryAdded', { term: v.sourceTerm }));
      glossary.reload();
      closeQuickAdd();
    } catch (err) {
      setMessage(t('glossaryAddFailed', { why: err instanceof Error ? err.message : String(err) }));
    } finally {
      setQuickBusy(false);
    }
  }

  const undoRef = useRef<UndoEntry[]>([]);
  undoRef.current = undoStack;
  async function undoLast() {
    const popped = popUndo(undoRef.current);
    if (!popped) return showToast(t('undoEmpty'));
    const { entry, rest } = popped;
    undoRef.current = rest;
    setUndoStack(rest);
    const r = await writeCell(
      { id: entry.keyId, namespace: entry.namespace, identifier: entry.identifier },
      entry.lang,
      entry.previous,
      entry.previousStatus,
      { value: '', status: 'active', rev: entry.revisionId },
      entry.revisionId,
    );
    setUndone((u) => ({
      keyId: plIndex.toView.get(entry.keyId) ?? entry.keyId,
      lang: entry.lang,
      n: (u?.n ?? 0) + 1,
    }));
    if (r.ok) return showToast(t('undone'));
    if (r.conflict) return showToast(t('undoConflict'));
    // Keep it for another try.
    setUndoStack((s) => pushUndo(s, entry));
    showToast(t('undoFailed'));
  }

  // Leaving with saves in flight asks first.
  useEffect(() => {
    if (pendingSaves === 0) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [pendingSaves]);

  /** R / X / U: approve, reject with a reason, or reopen. */
  async function reviewCell(
    viewKey: CatalogKey,
    lang: string,
    action: 'approve' | 'reopen' | 'reject',
    value: string,
    reason?: string,
  ): Promise<boolean> {
    const key = resolveRow(viewKey, lang);
    if (key.isNew) return false;
    const res = await fetch('/api/quality', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId,
        op: 'review',
        action: action === 'approve' ? 'edit_and_approve' : action,
        keyId: key.id,
        languageCode: lang,
        ...(action === 'approve' ? { value } : {}),
        ...(action === 'reject' ? { reason } : {}),
      }),
    });
    if (!res.ok) return false;
    catalog.patchCell(
      key.id,
      lang,
      value,
      action === 'approve'
        ? { reviewStatus: 'approved', stale: false, contentStatus: 'active' }
        : action === 'reject'
          ? { reviewStatus: 'rejected' }
          : { reviewStatus: 'unreviewed' },
    );
    setCountsTick((n) => n + 1);
    return true;
  }

  /**
   * ED-14 "Maak meervoud": the focused plain key gets `_one` and `_other`
   * forms. The source value goes into both, target values into `_other`
   * (the other forms are then translated in the tabs). The plain key stays.
   */
  async function makePlural() {
    const key = activeView;
    if (!key || key.plural || key.variant || parsePluralId(key.identifier)) {
      return setMessage(t('pluralMakeNotPlain'));
    }
    const writes: { identifier: string; lang: string; value: string }[] = [];
    for (const [lang, value] of Object.entries(key.translations)) {
      if (!value) continue;
      writes.push({ identifier: `${key.identifier}_other`, lang, value });
      if (lang === refLang) writes.push({ identifier: `${key.identifier}_one`, lang, value });
    }
    const exists = await guardedWrites(key.namespace, writes);
    if (exists === null) setMessage(t('pluralMakeFailed'));
    else
      setMessage(
        exists
          ? t('pluralMakeExists', { id: key.identifier })
          : t('pluralMade', { id: key.identifier }),
      );
    setCountsTick((n) => n + 1);
    void catalog.reload();
  }
  makePluralRef.current = () => void makePlural();

  /**
   * ED-15 "Gendervarianten maken": the focused key (plain or a plural group)
   * gets `_male` and `_female` variants of every form, with the source value
   * only; the translations are then made in the variant tabs.
   */
  async function makeVariants() {
    const key = activeView;
    if (!key || key.variant || parseContextId(key.identifier)) {
      return setMessage(t('variantMakeNotPlain'));
    }
    const forms = key.plural ? Object.values(key.plural.group.forms).map((f) => f!) : [key];
    const base = key.plural ? key.plural.group.base : key.identifier;
    const writes: { identifier: string; lang: string; value: string }[] = [];
    for (const ctx of ['male', 'female']) {
      for (const f of forms) {
        const value = f.translations[refLang];
        if (!value) continue;
        const identifier = `${base}_${ctx}${f.identifier.slice(base.length)}`;
        writes.push({ identifier, lang: refLang, value });
      }
    }
    const exists = await guardedWrites(key.namespace, writes);
    if (exists === null) setMessage(t('variantMakeFailed'));
    else setMessage(exists ? t('variantMakeExists', { id: base }) : t('variantMade', { id: base }));
    setCountsTick((n) => n + 1);
    void catalog.reload();
  }
  makeVariantsRef.current = () => void makeVariants();

  /** First writes that never overwrite: true when something existed, null on failure. */
  async function guardedWrites(
    namespace: string,
    writes: { identifier: string; lang: string; value: string }[],
  ): Promise<boolean | null> {
    let exists = false;
    try {
      for (const w of writes) {
        const res = await fetch('/api/catalog', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId,
            namespace,
            identifier: w.identifier,
            languageCode: w.lang,
            value: w.value,
            contentStatus: 'active',
            // Guarded first write: never overwrite an existing form.
            baseRevisionId: null,
          }),
        });
        if (res.status === 409) exists = true;
        else if (!res.ok) throw new Error(String(res.status));
      }
      return exists;
    } catch {
      return null;
    }
  }

  /** ED-16: show a hidden language row for the focused key only, and focus it. */
  function revealLang(code: string) {
    if (!activeView) return;
    const rowId = activeView.id;
    setRevealed((m) => ({ ...m, [rowId]: [...new Set([...(m[rowId] ?? []), code])] }));
    setFocusRequest((prev) => ({ keyId: rowId, lang: code, n: (prev?.n ?? 0) + 1 }));
    setMessage(t('ctxRevealed', { code }));
  }

  /** ED-16: restore a revision (asks first); the server writes a new revision. */
  async function restoreRevision(e: TimelineEntry) {
    if (!activeKey || !activeView) return;
    if (!window.confirm(t('historyRestoreConfirm', { rev: e.revision, lang: e.languageCode })))
      return;
    const res = await fetch('/api/history', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'restore', revisionId: e.id }),
    }).catch(() => null);
    if (!res?.ok) return setMessage(t('historyRestoreFailed'));
    const data = (await res.json().catch(() => ({}))) as { revisionId?: string | null };
    const keyId = activeKey.id;
    const key = catalog.keys.find((k) => k.id === keyId);
    const keyLangs = [
      ...new Set([...Object.keys(key?.translations ?? {}), ...Object.keys(key?.meta ?? {})]),
    ];
    for (const p of catalogPatchesAfterRestore({
      restoredLang: e.languageCode,
      restoredValue: e.value,
      sourceLang: refLang,
      revisionId: data.revisionId ?? null,
      keyLangs,
    })) {
      catalog.patchCell(keyId, p.lang, p.value ?? key?.translations[p.lang] ?? '', p.meta);
    }
    cells.current.delete(`${keyId}:${e.languageCode}`);
    setUndone((u) => ({ keyId: activeView.id, lang: e.languageCode, n: (u?.n ?? 0) + 1 }));
    setMessage(t('historyRestored', { rev: e.revision }));
    setCountsTick((n) => n + 1);
    keyHistory.reload();
  }

  // VAR-07: Content variants switcher (Base default + active Content variants).
  const [contentVariants, setContentVariants] = useState<
    { id: string; slug: string; name: string; parentSlug: string | null }[]
  >([]);
  const [activeVariantSlug, setActiveVariantSlug] = useState('');
  useEffect(() => {
    const v = new URLSearchParams(window.location.search).get('variant')?.trim() || '';
    if (v) setActiveVariantSlug(v);
  }, []);
  useEffect(() => {
    let cancelled = false;
    fetch('/api/projects/' + projectId + '/variants', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data && Array.isArray(data.variants)) {
          setContentVariants(data.variants);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [projectId]);
  const activeVariant = useMemo(
    () => contentVariants.find((v) => v.slug === activeVariantSlug) ?? null,
    [contentVariants, activeVariantSlug],
  );

  const saveState: SaveState = pendingSaves > 0 ? 'saving' : lastSaveFailed ? 'failed' : 'idle';
  const total = catalog.page?.total ?? catalog.keys.length;

  // ─── ED-11: selection, bulk bar, AI batch ───────────────────────────
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const onSelect = useCallback(
    (u: (prev: ReadonlySet<string>) => ReadonlySet<string>) => setSelected((prev) => u(prev)),
    [],
  );
  useEffect(() => {
    setSelected((prev) =>
      pruneSelection(prev, {
        visible: visibleTargets,
        hidden: hiddenTargets,
        showEmpty: view.showEmpty,
      }),
    );
  }, [visibleTargets, hiddenTargets, view.showEmpty]);
  const selectAll = useCallback(async () => {
    setMessage(t('selectAllLoading'));
    try {
      const params = buildCatalogParams(projectId, catalogQuery);
      params.set('select', 'pairs');
      const res = await fetch(`/api/catalog?${params.toString()}`);
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as {
        total: number;
        truncated: boolean;
        keys: { id: string; filled: string[] }[];
      };
      const ids = visiblePairs(body.keys, {
        source: refLang,
        visible: visibleTargets,
        hidden: hiddenTargets,
        showEmpty: view.showEmpty,
      });
      setSelected(new Set(viewPairIds(ids, plIndex).slice(0, SELECTION_MAX)));
      setMessage(
        body.truncated || ids.length > SELECTION_MAX
          ? t('selectAllTruncated', { max: SELECTION_MAX })
          : t('selectAllDone', { pairs: ids.length, total: body.total }),
      );
    } catch {
      setMessage(t('selectAllFailed'));
    }
  }, [projectId, catalogQuery, refLang, visibleTargets, hiddenTargets, view.showEmpty, plIndex]);
  const summary = selectionSummary(selected);
  const translateJob = useTranslateJob(projectId, (status, done, jobTotal) => {
    setMessage(
      status === 'cancelled'
        ? t('jobCancelled')
        : status === 'failed'
          ? t('jobFailed', { done, total: jobTotal })
          : t('jobDone', { done, total: jobTotal }),
    );
    setCountsTick((n) => n + 1);
    void catalog.reload();
  });
  const [bulkBusy, setBulkBusy] = useState(false);
  async function runBulk(action: BulkAction, tag?: string) {
    setBulkBusy(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/bulk`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          tag,
          pairs: expandPairs([...selected].map(parsePairId), plIndex),
        }),
      });
      if (res.status === 403) return setMessage(t('bulkAiDisabled'));
      if (!res.ok) return setMessage(t('bulkFailed'));
      const body = await res.json();
      const byId = new Map(catalog.keys.map((k) => [k.id, k]));
      if (action === 'ai') {
        setMessage(jobStartedText(t, body.itemCount, body.skipped));
        if (body.itemCount > 0) void translateJob.start(body.jobId, body.itemCount);
        return;
      }
      if (action === 'tag') {
        for (const id of body.keyIds as string[]) {
          const k = byId.get(id);
          if (k) catalog.patchKey(id, { tags: [...(k.tags ?? []), tag!] });
        }
        return setMessage(t('bulkTagged', { n: body.done, tag: tag! }));
      }
      for (const p of body.pairs as { keyId: string; lang: string; value?: string }[]) {
        const k = byId.get(p.keyId);
        if (!k) continue;
        const value = p.value ?? k.translations[p.lang] ?? '';
        catalog.patchCell(
          p.keyId,
          p.lang,
          value,
          action === 'approve'
            ? { reviewStatus: 'approved', stale: false, contentStatus: 'active' }
            : action === 'reopen'
              ? { reviewStatus: 'unreviewed' }
              : { origin: 'human', reviewStatus: 'unreviewed', contentStatus: 'active' },
        );
      }
      setMessage(bulkResultText(t, body.done, body.skipped, body.skippedErrors));
      setCountsTick((n) => n + 1);
    } catch {
      setMessage(t('bulkFailed'));
    } finally {
      setBulkBusy(false);
    }
  }

  async function submitAddKey(body: AddKeyRequest, source: string) {
    setAddKeyBusy(true);
    setAddKeyError('');
    try {
      const res = await fetch('/api/catalog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, ...body }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        id?: string;
        identifier?: string;
        namespace?: string;
        description?: string | null;
        maxLength?: number | null;
        tags?: string[];
        error?: string;
      };
      if (!res.ok || !data.id) {
        setAddKeyError(
          res.status === 409
            ? t('addKeyDuplicate', { namespace: body.namespace })
            : data.error || t('addKeyFailed'),
        );
        return;
      }
      const key: CatalogKey = {
        id: data.id,
        identifier: data.identifier ?? body.identifier,
        namespace: data.namespace ?? body.namespace,
        translations: {},
        meta: {},
        description: data.description ?? null,
        maxLength: data.maxLength ?? null,
        tags: data.tags ?? [],
      };
      const hasSourceText = !!source.trim();
      const adj = addKeyFilterAdjustments(key, {
        q: searchInput,
        namespace: query.namespace,
        status: filters.status,
        flags: filters.flags,
        filterLang,
        sourceLang: refLang,
        hasSource: hasSourceText,
      });
      if (adj.clearSearch) setSearchInput('');
      if (adj.clearSearch || adj.namespace !== query.namespace) {
        setQuery((q) => ({
          ...q,
          q: adj.clearSearch ? '' : q.q,
          namespace: adj.namespace,
        }));
      }
      if (adj.clearStatus || adj.clearFlags) {
        setFilters((f) => ({
          ...f,
          status: adj.clearStatus ? null : f.status,
          flags: adj.clearFlags ? [] : f.flags,
        }));
      }
      catalog.addKey(key);
      setAddKeyOpen(false);
      setCountsTick((n) => n + 1);
      let sourceSaved = true;
      if (hasSourceText) {
        const r = await writeCell(key, refLang, source, 'active', {
          value: '',
          status: 'active',
          rev: null,
        });
        sourceSaved = r.ok;
      }
      showToast(sourceSaved ? t('keyAdded', { id: key.identifier }) : t('addKeySourceFailed'));
      setFocusRequest((prev) => ({
        keyId: key.id,
        lang: focusLangAfterAdd({
          hasSource: hasSourceText && sourceSaved,
          source: refLang,
          visibleTargets,
          showSource: view.showSource,
        }),
        n: (prev?.n ?? 0) + 1,
        namespace: key.namespace,
      }));
    } catch {
      setAddKeyError(t('addKeyFailed'));
    } finally {
      setAddKeyBusy(false);
    }
  }

  return (
    <div
      ref={rootRef}
      data-testid="editor-v2-shell"
      className="flex flex-col overflow-hidden bg-[var(--lx-canvas)]"
      style={{ height: `calc(100dvh - ${top}px)` }}
    >
      {releaseName && isFrozenRelease && (
        <div
          data-testid="release-hotfix-banner"
          className="flex flex-wrap items-center gap-3 border-b border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-950 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-100"
        >
          <Lock size={15} aria-hidden="true" className="shrink-0 text-sky-700 dark:text-sky-300" />
          <div className="min-w-0 flex-1">
            <span className="font-semibold">
              {t('releaseEditor.frozenTitle', { name: releaseName })}
            </span>
            <span className="ml-2 text-xs text-sky-800 dark:text-sky-200">
              {t('releaseEditor.frozenBody')}
            </span>
            {releaseFeedback && (
              <span
                role="status"
                data-testid="release-hotfix-feedback"
                className={`ml-2 text-xs font-medium ${
                  releaseFeedback.kind === 'err'
                    ? 'text-red-700 dark:text-red-300'
                    : 'text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {releaseFeedback.text}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="release-hotfix-republish"
              disabled={republishingRelease}
              onClick={() => void republishFrozenRelease()}
              className="rounded-lg bg-lx-accent px-3 py-1 text-xs font-medium text-lx-accent-ink hover:bg-lx-accent-hover disabled:opacity-50"
            >
              {republishingRelease
                ? t('releaseEditor.republishing')
                : t('releaseEditor.republish', { name: releaseName })}
            </button>
            <button
              type="button"
              data-testid="release-banner-exit"
              onClick={clearReleaseContext}
              className="rounded-lg border border-lx-line bg-white px-2.5 py-1 text-xs font-medium text-lx-ink hover:bg-lx-surface-hover dark:bg-lx-surface"
            >
              {t('releaseEditor.backToWorkingCopy')}
            </button>
          </div>
        </div>
      )}
      {releaseName && isOpenRelease && (
        <div
          data-testid="release-open-banner"
          className="flex flex-wrap items-center gap-3 border-b border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-950 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-100"
        >
          <Tag
            size={15}
            aria-hidden="true"
            className="shrink-0 text-emerald-700 dark:text-emerald-300"
          />
          <div className="min-w-0 flex-1">
            <span className="font-semibold">
              {t('releaseEditor.openTitle', { name: releaseName })}
            </span>
            <span className="ml-2 text-xs text-emerald-800 dark:text-emerald-200">
              {t('releaseEditor.openBody')}
            </span>
          </div>
          <button
            type="button"
            data-testid="release-banner-exit"
            onClick={clearReleaseContext}
            className="rounded-lg border border-lx-line bg-white px-2.5 py-1 text-xs font-medium text-lx-ink hover:bg-lx-surface-hover dark:bg-lx-surface"
          >
            {t('releaseEditor.backToWorkingCopy')}
          </button>
        </div>
      )}
      {releaseName && !catalog.loading && catalog.error && !catalog.release && (
        <div
          data-testid="release-missing-banner"
          className="flex flex-wrap items-center gap-3 border-b border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
        >
          <span className="flex-1">{t('releaseEditor.notFound', { name: releaseName })}</span>
          <button
            type="button"
            data-testid="release-banner-exit"
            onClick={clearReleaseContext}
            className="rounded-lg border border-lx-line bg-white px-2.5 py-1 text-xs font-medium text-lx-ink hover:bg-lx-surface-hover dark:bg-lx-surface"
          >
            {t('releaseEditor.backToWorkingCopy')}
          </button>
        </div>
      )}
      {taskId && (
        <div
          className="flex flex-wrap items-center gap-3 border-b border-lx-line bg-white px-3 py-2 text-sm text-slate-800 dark:bg-lx-surface dark:text-slate-100"
          data-testid="task-banner"
        >
          {taskBanner === 'missing' || taskBanner === null ? (
            <span>{taskBanner === 'missing' ? t('tasks.filterMissing') : t('tasks.loading')}</span>
          ) : (
            <>
              <span>
                {t('tasks.filterBanner', {
                  type:
                    taskBanner.type === 'translate'
                      ? t('tasks.typeTranslate')
                      : t('tasks.typeReview'),
                  language: taskBanner.languageCode,
                })}
              </span>
              <span>
                {new Date(taskBanner.deadline).getTime() < Date.now()
                  ? t('tasks.overdue', {
                      date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
                        new Date(taskBanner.deadline),
                      ),
                    })
                  : t('tasks.due', {
                      date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
                        new Date(taskBanner.deadline),
                      ),
                    })}
              </span>
              <span
                role="meter"
                aria-valuenow={taskBanner.progress.percent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={t('tasks.progressLabel', {
                  percent: taskBanner.progress.percent,
                  done: taskBanner.progress.done,
                  total: taskBanner.progress.total,
                })}
              >
                {t('tasks.progress', {
                  percent: taskBanner.progress.percent,
                  done: taskBanner.progress.done,
                  total: taskBanner.progress.total,
                })}
              </span>
            </>
          )}
          <button
            type="button"
            className="ml-auto text-lx-accent-text underline"
            onClick={() => {
              setTaskId('');
              const url = new URL(window.location.href);
              url.searchParams.delete('task');
              window.history.replaceState(window.history.state, '', url.toString());
            }}
          >
            {t('tasks.clearFilter')}
          </button>
        </div>
      )}
      <EditorTopBar
        projectId={projectId}
        projectName={catalog.project?.name || ''}
        onAddKey={openAddKey}
        viewButton={
          <div className="relative">
            <button
              type="button"
              aria-haspopup="dialog"
              aria-expanded={popover === 'view'}
              onClick={() => setPopover((p) => (p === 'view' ? null : 'view'))}
              title={withChord(t('view'), 'Ctrl/Cmd+,')}
              data-testid="view-button"
              className="h-7 rounded border border-lx-line px-2 text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-lx-surface-hover"
            >
              {t('view')}
            </button>
            {popover === 'view' && (
              <ViewSettingsPopover
                view={view}
                onChange={setView}
                onClose={() => setPopover(null)}
                source={{ code: refLang, name: refLang }}
                targets={targetLangs}
                visible={visibleTargets}
              />
            )}
            {popover === 'preset' && (
              <PresetLanguagePicker
                targets={targetLangs}
                onPick={applyPreset}
                onClose={() => setPopover(null)}
              />
            )}
          </div>
        }
        chips={visibleTargets.map((c) => {
          const p = counts?.progress[c];
          const units = counts?.units ?? counts?.totalKeys ?? 0;
          const tp = p ? percent(p.translated, units) : null;
          const r = p ? percent(p.reviewed, units) : null;
          return (
            <span
              key={c}
              data-testid={`progress-chip-${c}`}
              title={tp === null ? c : t('progressChip', { lang: c, translated: tp, reviewed: r! })}
              className="inline-flex items-center gap-1 rounded border border-lx-line px-1.5 py-0.5 font-mono text-[11px] text-slate-600 dark:text-slate-300"
            >
              {c}
              {tp !== null && (
                <>
                  <button
                    type="button"
                    aria-label={t('progressTranslated', { lang: c, percent: tp })}
                    data-testid={`progress-translated-${c}`}
                    className="tabular-nums hover:text-lx-accent-text"
                    onClick={() => setFilters({ status: 'untranslated', flags: [], lang: c })}
                  >
                    {tp}%
                  </button>
                  <span aria-hidden>·</span>
                  <button
                    type="button"
                    aria-label={t('progressReviewed', { lang: c, percent: r! })}
                    data-testid={`progress-reviewed-${c}`}
                    className="tabular-nums text-emerald-700 hover:text-lx-accent-text dark:text-emerald-400"
                    onClick={() => setFilters({ status: 'needs_review', flags: [], lang: c })}
                  >
                    {r}%
                  </button>
                  {typeof p?.toReview === 'number' && p.toReview > 0 && (
                    <>
                      <span aria-hidden>·</span>
                      <button
                        type="button"
                        aria-label={t('progressToReview', { lang: c, count: p.toReview })}
                        data-testid={`progress-to-review-${c}`}
                        className="tabular-nums text-sky-800 hover:text-lx-accent-text dark:text-sky-300"
                        onClick={() => setFilters({ status: 'needs_review', flags: [], lang: c })}
                      >
                        {p.toReview}
                      </button>
                    </>
                  )}
                </>
              )}
            </span>
          );
        })}
        onPublish={() => setPublishOpen(true)}
        publishing={false}
        publishCounts={counts?.publish ?? null}
        panelCollapsed={layout.panelCollapsed}
        onTogglePanel={togglePanel}
      />
      <div className="flex min-h-0 flex-1">
        {!layout.sidebarCollapsed && (
          <>
            <aside
              id="ev2-sidebar"
              aria-label={t('sidebarLabel')}
              data-testid="editor-v2-sidebar"
              data-scroll-region="sidebar"
              className="shrink-0 overflow-y-auto border-r border-lx-line bg-white dark:bg-lx-surface"
              style={{ width: layout.sidebarWidth }}
            >
              <EditorSidebar
                search={searchInput}
                onSearchChange={setSearchInput}
                searchRef={searchRef}
                namespaces={catalog.namespaceSummary}
                namespace={query.namespace}
                onNamespaceChange={(ns) => setQuery((q) => ({ ...q, namespace: ns }))}
                filters={filters}
                filterLang={filterLang}
                languages={allLangs}
                counts={counts}
                onFiltersChange={setFilters}
              />
            </aside>
            <PaneSplitter
              label={t('resizeSidebar')}
              value={layout.sidebarWidth}
              limits={PANE_LIMITS.sidebar}
              onChange={(w) => update({ sidebarWidth: w })}
              controls="ev2-sidebar"
              testId="splitter-sidebar"
            />
          </>
        )}
        <section
          id="editor-main"
          aria-label={t('editorRegion')}
          tabIndex={-1}
          data-testid="editor-v2-grid-area"
          className="flex min-h-0 min-w-0 flex-1 flex-col bg-white outline-none dark:bg-lx-surface"
        >
          {(contentVariants.length > 0 || activeVariantSlug) && (
            <div
              data-testid="content-variant-toolbar"
              className="flex items-center gap-2 border-b border-lx-line bg-slate-50 px-3 py-1 text-xs dark:bg-lx-canvas"
            >
              <label
                htmlFor="ev2-content-variant-select"
                className="shrink-0 font-medium text-slate-600 dark:text-slate-300"
              >
                {t('contentVariants.switcherLabel')}
              </label>
              <select
                id="ev2-content-variant-select"
                data-testid="content-variant-switcher"
                value={activeVariantSlug}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '__manage__') {
                    window.location.assign('/projects/' + projectId + '/variants');
                    return;
                  }
                  setActiveVariantSlug(val);
                }}
                className="h-6 max-w-[180px] truncate rounded border border-lx-line bg-white px-2 text-xs text-slate-700 hover:bg-slate-50 dark:bg-lx-surface dark:text-slate-200 dark:hover:bg-lx-surface-hover"
              >
                <option value="">{t('contentVariants.switcherBase')}</option>
                {contentVariants.map((v) => (
                  <option key={v.id} value={v.slug}>
                    {v.name}
                  </option>
                ))}
                <option value="__manage__">{t('contentVariants.switcherManage')}</option>
              </select>
            </div>
          )}
          {activeVariant ? (
            <ContentVariantGrid
              projectId={projectId}
              variant={activeVariant}
              languages={allLangs}
              namespaceFilter={query.namespace}
              onBackToBase={() => setActiveVariantSlug('')}
            />
          ) : catalog.error && !catalog.project ? (
            <p role="alert" className="p-4 text-sm text-rose-600 dark:text-rose-400">
              {t('loadFailed')}: {catalog.error}
            </p>
          ) : catalog.loading && !catalog.project ? (
            <p role="status" className="p-4 text-sm text-slate-500 dark:text-slate-400">
              {t('loading')}
            </p>
          ) : catalog.keys.length === 0 ? (
            <p className="p-4 text-sm text-slate-500 dark:text-slate-400">{t('noKeys')}</p>
          ) : (
            <>
              {quickAdd && (
                <GlossaryQuickAdd
                  state={quickAdd}
                  languages={catalog.languages.map((l) => l.code).filter((c) => c !== refLang)}
                  busy={quickBusy}
                  terms={glossary.all}
                  onSubmit={(v) => void submitQuickAdd(v)}
                  onCancel={closeQuickAdd}
                />
              )}
              {offer && (
                <PropagateOffer
                  offer={offer}
                  onToggle={(id) =>
                    setOffer((o) => {
                      const chosen = new Set(o!.chosen);
                      if (chosen.has(id)) chosen.delete(id);
                      else chosen.add(id);
                      return { ...o!, chosen };
                    })
                  }
                  onYes={() => void acceptOffer()}
                  onNo={dismissOffer}
                />
              )}
              {selected.size > 0 && (
                <BulkBar
                  pairs={summary.pairs}
                  keys={summary.keys}
                  busy={bulkBusy || !!translateJob.job}
                  // Hidden once we know AI is off (the server answers 403 anyway).
                  aiEnabled={assist.data?.aiEnabled ?? true}
                  onAction={(a, t) => void runBulk(a, t)}
                  onClear={() => setSelected(new Set())}
                />
              )}
              <LanguageGrid
                keys={viewKeys}
                access={access}
                onPluralTab={onPluralTab}
                onVariantTab={onVariantTab}
                source={refLang}
                visible={visibleTargets}
                hidden={hiddenTargets}
                view={view}
                keyColumnWidth={layout.keyColumnWidth}
                onKeyColumnWidth={(w) => update({ keyColumnWidth: w })}
                namespaceCounts={namespaceCounts}
                hasMore={!!catalog.page?.nextCursor}
                loadingMore={catalog.loadingMore}
                onEndReached={onEndReached}
                onSave={saveCell}
                onActiveChange={onActiveChange}
                onEditingChange={onEditingChange}
                presence={presenceMap}
                onEditDescription={editDescription}
                onReview={reviewCell}
                onUndo={() => void undoLast()}
                onAssistKey={onAssistKey}
                onAiRequest={() => void requestAi()}
                assistCmd={assistCmd}
                undone={undone}
                selected={selected}
                onSelect={onSelect}
                onSelectAll={() => void selectAll()}
                focusRequest={focusRequest}
                revealed={revealed}
                glossary={glossary.terms}
                onGlossaryAdd={openQuickAdd}
              />
            </>
          )}
        </section>
        {!layout.panelCollapsed && (
          <>
            <PaneSplitter
              label={t('resizePanel')}
              value={layout.panelWidth}
              limits={PANE_LIMITS.panel}
              onChange={(w) => update({ panelWidth: w })}
              invert
              controls="ev2-panel"
              testId="splitter-panel"
            />
            <aside
              id="ev2-panel"
              aria-label={t('panelLabel')}
              data-testid="editor-v2-panel"
              data-scroll-region="panel"
              className="shrink-0 overflow-y-auto border-l border-lx-line bg-white dark:bg-lx-surface"
              style={{ width: layout.panelWidth }}
            >
              <EditorRightPanel
                tab={panelTab}
                onTabChange={setPanelTab}
                assist={
                  <AssistPanel
                    data={assist.data ? { ...assist.data, suggestions } : null}
                    loading={assist.loading}
                    error={assist.error}
                    isSource={!!active && active.lang === refLang}
                    onAccept={acceptSuggestion}
                    ai={{
                      loading: aiCell.loading,
                      error: aiCell.error,
                      onRequest: () => void requestAi(),
                    }}
                  />
                }
                comments={
                  <KeyCommentsPanel
                    keyId={activeRealId}
                    lang={activeLang}
                    source={refLang}
                    comments={keyComments.comments}
                    error={keyComments.error}
                    onAdd={keyComments.add}
                    onEdit={keyComments.edit}
                    onResolve={keyComments.resolve}
                    onDelete={keyComments.remove}
                  />
                }
                history={
                  <KeyHistoryPanel
                    lang={activeRealId ? activeLang : null}
                    entries={historyEntries}
                    loading={keyHistory.loading}
                    error={keyHistory.error}
                    onRestore={(e) => void restoreRevision(e)}
                  />
                }
                context={
                  activeKey ? (
                    <KeyContextPanel
                      projectId={projectId}
                      keyData={activeKey}
                      source={refLang}
                      lang={active?.lang ?? null}
                      onSaved={catalog.patchKey}
                      focusDescription={describeTick}
                      others={others}
                      onCopy={copyOther}
                      onReveal={revealLang}
                      screenshots={
                        activeRealId ? (
                          <KeyScreenshots projectId={projectId} keyId={activeRealId} />
                        ) : undefined
                      }
                      stale={
                        activeStale
                          ? {
                              loading: keyHistory.loading,
                              diff: keyHistory.data
                                ? staleSourceDiff(
                                    keyHistory.data.sourceRevisions,
                                    activeKey.meta[activeLang!]?.basedOnSourceRevisionId,
                                    activeKey.translations[refLang] ?? '',
                                  )
                                : null,
                            }
                          : undefined
                      }
                    />
                  ) : undefined
                }
              />
            </aside>
          </>
        )}
      </div>
      {toast && (
        <div
          role="status"
          data-testid="editor-toast"
          className="fixed bottom-10 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded bg-slate-900 px-3 py-2 text-sm text-white shadow-lg dark:border dark:border-lx-line-strong dark:bg-slate-800"
        >
          <span>{toast.text}</span>
          {toast.undo && (
            <button
              type="button"
              data-testid="toast-undo"
              className="font-medium text-white underline-offset-2 hover:underline"
              onClick={() => {
                setToast(null);
                void undoLast();
              }}
            >
              {t('undo')}
            </button>
          )}
        </div>
      )}
      <PublishDialog
        open={publishOpen}
        projectId={projectId}
        referenceLng={refLang}
        firstNamespace={catalog.namespaceSummary[0]?.name || 'common'}
        counts={
          counts?.publish
            ? {
                publishableAll: counts.publish.published,
                publishableApproved: counts.publish.approved ?? counts.publish.published,
                draft: counts.publish.draft,
                unreviewed: Math.max(
                  0,
                  counts.publish.published - (counts.publish.approved ?? counts.publish.published),
                ),
              }
            : null
        }
        onClose={() => setPublishOpen(false)}
        onPublished={(res) => {
          setMessage(t('published', { version: res.version || 'production' }));
          setCountsTick((n) => n + 1);
        }}
      />
      {addKeyOpen && (
        <AddKeyDialog
          namespaces={catalog.namespaceSummary.map((n) => n.name)}
          defaultNamespace={query.namespace || catalog.namespaceSummary[0]?.name || 'common'}
          sourceLang={refLang}
          busy={addKeyBusy}
          error={addKeyError}
          onSubmit={(b, src) => void submitAddKey(b, src)}
          onCancel={cancelAddKey}
        />
      )}
      {helpOpen && <ShortcutHelp singleKeys={view.singleKeys} onClose={() => setHelpOpen(false)} />}
      <EditorStatusBar
        saveState={saveState}
        selectionCount={selected.size}
        message={message}
        extra={t('keysShown', { shown: catalog.keys.length, total })}
        job={
          translateJob.job ? (
            <span
              data-testid="job-progress"
              className="flex items-center gap-2 text-slate-700 dark:text-slate-200"
            >
              {t('jobProgress', { done: translateJob.job.done, total: translateJob.job.total })}
              <button
                type="button"
                data-testid="job-cancel"
                className="text-lx-accent-text hover:underline"
                onClick={() => void translateJob.cancel()}
              >
                {t('jobCancel')}
              </button>
            </span>
          ) : undefined
        }
      />
    </div>
  );
}
