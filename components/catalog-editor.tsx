'use client';

import { ProjectQualityPanel } from '@/components/project-quality-panel';
import { ProjectIntelligencePanel } from '@/components/project-intelligence-panel';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useTranslation } from 'react-i18next';
import { EditorGrid, type EditorRow, type EditorSection } from '@/components/editor/editor-grid';
import { LanguageMultiSelect } from '@/components/language-multiselect';
import { registerOwnedJob } from '@/components/owned-jobs-registry';
import { EmptyState } from '@/components/empty-state';

type Lang = { code: string; name: string; isSource?: boolean };

type CellMeta = {
  origin?: string;
  stale?: boolean;
  reviewStatus?: string;
  contentStatus?: string;
  currentRevisionId?: string | null;
  basedOnSourceRevisionId?: string | null;
};

type Catalog = {
  project: { id: string; name: string; referenceLng: string };
  languages: Lang[];
  namespaces: {
    name: string;
    keys: {
      id: string;
      identifier: string;
      translations: Record<string, string>;
      meta?: Record<string, CellMeta>;
    }[];
  }[];
};

type ManifestRow = {
  id: string;
  version: string;
  status: string;
  source: string;
  languages: string[];
  namespaces: string[];
  entryCount: number;
  restoredFromId: string | null;
  actorEmail: string | null;
  publishedAt: string | null;
  createdAt: string;
  error: string | null;
  idempotencyKey?: string;
};

type HistoryPayload = {
  sourceRevisions: {
    id: string;
    revision: number;
    languageCode: string;
    value: string;
    origin: string;
    actorEmail: string | null;
    createdAt: string;
  }[];
  translationRevisions: {
    id: string;
    revision: number;
    languageCode: string;
    value: string;
    origin: string;
    actorEmail: string | null;
    sourceRevisionId: string | null;
    createdAt: string;
  }[];
};

type ComparePayload = {
  a: { id: string; version: string; createdAt: string; entryCount: number };
  b: { id: string; version: string; createdAt: string; entryCount: number };
  summary: { added: number; removed: number; changed: number; unchanged: number };
  added: { namespace: string; identifier: string; languageCode: string; value: string }[];
  removed: { namespace: string; identifier: string; languageCode: string; value: string }[];
  changed: {
    namespace: string;
    identifier: string;
    languageCode: string;
    from: string;
    to: string;
  }[];
};

type Insights = {
  cdn: {
    days: number;
    totalHits: number;
    versions: { version: string; hits: number; days: { day: string; hits: number }[] }[];
  };
  audit: {
    id: string;
    version: string;
    userId?: string | null;
    userEmail: string | null;
    userName: string | null;
    source: string;
    languages: string[];
    namespaces: string[];
    slices: number;
    createdAt: string;
  }[];
};

/** Filter out junk language codes (empty, ellipsis, whitespace, etc.). */
function isRealLangCode(code: string): boolean {
  return /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})?$/.test(code.trim());
}
export function CatalogEditor({ projectId }: { projectId: string }) {
  const { t } = useTranslation('dashboard');
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [insights, setInsights] = useState<Insights | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState('production');
  const [visibleLangs, setVisibleLangs] = useState<string[]>([]);
  const [newLangCode, setNewLangCode] = useState('');
  const [newLangName, setNewLangName] = useState('');
  // Catalog filtering / pagination — consumed by the Get-to-CDN banner's
  // `intent: 'review'` payload (filter=unapproved) and by the toolbar search
  // / chips. The full load() implementation lives below.
  const [catalogQuery, setCatalogQuery] = useState<{
    q: string;
    status: 'all' | 'empty' | 'stale' | 'unapproved';
    language: string;
    cursor: string | null;
  }>({
    q: '',
    status: 'all',
    language: '',
    cursor: null,
  });
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  // Stack of cursors already visited so the user can go Back without losing
  // their forward history. The most recent forward cursor is on top.
  const [cursorStack, setCursorStack] = useState<string[]>([]);
  const [catalogPage, setCatalogPage] = useState<{
    limit: number;
    nextCursor: string | null;
    total: number;
    status: string;
    q: string | null;
    namespace: string | null;
    language: string | null;
  } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [tab, setTab] = useState<'editor' | 'stats' | 'releases' | 'quality' | 'intelligence'>(
    () => {
      if (typeof window === 'undefined') return 'editor';
      return new URLSearchParams(window.location.search).get('tab') === 'intelligence'
        ? 'intelligence'
        : 'editor';
    },
  );
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    if (debouncedSearch.length === 0 || debouncedSearch.length > 2) {
      setCatalogQuery((q) => ({ ...q, q: debouncedSearch, cursor: null }));
      setCursorStack([]);
      void load({ q: debouncedSearch, resetStack: true });
    }
  }, [debouncedSearch]);

  useEffect(() => {
    try {
      window.localStorage.setItem(`lx-cols-${projectId}`, visibleLangs.join(','));
    } catch {}
    const url = new URL(window.location.href);
    url.searchParams.set('cols', visibleLangs.join(','));
    window.history.replaceState(null, '', url.toString());
  }, [visibleLangs, projectId]);
  // Density toggle (Slice 2, UX spec): comfortable (default) vs compact.
  const [addKeyOpen, setAddKeyOpen] = useState(false);
  const [addKeyName, setAddKeyName] = useState('');
  const [addKeyNamespace, setAddKeyNamespace] = useState('');
  const [addKeyDescription, setAddKeyDescription] = useState('');
  const [addKeyBusy, setAddKeyBusy] = useState(false);
  const [addKeyError, setAddKeyError] = useState('');
  const [addLangOpen, setAddLangOpen] = useState(false);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [columnSearch, setColumnSearch] = useState('');
  const [selectedLangs, setSelectedLangs] = useState<string[]>([]);
  const [aiTarget, setAiTarget] = useState('');
  const [aiStatus, setAiStatus] = useState<{
    enabled: boolean;
    dirty: number;
    cooldownMs: number;
  } | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [cooldownLeft, setCooldownLeft] = useState(0);
  const [aiAllBusy, setAiAllBusy] = useState(false);
  const [aiAllProgress, setAiAllProgress] = useState<{
    done: number;
    total: number;
    current: string | null;
    translated: number;
    errors: string[];
  } | null>(null);
  const [lastPublish, setLastPublish] = useState<{
    version?: string;
    slices?: number;
    blobOk?: boolean;
    languages?: string[];
    namespaces?: string[];
    sampleUrls?: { tag: string; hash: string; language: string; namespace: string }[];
    languagesUrl?: string;
    publishedAt?: string;
    error?: string;
    manifestId?: string;
  } | null>(null);
  const [manifests, setManifests] = useState<ManifestRow[]>([]);
  const [manifestsLoading, setManifestsLoading] = useState(false);
  const [compareA, setCompareA] = useState('');
  const [compareB, setCompareB] = useState('');
  const [compare, setCompare] = useState<ComparePayload | null>(null);
  const [historyKey, setHistoryKey] = useState<{
    keyId: string;
    identifier: string;
    languageCode: string;
  } | null>(null);
  const [history, setHistory] = useState<HistoryPayload | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  const load = useCallback(
    async (opts?: {
      appendCursor?: string | null;
      resetStack?: boolean;
      // Overrides let callers (banner review, future programmatic navigations)
      // dispatch a load with a different q/status/language/cursor than the
      // current catalogQuery state. We still commit the override to React state
      // before kicking off the request — the override exists so callers don't
      // have to setState then read stale closures out of a useCallback.
      q?: string;
      status?: 'all' | 'empty' | 'stale' | 'unapproved';
      language?: string;
      cursor?: string | null;
    }) => {
      setError('');
      const effectiveQ = opts?.q ?? catalogQuery.q ?? searchInput.trim();
      const effectiveStatus = opts?.status ?? catalogQuery.status;
      const effectiveLanguage = opts?.language ?? catalogQuery.language;
      const effectiveCursor = opts?.appendCursor ?? opts?.cursor ?? catalogQuery.cursor;
      const params = new URLSearchParams({
        projectId,
        limit: '50',
      });
      if (effectiveQ) params.set('q', effectiveQ);
      params.set('status', effectiveStatus);
      if (effectiveLanguage) params.set('language', effectiveLanguage);
      if (effectiveCursor) params.set('cursor', effectiveCursor);
      const res = await fetch(`/api/catalog?${params.toString()}`);
      if (!res.ok) {
        setError(
          (await res.json().catch(() => ({}))).error ||
            t('editor.loadFailed', { defaultValue: 'Failed to load catalog' }),
        );
        return;
      }
      const data = (await res.json()) as Catalog & {
        page?: typeof catalogPage;
      };
      setCatalog(data);
      if (data.page) setCatalogPage(data.page);
      if (opts?.resetStack) setCursorStack([]);
      setVisibleLangs((prev) => {
        if (prev.length) {
          const codes = new Set(data.languages.map((l) => l.code));
          const kept = prev.filter((c) => codes.has(c));
          if (kept.length) return kept;
        }
        // Persisted selection (URL or localStorage)
        try {
          const urlCols = new URLSearchParams(window.location.search).get('cols');
          const stored = window.localStorage.getItem(`lx-cols-${projectId}`);
          const raw = urlCols || stored;
          if (raw) {
            const parsed = raw
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
            const codes = new Set(data.languages.map((l) => l.code));
            const kept = parsed.filter((c) => codes.has(c));
            if (kept.length) {
              // source always visible
              const ref = data.project.referenceLng || data.languages[0]?.code || 'en';
              if (!kept.includes(ref)) kept.unshift(ref);
              return kept;
            }
          }
        } catch {}
        const ref = data.project.referenceLng || data.languages[0]?.code || 'en';
        const others = data.languages.map((l) => l.code).filter((c) => c !== ref);
        if (others.length <= 3) return data.languages.map((l) => l.code); // all if <=4 langs total? source+3 targets <=4
        return others.length ? [ref, others[0]] : [ref];
      });
    },
    [projectId, t, catalogQuery, searchInput],
  );

  const loadMore = useCallback(async () => {
    if (!catalogPage?.nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const params = new URLSearchParams({ projectId, limit: '50' });
      if (catalogQuery.q) params.set('q', catalogQuery.q);
      params.set('status', catalogQuery.status);
      if (catalogQuery.language) params.set('language', catalogQuery.language);
      params.set('cursor', catalogPage.nextCursor);
      const res = await fetch(`/api/catalog?${params.toString()}`);
      if (!res.ok) return;
      const data = (await res.json()) as Catalog & { page?: typeof catalogPage };
      setCatalog((prev) => {
        if (!prev) return data;
        const merged = { ...prev, namespaces: [...prev.namespaces] };
        for (const ns of data.namespaces || []) {
          const idx = merged.namespaces.findIndex((n) => n.name === ns.name);
          if (idx >= 0) {
            const existing = new Set(merged.namespaces[idx].keys.map((k) => k.id));
            const added = ns.keys.filter((k) => !existing.has(k.id));
            merged.namespaces[idx] = {
              ...merged.namespaces[idx],
              keys: [...merged.namespaces[idx].keys, ...added],
            };
          } else {
            merged.namespaces.push(ns);
          }
        }
        return merged;
      });
      if (data.page) setCatalogPage(data.page);
      setCatalogQuery((q) => ({ ...q, cursor: data.page?.nextCursor ?? q.cursor }));
    } finally {
      setLoadingMore(false);
    }
  }, [projectId, catalogPage, catalogQuery, loadingMore]);

  const loadInsights = useCallback(async () => {
    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/insights?days=30`);
    if (!res.ok) return;
    setInsights((await res.json()) as Insights);
  }, [projectId]);

  const loadManifests = useCallback(async () => {
    setManifestsLoading(true);
    try {
      const res = await fetch(
        `/api/publish?projectId=${encodeURIComponent(projectId)}&manifests=1&limit=40`,
      );
      if (!res.ok) return;
      const data = (await res.json()) as { manifests: ManifestRow[] };
      setManifests(data.manifests || []);
      setCompareA((prev) => prev || data.manifests?.[1]?.id || data.manifests?.[0]?.id || '');
      setCompareB((prev) => prev || data.manifests?.[0]?.id || '');
    } finally {
      setManifestsLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void load();
    void loadInsights();
  }, [load, loadInsights]);

  useEffect(() => {
    if (tab === 'releases') void loadManifests();
  }, [tab, loadManifests]);

  // Banner → editor action bridge. The Get-to-CDN banner dispatches
  // `lexisync:action` and `lexisync:publish` CustomEvents on `window` with
  // a small {intent, target, filter} payload. We forward each into the
  // appropriate existing flow: AI translate for the language, a refresh-stale
  // job, bulk approve per language, or the existing `publish()` confirmation.
  // We mount the listeners ONCE on mount; the handler reads the latest
  // callbacks through refs so closures never capture stale first-render state
  // (the original bug). `useEffect(..., [])` is forbidden — refs are the
  // idiomatic replacement.
  const runAiTranslateRef = useRef<((languageCode?: string) => Promise<void>) | undefined>(
    undefined,
  );
  runAiTranslateRef.current = runAiTranslate;
  const publishRef = useRef<(() => Promise<void>) | undefined>(undefined);
  publishRef.current = publish;
  const loadRef =
    useRef<
      (opts?: {
        appendCursor?: string | null;
        resetStack?: boolean;
        q?: string;
        status?: 'all' | 'empty' | 'stale' | 'unapproved';
        language?: string;
        cursor?: string | null;
      }) => Promise<void>
    >(undefined);
  loadRef.current = load;
  useEffect(() => {
    if (typeof window === 'undefined') return;
    async function onAction(ev: Event) {
      const detail = (ev as CustomEvent).detail as {
        intent?: string;
        target?: { languageCode?: string; filter?: 'unapproved' | 'empty' | 'stale' };
      };
      const lang = detail?.target?.languageCode;
      if (detail?.intent === 'translate' && !lang) {
        setError(
          t('editor.bannerNoLang', {
            defaultValue: 'Banner asked to translate but no target language was provided.',
          }),
        );
        return;
      }
      // Always make sure the user can see what changed: ensure the target
      // language column is visible before any action mutates state.
      if (lang) {
        setVisibleLangs((prev) => (prev.includes(lang) ? prev : [...prev, lang]));
      }
      if (detail?.intent === 'translate') {
        setTab('editor');
        await runAiTranslateRef.current?.(lang);
      } else if (detail?.intent === 'refresh_stale') {
        try {
          const res = await fetch('/api/intelligence', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              projectId,
              action: 'start_job',
              jobType: 'refresh_stale',
              targetLanguages: lang ? [lang] : undefined,
            }),
          });
          if (!res.ok) {
            const body = (await res.json().catch(() => ({}))) as { error?: string };
            throw new Error(body.error || `HTTP ${res.status}`);
          }
          const body = (await res.json().catch(() => ({}))) as {
            jobId?: string;
            itemCount?: number;
          };
          // Surface in the global Operations Center so the user can cancel
          // the refresh even when they navigate away from the project page.
          if (body.jobId) registerOwnedJob(body.jobId);
          setMsg(
            t('editor.bannerRefreshOk', {
              defaultValue:
                'Refresh stale started for {{lang}} ({{n}} item(s)). Track it in the Intelligence tab.',
              lang: lang || '—',
              n: body.itemCount ?? 0,
            }),
          );
          setTab('intelligence');
        } catch (e) {
          setError(e instanceof Error ? e.message : 'Refresh-stale failed to start');
        }
      } else if (detail?.intent === 'review') {
        setTab('editor');
        if (lang) setVisibleLangs((prev) => (prev.includes(lang) ? prev : [...prev, lang]));
        // Banner review ALWAYS forces the unapproved filter — even when the
        // dispatch payload has no `target.filter` (banner only sends
        // languageCode; the catalog must always land on the same view the
        // banner counted). Set state and dispatch load() with overrides so
        // the fetch uses the new filter rather than the stale catalogQuery
        // captured by the useCallback closure.
        setCatalogQuery({
          q: '',
          status: 'unapproved',
          language: lang || '',
          cursor: null,
        });
        setCursorStack([]);
        await loadRef.current?.({
          resetStack: true,
          status: 'unapproved',
          language: lang,
          cursor: null,
        });
      } else if (detail?.intent === 'approve_all') {
        try {
          const res = await fetch('/api/quality', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              projectId,
              op: 'bulk',
              action: 'approve',
              filter: { languageCode: lang },
            }),
          });
          const body = (await res.json().catch(() => ({}))) as {
            error?: string;
            ok?: number;
            matched?: number;
          };
          if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
          setMsg(
            t('editor.bannerApproveOk', {
              defaultValue: 'Approved {{ok}}/{{matched}} revision(s) for {{lang}}',
              ok: body.ok ?? 0,
              matched: body.matched ?? 0,
              lang: lang || '—',
            }),
          );
          await loadRef.current?.();
        } catch (e) {
          setError(e instanceof Error ? e.message : 'Bulk approve failed');
        }
      }
    }
    function onPublish() {
      void publishRef.current?.();
    }
    window.addEventListener('lexisync:action', onAction);
    window.addEventListener('lexisync:publish', onPublish);
    return () => {
      window.removeEventListener('lexisync:action', onAction);
      window.removeEventListener('lexisync:publish', onPublish);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, t]);

  async function openHistory(keyId: string, identifier: string, languageCode: string) {
    setHistoryKey({ keyId, identifier, languageCode });
    setHistory(null);
    setHistoryLoading(true);
    try {
      const res = await fetch(
        `/api/history?projectId=${encodeURIComponent(projectId)}&keyId=${encodeURIComponent(keyId)}&languageCode=${encodeURIComponent(languageCode)}`,
      );
      if (!res.ok)
        throw new Error(
          (await res.json().catch(() => ({}))).error ||
            t('editor.historyFailed', { defaultValue: 'History failed' }),
        );
      setHistory((await res.json()) as HistoryPayload);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : t('editor.historyFailed', { defaultValue: 'History failed' }),
      );
      setHistoryKey(null);
    } finally {
      setHistoryLoading(false);
    }
  }

  async function restoreRevision(revisionId: string) {
    if (
      !window.confirm(
        t('editor.restoreConfirm', {
          defaultValue:
            'Restore this revision into the working copy? Creates a new revision (origin=restore).',
        }),
      )
    ) {
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'restore', revisionId }),
      });
      const body = await res.json();
      if (!res.ok)
        throw new Error(
          body.error || t('editor.restoreFailed', { defaultValue: 'Restore failed' }),
        );
      setMsg(t('editor.restoreOk', { defaultValue: 'Working copy restored from revision' }));
      await load();
      if (historyKey)
        await openHistory(historyKey.keyId, historyKey.identifier, historyKey.languageCode);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : t('editor.restoreFailed', { defaultValue: 'Restore failed' }),
      );
    } finally {
      setBusy(false);
    }
  }

  async function rollbackManifest(manifestId: string, versionTag: string) {
    const ok = window.confirm(
      t('editor.restoreCdnConfirm', {
        defaultValue:
          'Restore CDN version "{{version}}" from this publication manifest?\n\n• Working-copy translations are NOT changed\n• CDN is rewritten from frozen snapshots\n• Apps on that version tag will serve the restored catalog',
        version: versionTag,
      }),
    );
    if (!ok) return;
    setBusy(true);
    setError('');
    setMsg('');
    try {
      const res = await fetch('/api/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'rollback',
          manifestId,
          targetVersion: versionTag,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Rollback failed');
      setMsg(
        `CDN “${body.version}” restored from manifest ${body.manifestId?.slice(0, 8)}… (${body.entryCount} entries)`,
      );
      setLastPublish(body);
      await loadManifests();
      await loadInsights();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Rollback failed');
    } finally {
      setBusy(false);
    }
  }

  async function runCompare() {
    if (!compareA || !compareB) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(
        `/api/publish?projectId=${encodeURIComponent(projectId)}&compareA=${encodeURIComponent(compareA)}&compareB=${encodeURIComponent(compareB)}`,
      );
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Compare failed');
      setCompare(body as ComparePayload);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Compare failed');
    } finally {
      setBusy(false);
    }
  }

  const refLang = catalog?.project.referenceLng || 'en';
  const translationProgress = useMemo(() => {
    if (!catalog) return { filled: 0, total: 0, percent: 0 };
    const targetLangs = catalog.languages.filter((l) => l.code !== refLang).map((l) => l.code);
    let total = 0;
    let filled = 0;
    for (const ns of catalog.namespaces) {
      for (const k of ns.keys) {
        for (const code of targetLangs) {
          total += 1;
          if (k.translations[code]?.trim()) filled += 1;
        }
      }
    }
    return { filled, total, percent: total ? Math.round((filled / total) * 100) : 0 };
  }, [catalog, refLang]);

  // Default AI target = first non-source visible language
  useEffect(() => {
    if (!catalog) return;
    if (aiTarget && catalog.languages.some((l) => l.code === aiTarget)) return;
    const pick =
      catalog.languages.find((l) => l.code !== refLang)?.code || catalog.languages[0]?.code || '';
    setAiTarget(pick === refLang ? '' : pick);
  }, [catalog, refLang, aiTarget]);

  const refreshAiStatus = useCallback(async () => {
    if (!aiTarget || aiTarget === refLang) {
      setAiStatus(null);
      return;
    }
    const res = await fetch(
      `/api/ai/translate?projectId=${encodeURIComponent(projectId)}&language=${encodeURIComponent(aiTarget)}`,
    );
    if (!res.ok) return;
    const data = await res.json();
    setAiStatus({
      enabled: !!data.enabled,
      dirty: data.dirty ?? 0,
      cooldownMs: data.cooldownMs ?? 0,
    });
    setCooldownLeft(data.cooldownMs ?? 0);
  }, [projectId, aiTarget, refLang]);

  useEffect(() => {
    void refreshAiStatus();
  }, [refreshAiStatus]);

  // Tick cooldown bar
  useEffect(() => {
    if (cooldownLeft <= 0) return;
    const t = window.setInterval(() => {
      setCooldownLeft((ms) => {
        const next = Math.max(0, ms - 250);
        if (next === 0) void refreshAiStatus();
        return next;
      });
    }, 250);
    return () => window.clearInterval(t);
  }, [cooldownLeft > 0, refreshAiStatus]);

  async function saveCell(
    namespace: string,
    identifier: string,
    languageCode: string,
    value: string,
  ) {
    setBusy(true);
    setMsg('');
    try {
      const res = await fetch('/api/catalog', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, namespace, identifier, languageCode, value }),
      });
      if (!res.ok)
        throw new Error(
          (await res.json()).error || t('editor.saveFailed', { defaultValue: 'Save failed' }),
        );
      setMsg(
        t('editor.saved', {
          defaultValue: 'Saved {{id}} ({{lng}})',
          id: identifier,
          lng: languageCode,
        }),
      );
      // Optimistic local update
      setCatalog((c) => {
        if (!c) return c;
        return {
          ...c,
          namespaces: c.namespaces.map((ns) =>
            ns.name !== namespace
              ? ns
              : {
                  ...ns,
                  keys: ns.keys.map((k) =>
                    k.identifier !== identifier
                      ? k
                      : { ...k, translations: { ...k.translations, [languageCode]: value } },
                  ),
                },
          ),
        };
      });
    } catch (e) {
      setError(
        e instanceof Error ? e.message : t('editor.saveFailed', { defaultValue: 'Save failed' }),
      );
    } finally {
      setBusy(false);
    }
  }

  async function addLanguage() {
    const code = newLangCode.trim().toLowerCase();
    if (!code) return;
    setBusy(true);
    setError('');
    setMsg('');
    try {
      const res = await fetch('/api/catalog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          code,
          name: newLangName.trim() || code,
        }),
      });
      const body = await res.json();
      if (!res.ok)
        throw new Error(
          body.error || t('editor.addLangFailed', { defaultValue: 'Add language failed' }),
        );
      setMsg(`Language “${code}” added — fill the new column, then Publish catalog`);
      setNewLangCode('');
      setNewLangName('');
      await load();
      setVisibleLangs((prev) => (prev.includes(code) ? prev : [...prev, code]));
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : t('editor.addLangFailed', { defaultValue: 'Add language failed' }),
      );
    } finally {
      setBusy(false);
    }
  }

  async function publish() {
    const v = version.trim();
    if (!v) return;
    if (v === 'latest') {
      setError('“latest” is reserved for the working copy — pick production or a version tag');
      return;
    }
    const ok = window.confirm(
      `Publish full catalog as “${v}”?\n\n` +
        `• All namespaces × all languages\n` +
        `• Uploads to CDN (Vercel Blob)\n` +
        `• Floating tag is live immediately (max-age=0)\n` +
        `• Overwrites previous “${v}” if it exists`,
    );
    if (!ok) return;

    setBusy(true);
    setMsg('');
    setError('');
    setLastPublish(null);
    try {
      const res = await fetch('/api/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, version: v }),
      });
      const body = await res.json();
      if (!res.ok)
        throw new Error(
          body.error || t('editor.publishFailed', { defaultValue: 'Publish failed' }),
        );
      setLastPublish(body);
      setMsg(
        body.blobOk === false
          ? `Published “${body.version}” to DB but CDN blob upload had issues: ${body.error || 'unknown'}`
          : `Live now: “${body.version}” — ${body.languages?.length || 0} languages × ${body.namespaces?.length || 0} namespaces (${body.slices} CDN slices)`,
      );
      await loadInsights();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : t('editor.publishFailed', { defaultValue: 'Publish failed' }),
      );
    } finally {
      setBusy(false);
    }
  }

  /**
   * Translate dirty keys for a single target language. The optional
   * `languageCode` overrides the toolbar `aiTarget` dropdown so listeners
   * (banner CustomEvents) can drive this with a known language instead of
   * racing React's async setState.
   */
  async function runAiTranslate(languageCode?: string) {
    const target = languageCode ?? aiTarget;
    if (!target || aiBusy) return;
    if (languageCode) setAiTarget(languageCode);
    setAiBusy(true);
    setMsg('');
    try {
      let jobId: string | null = null;
      let totalTranslated = 0;
      let remaining = 0;
      let guard = 0;
      // Drain full dirty set: server runs ~55s of segments per call; we continue.
      while (guard < 40) {
        guard += 1;
        const res: Response = await fetch('/api/ai/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId,
            languageCode: target,
            ...(jobId ? { jobId } : {}),
          }),
        });
        const body = (await res.json().catch(() => ({}))) as {
          error?: string;
          cooldownMs?: number;
          translated?: number;
          remainingDirty?: number;
          jobId?: string;
          complete?: boolean;
          debug?: unknown;
        };
        if (!res.ok) {
          if (body.cooldownMs) setCooldownLeft(body.cooldownMs);
          throw new Error(body.error || `HTTP ${res.status}`);
        }
        totalTranslated += Number(body.translated) || 0;
        if (body.debug && (Number(body.translated) || 0) === 0) {
          console.warn('[ai/translate debug]', body.debug);
        }
        remaining = Number(body.remainingDirty) || 0;
        jobId = (body.jobId as string) || jobId;
        setAiStatus((s) => (s ? { ...s, dirty: remaining, cooldownMs: body.cooldownMs || 0 } : s));
        setMsg(
          t('editor.aiProgress', {
            defaultValue: 'AI progress → {{lng}}: {{n}} written, {{left}} left…',
            lng: target,
            n: totalTranslated,
            left: remaining,
          }),
        );
        if (body.complete || remaining <= 0) {
          setCooldownLeft(body.cooldownMs || 60_000);
          setMsg(
            t('editor.aiDone', {
              defaultValue: 'AI translated {{n}} key(s) → {{lng}} (full catalog)',
              n: totalTranslated,
              lng: target,
            }),
          );
          break;
        }
        await new Promise((r) => setTimeout(r, 400));
      }
      if (remaining > 0) {
        const dbg =
          totalTranslated === 0
            ? ' — check browser console [ai/translate debug] or Jobs panel'
            : '';
        setMsg(
          t('editor.aiPartial', {
            defaultValue:
              'AI translated {{n}} key(s) → {{lng}} · {{left}} still need translation (click again){{dbg}}',
            n: totalTranslated,
            lng: target,
            left: remaining,
            dbg,
          }),
        );
      }
      await load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'AI translate failed');
    } finally {
      setAiBusy(false);
      void refreshAiStatus();
    }
  }

  /**
   * Translate dirty keys for every non-source language in this project.
   * Runs sequentially because each language is rate-limited; we respect
   * the cooldown between calls and surface a per-language error if any.
   */
  async function runAiTranslateAll() {
    if (!catalog) return;
    const targets = catalog.languages
      .filter((l) => isRealLangCode(l.code) && l.code !== refLang)
      .map((l) => l.code);
    if (targets.length === 0) return;
    setAiAllBusy(true);
    setError('');
    setAiAllProgress({
      done: 0,
      total: targets.length,
      current: targets[0],
      translated: 0,
      errors: [],
    });
    let translated = 0;
    const errors: string[] = [];
    for (let i = 0; i < targets.length; i++) {
      const lng = targets[i];
      setAiAllProgress({ done: i, total: targets.length, current: lng, translated, errors });
      try {
        const res = await fetch('/api/ai/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ projectId, languageCode: lng }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          errors.push(`${lng}: ${body.error || `HTTP ${res.status}`}`);
          // Honour cooldown even on failure — wait or break if explicitly throttled.
          if (res.status === 429 && typeof body.cooldownMs === 'number' && body.cooldownMs > 0) {
            await new Promise((r) => setTimeout(r, Math.min(body.cooldownMs, 60_000)));
          }
          continue;
        }
        translated += Number(body.translated) || 0;
      } catch (e) {
        errors.push(`${lng}: ${e instanceof Error ? e.message : 'unknown error'}`);
      }
      // Small spacing between requests so we don't trip the gateway.
      if (i < targets.length - 1) {
        await new Promise((r) => setTimeout(r, 600));
      }
    }
    setAiAllProgress({
      done: targets.length,
      total: targets.length,
      current: null,
      translated,
      errors,
    });
    setMsg(
      t('editor.aiAllDone', {
        defaultValue: 'AI translated {{n}} key(s) across {{langs}} languages ({{err}} errors)',
        n: translated,
        langs: targets.length,
        err: errors.length,
      }),
    );
    setAiAllBusy(false);
    await load();
  }

  const cooldownTotal = 60_000;
  const cooldownPct =
    cooldownLeft > 0 ? Math.min(100, Math.round((cooldownLeft / cooldownTotal) * 100)) : 0;
  const aiCanRun =
    !!aiStatus?.enabled &&
    !!aiTarget &&
    aiTarget !== refLang &&
    (aiStatus.dirty || 0) > 0 &&
    cooldownLeft <= 0 &&
    !aiBusy &&
    !busy;

  function toggleLangColumn(code: string) {
    setVisibleLangs((prev) => {
      if (prev.includes(code)) {
        if (prev.length === 1) return prev;
        return prev.filter((c) => c !== code);
      }
      return [...prev, code];
    });
  }

  const cdnBase = typeof window !== 'undefined' ? window.location.origin : '';

  const sortedVisible = useMemo(() => {
    if (!catalog) return visibleLangs;
    const codes = new Set(catalog.languages.map((l) => l.code));
    const kept = visibleLangs.filter((c) => codes.has(c));
    // Selection order is display order; the source column is always first.
    if (!kept.includes(refLang) && codes.has(refLang)) return [refLang, ...kept];
    return kept;
  }, [visibleLangs, catalog, refLang]);

  // One continuous table: namespaces alphabetical, keys alphabetical within
  // each namespace. Empty sections are dropped (search with no matches).
  const sortedSections = useMemo<EditorSection[]>(() => {
    if (!catalog) return [];
    return catalog.namespaces
      .filter((ns) => ns.keys.length > 0)
      .map((ns) => ({
        name: ns.name,
        rows: [...ns.keys]
          .sort((a, b) => a.identifier.localeCompare(b.identifier))
          .map((k) => ({
            id: k.id,
            identifier: k.identifier,
            namespace: ns.name,
            translations: k.translations,
            meta: k.meta as EditorRow['meta'],
          })),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [catalog]);

  const totalVisibleKeys = useMemo(
    () => sortedSections.reduce((n, s) => n + s.rows.length, 0),
    [sortedSections],
  );

  if (error && !catalog) {
    return (
      <div className="p-4 sm:p-6 lg:p-8">
        <p className="text-red-600">{error}</p>
        <Link href="/dashboard" className="text-lx-accent text-sm">
          {t('editor.backDashboard', { defaultValue: '← Dashboard' })}
        </Link>
      </div>
    );
  }

  if (!catalog) {
    return (
      <div role="status" aria-live="polite" aria-busy="true" className="p-4 sm:p-6 lg:p-8">
        <div className="mb-4 h-8 w-48 animate-pulse motion-reduce:animate-none rounded bg-lx-line" />
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="flex items-center gap-3 rounded border border-lx-line bg-white p-3"
            >
              <div className="h-4 w-48 animate-pulse motion-reduce:animate-none rounded bg-lx-line" />
              <div className="h-4 flex-1 animate-pulse motion-reduce:animate-none rounded bg-lx-line" />
              <div className="h-4 w-20 animate-pulse motion-reduce:animate-none rounded bg-lx-line" />
            </div>
          ))}
        </div>
        <span className="sr-only">{t('editor.loading', { defaultValue: 'Loading catalog…' })}</span>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <Link href="/dashboard" className="text-sm text-lx-accent">
            {t('editor.backProjects', { defaultValue: '← Projects' })}
          </Link>
          <h1 className="text-3xl font-bold text-lx-ink mt-2">{catalog.project.name}</h1>
          <div className="flex flex-wrap items-center gap-3 mt-2">
            <p className="text-slate-500 text-sm font-mono">{projectId}</p>
            <Link
              href={`/projects/${projectId}/settings`}
              className="text-sm text-lx-accent hover:underline"
            >
              {t('editor.openSettings', { defaultValue: 'Project settings →' })}
            </Link>
          </div>
        </div>
      </div>

      <p className="text-xs text-slate-500 mb-4 max-w-3xl">
        {t('editor.publishHint', {
          defaultValue:
            'Publish freezes the full catalog to Vercel Blob CDN. Floating tags (e.g. production) revalidate immediately; content-hash URLs stay cached for 1 year.',
        })}
      </p>

      {lastPublish && (
        <div className="mb-6 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <p className="font-semibold text-emerald-900">
              {t('editor.cdnLive', { defaultValue: '✓ CDN live — version' })}{' '}
              <code className="font-mono">{lastPublish.version}</code>
              {lastPublish.publishedAt ? (
                <span className="font-normal text-emerald-800/80 ml-2 text-xs">
                  {new Date(lastPublish.publishedAt).toLocaleString()}
                </span>
              ) : null}
            </p>
            {lastPublish.blobOk === false && (
              <span className="text-xs font-medium text-amber-800 bg-amber-100 px-2 py-0.5 rounded">
                {t('editor.blobWarning', { defaultValue: 'Blob warning' })}
              </span>
            )}
          </div>
          <p className="text-emerald-900/80 text-xs mb-3">
            {lastPublish.slices} slices · {(lastPublish.languages || []).join(', ')} · ns:{' '}
            {(lastPublish.namespaces || []).join(', ')}
          </p>
          <div className="space-y-1.5 font-mono text-[11px] text-slate-700 break-all">
            <p>
              <span className="text-slate-500">
                {t('editor.appCdn', { defaultValue: 'App CDN (tag):' })}{' '}
              </span>
              {typeof window !== 'undefined'
                ? `${window.location.origin}/cdn/${projectId}/${lastPublish.version}/en/${lastPublish.namespaces?.[0] || 'common'}`
                : `/cdn/${projectId}/${lastPublish.version}/…`}
            </p>
            {process.env.NEXT_PUBLIC_CDN_URL && (
              <p>
                <span className="text-slate-500">
                  {t('editor.customDomain', { defaultValue: 'Custom domain:' })}{' '}
                </span>
                {process.env.NEXT_PUBLIC_CDN_URL.replace(/\/$/, '')}/{projectId}/
                {lastPublish.version}/en/
                {lastPublish.namespaces?.[0] || 'common'}.json
              </p>
            )}
            {lastPublish.sampleUrls?.[0]?.hash && (
              <p>
                <span className="text-slate-500">
                  {t('editor.immutableUrl', { defaultValue: 'Immutable hash URL:' })}{' '}
                </span>
                {lastPublish.sampleUrls[0].hash}
              </p>
            )}
          </div>
          <p className="text-[11px] text-emerald-900/70 mt-3">
            {t('editor.verifyCdn', {
              defaultValue:
                'Verify: open the tag URL in a new tab — you should see JSON immediately after publish.',
            })}
          </p>
        </div>
      )}

      <div className="flex gap-2 mb-6 border-b border-lx-line overflow-x-auto">
        {(
          [
            ['editor', t('editor.tab.translations', { defaultValue: 'Translations' })],
            ['quality', t('editor.tab.quality', { defaultValue: 'Quality & review' })],
            ['intelligence', t('editor.tab.intelligence', { defaultValue: 'Intelligence' })],
            ['releases', t('editor.tab.releases', { defaultValue: 'Releases & history' })],
            ['stats', t('editor.tab.stats', { defaultValue: 'CDN stats & audit' })],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px shrink-0 ${
              tab === id
                ? 'border-lx-accent text-lx-accent'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {label}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-2 pb-2" />
      </div>

      {(msg || error) && (
        <p className={`mb-4 text-sm ${error ? 'text-red-600' : 'text-emerald-600'}`}>
          {error || msg}
        </p>
      )}

      {tab === 'quality' && (
        <ProjectQualityPanel
          projectId={projectId}
          languages={(catalog?.languages || []).map((l) => l.code)}
        />
      )}

      {tab === 'intelligence' && (
        <ProjectIntelligencePanel
          projectId={projectId}
          languages={(catalog?.languages || []).map((l) => l.code)}
        />
      )}

      {tab === 'releases' && (
        <div className="space-y-8">
          <section className="rounded-xl border border-lx-line bg-white p-4 sm:p-6">
            <h2 className="mb-1 font-semibold text-lx-ink">
              {t('editor.rollbackHowTitle', { defaultValue: 'How rollback works' })}
            </h2>
            <p className="mb-3 max-w-3xl text-sm text-lx-ink-muted">
              {t('editor.rollbackHowBody', {
                defaultValue:
                  'Each publish freezes a PublicationManifest: exact values + revision IDs. Restore to CDN rewrites only the published CDN tag from those snapshots. Your editor working copy stays as-is — apps on that version tag get the old catalog back.',
              })}
            </p>
            <p className="text-xs text-slate-500">
              {t('editor.rollbackHowFoot', {
                defaultValue:
                  'Working-copy undo is separate: open a key’s history → Restore revision (creates a new revision with origin restore).',
              })}
            </p>
          </section>

          <section className="rounded-xl border border-lx-line bg-white p-4 sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-semibold text-lx-ink">
                  {t('editor.manifestsTitle', { defaultValue: 'Publication manifests' })}
                </h2>
                <p className="text-sm text-slate-500">
                  {t('editor.manifestsSub', { defaultValue: 'Every publish / rollback attempt.' })}
                </p>
              </div>
              <button
                type="button"
                disabled={manifestsLoading || busy}
                onClick={() => void loadManifests()}
                className="rounded-lg border border-lx-line px-3 py-1.5 text-sm text-slate-700"
              >
                {manifestsLoading
                  ? t('editor.loadingShort', { defaultValue: 'Loading…' })
                  : t('editor.refresh', { defaultValue: 'Refresh' })}
              </button>
            </div>
            {manifestsLoading && !manifests.length ? (
              <p className="text-sm text-slate-500">
                {t('editor.loadingManifests', { defaultValue: 'Loading manifests…' })}
              </p>
            ) : !manifests.length ? (
              <p className="text-sm text-slate-500">
                {t('editor.noManifests', {
                  defaultValue: 'No manifests yet — publish once to create the first freeze.',
                })}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[44rem] text-sm">
                  <thead className="text-left text-slate-500">
                    <tr>
                      <th className="pb-2 font-medium">
                        {t('editor.col.when', { defaultValue: 'When' })}
                      </th>
                      <th className="pb-2 font-medium">
                        {t('editor.col.version', { defaultValue: 'Version' })}
                      </th>
                      <th className="pb-2 font-medium">
                        {t('editor.col.status', { defaultValue: 'Status' })}
                      </th>
                      <th className="pb-2 font-medium">
                        {t('editor.col.source', { defaultValue: 'Source' })}
                      </th>
                      <th className="pb-2 font-medium">
                        {t('editor.col.entries', { defaultValue: 'Entries' })}
                      </th>
                      <th className="pb-2 font-medium">
                        {t('editor.col.who', { defaultValue: 'Who' })}
                      </th>
                      <th className="pb-2 font-medium">
                        {t('editor.col.actions', { defaultValue: 'Actions' })}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {manifests.map((m) => (
                      <tr key={m.id} className="border-t border-slate-100 align-top">
                        <td className="whitespace-nowrap py-2 text-xs text-lx-ink-muted">
                          {new Date(m.publishedAt || m.createdAt).toLocaleString()}
                        </td>
                        <td className="py-2 font-mono text-xs">
                          {m.version}
                          {m.restoredFromId ? (
                            <span className="mt-0.5 block text-[10px] text-amber-700">
                              {t('editor.rollback', { defaultValue: 'rollback' })}
                            </span>
                          ) : null}
                        </td>
                        <td className="py-2">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                              m.status === 'published'
                                ? 'bg-emerald-50 text-emerald-800'
                                : m.status === 'failed'
                                  ? 'bg-red-50 text-red-700'
                                  : 'bg-slate-100 text-lx-ink-muted'
                            }`}
                          >
                            {m.status}
                          </span>
                          {m.error ? (
                            <span className="mt-1 block max-w-[12rem] text-[10px] text-red-600">
                              {m.error}
                            </span>
                          ) : null}
                        </td>
                        <td className="py-2 text-xs capitalize text-lx-ink-muted">{m.source}</td>
                        <td className="py-2 text-xs">{m.entryCount}</td>
                        <td className="break-all py-2 text-xs text-slate-500">
                          {m.actorEmail || '—'}
                        </td>
                        <td className="py-2">
                          <div className="flex flex-wrap gap-1">
                            <button
                              type="button"
                              disabled={busy || m.status !== 'published'}
                              onClick={() => void rollbackManifest(m.id, m.version)}
                              className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-xs text-amber-900 disabled:opacity-40"
                              title="Rewrite CDN tag from this frozen snapshot"
                            >
                              Restore to CDN
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCompareA(m.id);
                                setTab('releases');
                              }}
                              className="rounded border border-lx-line px-2 py-1 text-xs text-lx-ink-muted"
                            >
                              Use as A
                            </button>
                            <button
                              type="button"
                              onClick={() => setCompareB(m.id)}
                              className="rounded border border-lx-line px-2 py-1 text-xs text-lx-ink-muted"
                            >
                              Use as B
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="rounded-xl border border-lx-line bg-white p-4 sm:p-6">
            <h2 className="mb-1 font-semibold text-lx-ink">Diff two publications</h2>
            <p className="mb-4 text-sm text-slate-500">
              Compare frozen catalogs (not the live editor). B is typically the newer publish.
            </p>
            <div className="mb-4 flex flex-wrap items-end gap-3">
              <label className="text-xs text-slate-500">
                {t('editor.diffALabel', { defaultValue: 'Manifest A (older)' })}
                <select
                  className="mt-1 block max-w-full rounded-lg border border-slate-300 px-2 py-2 font-mono text-xs sm:min-w-[16rem]"
                  value={compareA}
                  onChange={(e) => setCompareA(e.target.value)}
                >
                  <option value="" disabled>
                    {t('editor.diffPickA', { defaultValue: 'Select manifest A' })}
                  </option>
                  {manifests.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.version} · {new Date(m.createdAt).toLocaleString()} · {m.id.slice(0, 8)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-slate-500">
                {t('editor.diffBLabel', { defaultValue: 'Manifest B (newer)' })}
                <select
                  className="mt-1 block max-w-full rounded-lg border border-slate-300 px-2 py-2 font-mono text-xs sm:min-w-[16rem]"
                  value={compareB}
                  onChange={(e) => setCompareB(e.target.value)}
                >
                  <option value="" disabled>
                    {t('editor.diffPickB', { defaultValue: 'Select manifest B' })}
                  </option>
                  {manifests.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.version} · {new Date(m.createdAt).toLocaleString()} · {m.id.slice(0, 8)}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={busy || !compareA || !compareB || compareA === compareB}
                onClick={() => void runCompare()}
                className="rounded-lg bg-lx-ink px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
              >
                Compare
              </button>
            </div>
            {compare && (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-3 text-sm">
                  <span className="rounded-lg bg-emerald-50 px-3 py-1 text-emerald-800">
                    +{compare.summary.added} added
                  </span>
                  <span className="rounded-lg bg-red-50 px-3 py-1 text-red-800">
                    −{compare.summary.removed} removed
                  </span>
                  <span className="rounded-lg bg-amber-50 px-3 py-1 text-amber-900">
                    ~{compare.summary.changed} changed
                  </span>
                  <span className="rounded-lg bg-slate-100 px-3 py-1 text-lx-ink-muted">
                    {compare.summary.unchanged} unchanged
                  </span>
                </div>
                {compare.changed.length > 0 && (
                  <div>
                    <h3 className="mb-2 text-sm font-medium text-slate-800">Changed</h3>
                    <ul className="max-h-64 space-y-2 overflow-y-auto text-xs">
                      {compare.changed.map((c, i) => (
                        <li
                          key={`${c.namespace}-${c.identifier}-${c.languageCode}-${i}`}
                          className="rounded-lg border border-slate-100 bg-slate-50 p-2"
                        >
                          <p className="font-mono text-slate-700">
                            {c.namespace}.{c.identifier}{' '}
                            <span className="text-slate-400">[{c.languageCode}]</span>
                          </p>
                          <p className="mt-1 text-red-700/90 line-through">{c.from || '∅'}</p>
                          <p className="text-emerald-800">{c.to || '∅'}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {compare.added.length > 0 && (
                  <div>
                    <h3 className="mb-2 text-sm font-medium text-slate-800">Added in B</h3>
                    <ul className="max-h-40 space-y-1 overflow-y-auto text-xs text-lx-ink-muted">
                      {compare.added.map((c, i) => (
                        <li key={`a-${i}`} className="font-mono">
                          + {c.namespace}.{c.identifier} [{c.languageCode}]: {c.value.slice(0, 80)}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {compare.removed.length > 0 && (
                  <div>
                    <h3 className="mb-2 text-sm font-medium text-slate-800">Removed in B</h3>
                    <ul className="max-h-40 space-y-1 overflow-y-auto text-xs text-lx-ink-muted">
                      {compare.removed.map((c, i) => (
                        <li key={`r-${i}`} className="font-mono">
                          − {c.namespace}.{c.identifier} [{c.languageCode}]: {c.value.slice(0, 80)}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'stats' && (
        <div className="space-y-8">
          <section className="bg-white border border-lx-line rounded-xl p-6">
            <h2 className="font-semibold text-lx-ink mb-1">CDN downloads (last 30 days)</h2>
            <p className="text-sm text-slate-500 mb-4">
              Successful GETs on{' '}
              <code className="text-xs bg-slate-100 px-1 rounded">/api/cdn/…</code> per version.
            </p>
            {!insights ? (
              <p className="text-slate-400 text-sm">Loading…</p>
            ) : (
              <>
                <p className="text-3xl font-bold text-lx-ink mb-4">
                  {insights.cdn.totalHits.toLocaleString()}{' '}
                  <span className="text-base font-medium text-slate-500">hits</span>
                </p>
                {insights.cdn.versions.length === 0 ? (
                  <p className="text-sm text-slate-500">No CDN traffic recorded yet.</p>
                ) : (
                  <table className="w-full text-sm">
                    <thead className="text-left text-slate-500">
                      <tr>
                        <th className="pb-2 font-medium">
                          {t('editor.col.version', { defaultValue: 'Version' })}
                        </th>
                        <th className="pb-2 font-medium">Hits</th>
                        <th className="pb-2 font-medium">By day</th>
                      </tr>
                    </thead>
                    <tbody>
                      {insights.cdn.versions.map((v) => (
                        <tr key={v.version} className="border-t border-slate-100">
                          <td className="py-2 font-mono text-xs">{v.version}</td>
                          <td className="py-2 font-semibold">{v.hits.toLocaleString()}</td>
                          <td className="py-2 text-xs text-slate-500">
                            {v.days
                              .slice(0, 7)
                              .map((d) => `${d.day}: ${d.hits}`)
                              .join(' · ')}
                            {v.days.length > 7 ? ' …' : ''}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </>
            )}
          </section>

          <section className="bg-white border border-lx-line rounded-xl p-6">
            <h2 className="font-semibold text-lx-ink mb-1">Publish audit log</h2>
            <p className="text-sm text-slate-500 mb-4">Who published which version, and when.</p>
            {!insights?.audit?.length ? (
              <p className="text-sm text-slate-500">
                No publishes recorded yet (new audit starts now).
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-slate-500">
                    <tr>
                      <th className="pb-2 font-medium">
                        {t('editor.col.when', { defaultValue: 'When' })}
                      </th>
                      <th className="pb-2 font-medium">
                        {t('editor.col.version', { defaultValue: 'Version' })}
                      </th>
                      <th className="pb-2 font-medium">
                        {t('editor.col.who', { defaultValue: 'Who' })}
                      </th>
                      <th className="pb-2 font-medium">
                        {t('editor.col.source', { defaultValue: 'Source' })}
                      </th>
                      <th className="pb-2 font-medium">Scope</th>
                    </tr>
                  </thead>
                  <tbody>
                    {insights.audit.map((e) => (
                      <tr key={e.id} className="border-t border-slate-100 align-top">
                        <td className="py-2 text-xs text-lx-ink-muted whitespace-nowrap">
                          {new Date(e.createdAt).toLocaleString()}
                        </td>
                        <td className="py-2 font-mono text-xs">{e.version}</td>
                        <td className="py-2">
                          <div className="font-medium">{e.userName || '—'}</div>
                          <div className="text-xs text-slate-500">
                            {e.userEmail ||
                              e.userId ||
                              t('editor.apiKey', { defaultValue: 'API key' })}
                          </div>
                        </td>
                        <td className="py-2 capitalize text-xs">{e.source}</td>
                        <td className="py-2 text-xs text-lx-ink-muted">
                          {e.languages?.join(', ')} · {e.namespaces?.join(', ')} · {e.slices} slices
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'editor' && (
        <>
          <nav
            data-testid="translations-toolbar"
            aria-label="Editor navigation"
            className="mb-4 flex flex-wrap items-center gap-2"
          >
            <input
              data-testid="search-keys-input"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search keys…"
              className="h-10 rounded-lg border border-slate-300 px-3 text-sm"
            />
            <button
              data-testid="manage-columns-button"
              type="button"
              aria-label="Manage columns"
              aria-haspopup="dialog"
              onClick={() => setColumnsOpen(true)}
              className="h-10 rounded-lg border border-slate-200 px-3 text-sm"
            >
              + Columns
            </button>
            <button
              data-testid="add-key-button"
              type="button"
              onClick={() => setAddKeyOpen(true)}
              className="h-10 rounded-lg bg-lx-accent px-4 py-2 text-sm font-semibold text-white hover:bg-lx-accent"
            >
              Add key
            </button>
            <div className="ml-auto flex items-center gap-2">
              <label className="text-sm">
                <span className="sr-only">
                  {t('editor.publishAs', { defaultValue: 'Publish as version' })}
                </span>
                <input
                  className="border border-lx-line rounded-lg px-3 py-2 w-32 font-mono text-sm"
                  value={version}
                  onChange={(e) => setVersion(e.target.value)}
                  placeholder="production"
                  list="version-suggestions"
                  aria-label={t('editor.publishAs', { defaultValue: 'Publish as version' })}
                />
                <datalist id="version-suggestions">
                  <option value="production" />
                  <option value="staging" />
                </datalist>
              </label>
              <div data-testid="publish-control" className="flex items-center gap-3">
                <span
                  data-testid="publish-percentage"
                  role="progressbar"
                  aria-valuenow={translationProgress.percent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Translation progress"
                  className="text-xs text-slate-500"
                >
                  {translationProgress.percent}% translated ({translationProgress.filled}/
                  {translationProgress.total})
                </span>
                <span data-testid="publish-last" className="text-xs text-slate-500">
                  {lastPublish?.publishedAt
                    ? `Last published: ${new Date(lastPublish.publishedAt).toLocaleDateString()}`
                    : 'Never published'}
                </span>
                {lastPublish?.publishedAt ? (
                  <span
                    data-testid="publish-changes"
                    className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-900"
                  >
                    0 changes since
                  </span>
                ) : null}
                <button
                  type="button"
                  data-testid="publish-status"
                  disabled={busy || !version.trim()}
                  onClick={() => void publish()}
                  aria-busy={busy}
                  aria-label={`Publish to CDN (version ${version.trim() || 'production'})`}
                  className="bg-lx-accent text-white px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50"
                  title={t('editor.publishTitle', {
                    defaultValue:
                      'Snapshots the entire working copy to CDN (all languages & namespaces)',
                  })}
                >
                  {busy
                    ? t('editor.publishing', { defaultValue: 'Publishing…' })
                    : t('editor.publish', { defaultValue: 'Publish to CDN' })}
                </button>
              </div>
            </div>
          </nav>

          {addLangOpen && (
            <div
              data-testid="add-language-dialog"
              className="mb-4 rounded-xl border border-lx-line bg-white p-4"
            >
              <LanguageMultiSelect value={selectedLangs} onChange={setSelectedLangs} exclude={[]} />
              <div className="mt-2 flex gap-2">
                <input
                  placeholder="custom code"
                  value={newLangCode}
                  onChange={(e) => setNewLangCode(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
                <button
                  data-testid="add-language-submit"
                  type="button"
                  disabled={busy || (selectedLangs.length === 0 && !newLangCode.trim())}
                  onClick={async () => {
                    const codes = [...selectedLangs];
                    if (newLangCode.trim()) codes.push(newLangCode.trim().toLowerCase());
                    for (const code of codes) {
                      setNewLangCode(code);
                      setNewLangName(code);
                      await addLanguage();
                    }
                    setSelectedLangs([]);
                    setNewLangCode('');
                    setNewLangName('');
                    setAddLangOpen(false);
                  }}
                  className="rounded-lg bg-lx-ink px-3 py-1.5 text-sm text-white disabled:opacity-50"
                >
                  Add ({selectedLangs.length + (newLangCode.trim() ? 1 : 0)})
                </button>
              </div>
            </div>
          )}

          {/* Catalog filter / pagination toolbar (Slice D). */}

          {addKeyOpen && (
            <div
              data-testid="add-key-dialog"
              className="fixed inset-0 z-50 flex items-center justify-center bg-lx-ink/40"
            >
              <div className="w-full max-w-lg rounded-xl bg-white p-6">
                <h3 className="mb-4 text-lg font-semibold">Add key</h3>
                <input
                  data-testid="add-key-name"
                  value={addKeyName}
                  onChange={(e) => setAddKeyName(e.target.value)}
                  placeholder="common.welcome.title"
                  className="mb-3 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
                <select
                  data-testid="add-key-namespace"
                  value={addKeyNamespace || catalog.namespaces[0]?.name || ''}
                  onChange={(e) => setAddKeyNamespace(e.target.value)}
                  className="mb-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {catalog.namespaces.map((ns) => (
                    <option key={ns.name} value={ns.name}>
                      {ns.name}
                    </option>
                  ))}
                  <option value="__new__">Create new namespace</option>
                </select>
                {addKeyNamespace === '__new__' && (
                  <input
                    data-testid="add-key-namespace-new"
                    placeholder="new namespace"
                    className="mb-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    onChange={(e) => setAddKeyNamespace(e.target.value)}
                  />
                )}
                <textarea
                  data-testid="add-key-description"
                  value={addKeyDescription}
                  onChange={(e) => setAddKeyDescription(e.target.value)}
                  placeholder="What this key is for"
                  maxLength={280}
                  className="mb-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                {addKeyError && (
                  <p
                    data-testid="add-key-error"
                    role="alert"
                    className="mb-3 text-sm text-rose-600"
                  >
                    {addKeyError}
                  </p>
                )}
                <div className="flex justify-end gap-2">
                  <button
                    data-testid="add-key-cancel"
                    type="button"
                    onClick={() => {
                      setAddKeyOpen(false);
                      setAddKeyName('');
                      setAddKeyError('');
                    }}
                    className="rounded-lg border border-lx-line px-4 py-2 text-sm text-lx-ink-muted"
                  >
                    Cancel
                  </button>
                  <button
                    data-testid="add-key-submit"
                    type="button"
                    disabled={addKeyBusy || !addKeyName.trim()}
                    onClick={async () => {
                      setAddKeyBusy(true);
                      setAddKeyError('');
                      try {
                        const ns =
                          addKeyNamespace && addKeyNamespace !== '__new__'
                            ? addKeyNamespace
                            : catalog.namespaces[0]?.name || 'common';
                        const res = await fetch('/api/catalog', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            projectId,
                            identifier: addKeyName.trim(),
                            namespace: ns,
                          }),
                        });
                        const data = await res.json();
                        if (!res.ok) throw new Error(data.error || 'Failed to add key');
                        setAddKeyOpen(false);
                        setAddKeyName('');
                        await load();
                      } catch (e) {
                        setAddKeyError(e instanceof Error ? e.message : 'Failed to add key');
                      } finally {
                        setAddKeyBusy(false);
                      }
                    }}
                    className="rounded-lg bg-lx-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {addKeyBusy ? 'Saving…' : 'Save key'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {columnsOpen && (
            <div
              data-testid="manage-columns-dialog"
              role="dialog"
              aria-modal
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40"
            >
              <div className="w-full max-w-md rounded-xl bg-white p-6">
                <h3 className="text-lg font-semibold">Manage columns</h3>
                <p className="mt-1 text-sm text-slate-500">
                  Choose which languages appear in the editor. The source language is always shown.
                </p>
                <input
                  data-testid="manage-columns-search"
                  value={columnSearch}
                  onChange={(e) => setColumnSearch(e.target.value)}
                  placeholder="Search languages…"
                  className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <div className="mt-2 flex gap-3 text-xs">
                  <button
                    data-testid="manage-columns-select-all"
                    type="button"
                    onClick={() => setVisibleLangs(catalog.languages.map((l) => l.code))}
                  >
                    Select all
                  </button>
                  <button
                    data-testid="manage-columns-select-none"
                    type="button"
                    onClick={() => setVisibleLangs([])}
                  >
                    Select none
                  </button>
                </div>
                <div className="mt-3 max-h-[60vh] overflow-y-auto">
                  {catalog.languages
                    .filter((l) => l.code.toLowerCase().includes(columnSearch.toLowerCase()))
                    .map((l) => {
                      const isSource = l.code === refLang;
                      return (
                        <label
                          key={l.code}
                          data-testid="manage-columns-option"
                          data-code={l.code}
                          className="flex items-center gap-2 py-1 text-sm"
                        >
                          <input
                            type="checkbox"
                            checked={isSource || visibleLangs.includes(l.code)}
                            disabled={isSource}
                            onChange={() => toggleLangColumn(l.code)}
                          />
                          <span className="font-mono text-xs">{l.code}</span>
                          {isSource && (
                            <span className="rounded bg-sky-50 px-1.5 text-[10px] text-sky-700">
                              Source
                            </span>
                          )}
                        </label>
                      );
                    })}
                </div>
                <div className="mt-4 flex justify-end">
                  <button
                    data-testid="manage-columns-done"
                    type="button"
                    onClick={() => setColumnsOpen(false)}
                    className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white"
                  >
                    Done
                  </button>
                </div>
              </div>
            </div>
          )}

          {catalog.namespaces.length === 0 && searchInput.trim().length === 0 && (
            <EmptyState
              variant="no-data"
              title="No keys yet"
              description="Sync keys from your app or enable saveMissing to auto-create them."
              primaryAction={
                <button
                  data-testid="add-first-key-cta"
                  onClick={() => setAddKeyOpen(true)}
                  className="text-sm font-medium text-lx-accent hover:underline"
                >
                  Add your first key
                </button>
              }
              secondaryAction={
                <a href="/settings" className="rounded-lg border border-lx-line px-4 py-2 text-sm">
                  Enable saveMissing
                </a>
              }
              dataTestId="editor-empty"
            />
          )}
          {searchInput.trim().length > 2 && totalVisibleKeys === 0 && (
            <EmptyState
              variant="filtered-empty"
              title={`0 of ${catalogPage?.total ?? 0} keys visible`}
              description="Try clearing or changing your filters."
              primaryAction={
                <button
                  data-testid="clear-filter-button"
                  onClick={() => setSearchInput('')}
                  className="ml-2 text-lx-accent"
                >
                  Clear filter
                </button>
              }
              dataTestId="filter-empty-banner"
            />
          )}

          {sortedSections.length > 0 && (
            <div className="bg-white border border-lx-line rounded-xl overflow-hidden">
              <EditorGrid
                sections={sortedSections}
                visibleLangs={sortedVisible}
                refLang={refLang}
                density="compact"
                busy={busy}
                hasMore={!!catalogPage?.nextCursor}
                loadingMore={loadingMore}
                onEndReached={() => void loadMore()}
                onSaveCell={(identifier, code, v, ns) =>
                  void saveCell(ns ?? '', identifier, code, v)
                }
                onOpenHistory={(keyId, identifier, code) =>
                  void openHistory(keyId, identifier, code)
                }
              />
            </div>
          )}
        </>
      )}

      {/* Key revision history drawer */}
      {historyKey && (
        <div className="fixed inset-0 z-[70] flex justify-end bg-lx-ink/40">
          <button
            type="button"
            className="absolute inset-0 cursor-default"
            aria-label={t('editor.close', { defaultValue: 'Close' })}
            onClick={() => {
              setHistoryKey(null);
              setHistory(null);
            }}
          />
          <div className="relative flex h-full w-full max-w-md flex-col border-l border-lx-line bg-white shadow-xl">
            <div className="border-b border-lx-line p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs uppercase tracking-wide text-slate-500">
                    {t('editor.revisions', { defaultValue: 'Revisions' })}
                  </p>
                  <h2 className="mt-1 break-all font-mono text-sm font-semibold text-lx-ink">
                    {historyKey.identifier}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">{historyKey.languageCode}</p>
                </div>
                <button
                  type="button"
                  className="rounded-lg border border-lx-line px-2 py-1 text-sm text-lx-ink-muted"
                  onClick={() => {
                    setHistoryKey(null);
                    setHistory(null);
                  }}
                >
                  {t('editor.close', { defaultValue: 'Close' })}
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              {historyLoading && (
                <p className="text-sm text-slate-500">
                  {t('editor.loadingShort', { defaultValue: 'Loading…' })}
                </p>
              )}
              {history && (
                <div className="space-y-6">
                  <div>
                    <h3 className="mb-2 text-sm font-medium text-slate-800">
                      {t('editor.tab.translations', { defaultValue: 'Translations' })} (
                      {historyKey.languageCode})
                    </h3>
                    {history.translationRevisions.filter(
                      (r) => r.languageCode === historyKey.languageCode,
                    ).length === 0 ? (
                      <p className="text-xs text-slate-500">
                        {t('editor.noHistory', { defaultValue: 'No revisions yet.' })}
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {history.translationRevisions
                          .filter((r) => r.languageCode === historyKey.languageCode)
                          .map((r, idx, arr) => {
                            const prev = arr[idx + 1];
                            return (
                              <li
                                key={r.id}
                                className="rounded-lg border border-lx-line bg-slate-50 p-3 text-xs"
                              >
                                <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
                                  <span className="font-mono text-slate-700">rev {r.revision}</span>
                                  <span className="text-slate-500">
                                    {new Date(r.createdAt).toLocaleString()}
                                  </span>
                                </div>
                                <p className="mb-1 text-slate-500">
                                  {r.origin}
                                  {r.actorEmail ? ` · ${r.actorEmail}` : ''}
                                </p>
                                {prev && prev.value !== r.value ? (
                                  <div className="mb-2 space-y-1">
                                    <p className="text-red-700/80 line-through">
                                      {prev.value || '∅'}
                                    </p>
                                    <p className="font-medium text-lx-ink">{r.value || '∅'}</p>
                                  </div>
                                ) : (
                                  <p className="mb-2 whitespace-pre-wrap text-slate-800">
                                    {r.value || '∅'}
                                  </p>
                                )}
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void restoreRevision(r.id)}
                                  className="rounded border border-sky-200 bg-sky-50 px-2 py-1 text-[11px] text-sky-800 disabled:opacity-40"
                                >
                                  {t('editor.restoreWorking', {
                                    defaultValue: 'Restore to working copy',
                                  })}
                                </button>
                              </li>
                            );
                          })}
                      </ul>
                    )}
                  </div>
                  <div>
                    <h3 className="mb-2 text-sm font-medium text-slate-800">Source revisions</h3>
                    {history.sourceRevisions.length === 0 ? (
                      <p className="text-xs text-slate-500">No source revisions recorded yet.</p>
                    ) : (
                      <ul className="space-y-2">
                        {history.sourceRevisions.map((r) => (
                          <li
                            key={r.id}
                            className="rounded-lg border border-slate-100 p-2 text-xs text-slate-700"
                          >
                            <span className="font-mono">rev {r.revision}</span>
                            <span className="text-slate-400">
                              {' '}
                              · {new Date(r.createdAt).toLocaleString()}
                            </span>
                            <p className="mt-1 whitespace-pre-wrap">{r.value}</p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
