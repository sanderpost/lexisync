'use client';

import { ProjectQualityPanel } from '@/components/project-quality-panel';
import { ProjectIntelligencePanel } from '@/components/project-intelligence-panel';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useTranslation } from 'react-i18next';
import GetToCdnBanner from '@/components/get-to-cdn-banner';
import { registerOwnedJob } from '@/components/owned-jobs-registry';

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
  const [tab, setTab] = useState<'editor' | 'stats' | 'releases' | 'quality' | 'intelligence'>(
    () => {
      if (typeof window === 'undefined') return 'editor';
      return new URLSearchParams(window.location.search).get('tab') === 'intelligence'
        ? 'intelligence'
        : 'editor';
    },
  );
  const [aiTarget, setAiTarget] = useState('');

  // Density toggle (Slice 2, UX spec): comfortable (default) vs compact.
  const [density, setDensity] = useState<'comfortable' | 'compact'>(() => {
    if (typeof window === 'undefined') return 'comfortable';
    const fromUrl = new URLSearchParams(window.location.search).get('density');
    if (fromUrl === 'compact' || fromUrl === 'comfortable') return fromUrl;
    try {
      const stored = window.localStorage.getItem('lexisync.editor.density');
      if (stored === 'compact' || stored === 'comfortable') return stored;
    } catch {
      /* ignore */
    }
    return 'comfortable';
  });
  useEffect(() => {
    try {
      window.localStorage.setItem('lexisync.editor.density', density);
    } catch {
      /* ignore */
    }
    const url = new URL(window.location.href);
    url.searchParams.set('density', density);
    window.history.replaceState(null, '', url.toString());
  }, [density]);
  const [aiStatus, setAiStatus] = useState<{
    enabled: boolean;
    dirty: number;
    cooldownMs: number;
    plan?: string;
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
        const ref = data.project.referenceLng || data.languages[0]?.code || 'en';
        const others = data.languages.map((l) => l.code).filter((c) => c !== ref);
        // Show source + first other (e.g. en + nl) so NL is obvious
        return others.length ? [ref, others[0]] : [ref];
      });
    },
    [projectId, t, catalogQuery, searchInput],
  );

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
      plan: data.plan,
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
    const codes = catalog.languages.map((l) => l.code);
    return [...visibleLangs].sort((a, b) => {
      if (a === refLang) return -1;
      if (b === refLang) return 1;
      return codes.indexOf(a) - codes.indexOf(b);
    });
  }, [visibleLangs, catalog, refLang]);

  if (error && !catalog) {
    return (
      <div className="p-4 sm:p-6 lg:p-8">
        <p className="text-red-600">{error}</p>
        <Link href="/dashboard" className="text-sky-600 text-sm">
          {t('editor.backDashboard', { defaultValue: '← Dashboard' })}
        </Link>
      </div>
    );
  }

  if (!catalog) {
    return (
      <div className="p-4 sm:p-6 lg:p-8 text-slate-500">
        {t('editor.loading', { defaultValue: 'Loading catalog…' })}
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <Link href="/dashboard" className="text-sm text-sky-600">
            {t('editor.backProjects', { defaultValue: '← Projects' })}
          </Link>
          <h1 className="text-3xl font-bold text-slate-900 mt-2">{catalog.project.name}</h1>
          <div className="flex flex-wrap items-center gap-3 mt-2">
            <p className="text-slate-500 text-sm font-mono">{projectId}</p>
            <Link
              href={`/dashboard/projects/${projectId}/settings`}
              className="text-sm text-sky-600 hover:underline"
            >
              {t('editor.openSettings', { defaultValue: 'Project settings →' })}
            </Link>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-3 bg-white border border-slate-200 rounded-xl p-4">
          <label className="text-sm">
            <span className="block text-slate-500 mb-1">
              {t('editor.publishAs', { defaultValue: 'Publish as version' })}
            </span>
            <input
              className="border border-slate-300 rounded-lg px-3 py-2 w-40 font-mono text-sm"
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              placeholder="production"
              list="version-suggestions"
            />
            <datalist id="version-suggestions">
              <option value="production" />
              <option value="staging" />
            </datalist>
          </label>
          <button
            type="button"
            disabled={busy || !version.trim()}
            onClick={() => void publish()}
            className="bg-sky-600 text-white px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50"
            title={t('editor.publishTitle', {
              defaultValue: 'Snapshots the entire working copy to CDN (all languages & namespaces)',
            })}
          >
            {busy
              ? t('editor.publishing', { defaultValue: 'Publishing…' })
              : t('editor.publish', { defaultValue: 'Publish to CDN' })}
          </button>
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
            <p>
              <span className="text-slate-500">
                {t('editor.customDomain', { defaultValue: 'Custom domain:' })}{' '}
              </span>
              https://cdn.lexisync.app/{projectId}/{lastPublish.version}/en/
              {lastPublish.namespaces?.[0] || 'common'}.json
            </p>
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

      <div className="flex gap-2 mb-6 border-b border-slate-200 overflow-x-auto">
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
                ? 'border-sky-600 text-sky-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {label}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-2 pb-2">
          <button
            type="button"
            data-testid="density-toggle"
            onClick={() => setDensity((d) => (d === 'comfortable' ? 'compact' : 'comfortable'))}
            className="rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50"
            aria-pressed={density === 'compact'}
          >
            {density === 'compact'
              ? t('editor.density.comfortable', { defaultValue: 'Comfortable' })
              : t('editor.density.compact', { defaultValue: 'Compact' })}
          </button>
        </div>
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
          <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
            <h2 className="mb-1 font-semibold text-slate-900">
              {t('editor.rollbackHowTitle', { defaultValue: 'How rollback works' })}
            </h2>
            <p className="mb-3 max-w-3xl text-sm text-slate-600">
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

          <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-semibold text-slate-900">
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
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-700"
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
                        <td className="whitespace-nowrap py-2 text-xs text-slate-600">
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
                                  : 'bg-slate-100 text-slate-600'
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
                        <td className="py-2 text-xs capitalize text-slate-600">{m.source}</td>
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
                              className="rounded border border-slate-200 px-2 py-1 text-xs text-slate-600"
                            >
                              Use as A
                            </button>
                            <button
                              type="button"
                              onClick={() => setCompareB(m.id)}
                              className="rounded border border-slate-200 px-2 py-1 text-xs text-slate-600"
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

          <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
            <h2 className="mb-1 font-semibold text-slate-900">Diff two publications</h2>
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
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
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
                  <span className="rounded-lg bg-slate-100 px-3 py-1 text-slate-600">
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
                    <ul className="max-h-40 space-y-1 overflow-y-auto text-xs text-slate-600">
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
                    <ul className="max-h-40 space-y-1 overflow-y-auto text-xs text-slate-600">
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
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="font-semibold text-slate-900 mb-1">CDN downloads (last 30 days)</h2>
            <p className="text-sm text-slate-500 mb-4">
              Successful GETs on{' '}
              <code className="text-xs bg-slate-100 px-1 rounded">/api/cdn/…</code> per version.
            </p>
            {!insights ? (
              <p className="text-slate-400 text-sm">Loading…</p>
            ) : (
              <>
                <p className="text-3xl font-bold text-slate-900 mb-4">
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

          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="font-semibold text-slate-900 mb-1">Publish audit log</h2>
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
                        <td className="py-2 text-xs text-slate-600 whitespace-nowrap">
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
                        <td className="py-2 text-xs text-slate-600">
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
          <div className="mb-4">
            <GetToCdnBanner projectId={projectId} />
          </div>
          <div className="mb-6 grid lg:grid-cols-3 gap-4">
            <div className="p-4 bg-white border border-slate-200 rounded-xl">
              <p className="text-sm font-medium text-slate-800 mb-2">
                {t('editor.columnsTitle', { defaultValue: 'Columns to show' })}
              </p>
              <p className="text-xs text-slate-500 mb-3">
                {t('editor.columnsTip', {
                  defaultValue:
                    'Tip: enable a target language next to {{ref}} to edit side-by-side. Blur a cell to save.',
                  ref: refLang,
                })}
              </p>
              <div className="flex flex-wrap gap-2">
                {catalog.languages.map((l) => {
                  const on = visibleLangs.includes(l.code);
                  return (
                    <button
                      key={l.code}
                      type="button"
                      onClick={() => toggleLangColumn(l.code)}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium border ${
                        on
                          ? 'bg-sky-600 text-white border-sky-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      {l.code}
                      {l.isSource || l.code === refLang
                        ? ` · ${t('editor.source', { defaultValue: 'source' })}`
                        : ''}
                      {l.name && l.name !== l.code ? ` (${l.name})` : ''}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="p-4 bg-white border border-slate-200 rounded-xl">
              <p className="text-sm font-medium text-slate-800 mb-2">
                {t('editor.addLanguage', { defaultValue: 'Add language' })}
              </p>
              <div className="flex flex-wrap gap-2 items-end">
                <label className="text-xs text-slate-500">
                  {t('editor.langCode', { defaultValue: 'Code' })}
                  <input
                    className="mt-1 block border border-slate-300 rounded-lg px-3 py-2 w-24 text-sm"
                    placeholder="de"
                    value={newLangCode}
                    onChange={(e) => setNewLangCode(e.target.value)}
                  />
                </label>
                <label className="text-xs text-slate-500">
                  {t('editor.langName', { defaultValue: 'Name (optional)' })}
                  <input
                    className="mt-1 block border border-slate-300 rounded-lg px-3 py-2 w-40 text-sm"
                    placeholder="Deutsch"
                    value={newLangName}
                    onChange={(e) => setNewLangName(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  disabled={busy || !newLangCode.trim()}
                  onClick={() => void addLanguage()}
                  className="bg-slate-900 text-white px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50"
                >
                  {t('editor.add', { defaultValue: 'Add' })}
                </button>
              </div>
            </div>

            <div className="p-4 bg-white border border-slate-200 rounded-xl">
              <p className="text-sm font-medium text-slate-800 mb-1">
                {t('editor.aiTitle', { defaultValue: 'AI translate' })}
              </p>
              <p className="text-xs text-slate-500 mb-3">
                {t('editor.aiHint', {
                  defaultValue:
                    'Via Vercel AI Gateway. Only missing/empty targets, or keys whose source changed after a previous AI run. Manual translations are left alone.',
                })}
              </p>
              <div className="flex flex-wrap gap-2 items-end mb-3">
                <label className="text-xs text-slate-500">
                  {t('editor.aiTarget', { defaultValue: 'Target language' })}
                  <select
                    className="mt-1 block border border-slate-300 rounded-lg px-3 py-2 text-sm min-w-[8rem]"
                    value={aiTarget}
                    onChange={(e) => setAiTarget(e.target.value)}
                  >
                    {catalog.languages.filter((l) => isRealLangCode(l.code) && l.code !== refLang)
                      .length > 0 ? (
                      <>
                        <option value="" disabled>
                          {t('editor.aiPickLanguage', { defaultValue: 'Select a language…' })}
                        </option>
                        {catalog.languages
                          .filter((l) => isRealLangCode(l.code) && l.code !== refLang)
                          .map((l) => (
                            <option key={l.code} value={l.code}>
                              {l.code}
                              {l.name && l.name !== l.code ? ` (${l.name})` : ''}
                            </option>
                          ))}
                      </>
                    ) : (
                      <option value="" disabled>
                        {t('editor.aiNoLanguages', { defaultValue: 'Add a target language first' })}
                      </option>
                    )}
                  </select>
                </label>
                <button
                  type="button"
                  disabled={!aiCanRun}
                  onClick={() => void runAiTranslate()}
                  className="bg-violet-600 text-white px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50"
                >
                  {aiBusy
                    ? t('editor.aiBusy', { defaultValue: 'Translating…' })
                    : cooldownLeft > 0
                      ? t('editor.aiCooldown', {
                          defaultValue: 'Regenerating… {{s}}s',
                          s: Math.ceil(cooldownLeft / 1000),
                        })
                      : catalog.languages.filter(
                            (l) => isRealLangCode(l.code) && l.code !== refLang,
                          ).length === 0
                        ? t('editor.aiPickTarget', { defaultValue: 'Add a target language' })
                        : !aiTarget
                          ? t('editor.aiPickLanguageShort', { defaultValue: 'Pick a language' })
                          : t('editor.aiRun', {
                              defaultValue: 'Translate all missing → {{lng}}',
                              lng: aiTarget,
                            })}
                </button>
                <button
                  type="button"
                  disabled={
                    aiAllBusy ||
                    aiBusy ||
                    !aiStatus?.enabled ||
                    catalog.languages.filter((l) => isRealLangCode(l.code) && l.code !== refLang)
                      .length === 0
                  }
                  onClick={() => void runAiTranslateAll()}
                  className="bg-violet-100 text-violet-800 px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50 hover:bg-violet-200"
                  title={t('editor.aiAllTitle', {
                    defaultValue:
                      'Translate all dirty keys for every enabled target language (sequential, respects per-language cooldown).',
                  })}
                >
                  {aiAllBusy
                    ? t('editor.aiAllBusy', {
                        defaultValue: 'Translating all… {{done}}/{{total}} ({{cur}})',
                        done: aiAllProgress?.done ?? 0,
                        total: aiAllProgress?.total ?? 0,
                        cur: aiAllProgress?.current ?? '—',
                      })
                    : t('editor.aiAllRun', { defaultValue: 'Translate all languages' })}
                </button>
              </div>
              {cooldownLeft > 0 && (
                <div className="mb-2">
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full bg-violet-500 transition-[width] duration-200"
                      style={{ width: `${cooldownPct}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {t('editor.aiCooldownHint', {
                      defaultValue:
                        'Regeneration cooldown — button re-enables when the bar empties and source still has dirty keys.',
                    })}
                  </p>
                </div>
              )}
              <p className="text-xs text-slate-600">
                {aiStatus == null
                  ? t('editor.aiLoading', { defaultValue: 'Loading…' })
                  : !aiStatus.enabled
                    ? t('editor.aiPro', {
                        defaultValue: 'Pro feature — upgrade in Billing to unlock AI translate.',
                      })
                    : t('editor.aiDirty', {
                        defaultValue: '{{n}} missing/stale key(s) for {{lng}} (full catalog)',
                        n: aiStatus.dirty,
                        lng: aiTarget,
                      })}
              </p>
              {aiAllProgress && aiAllBusy && (
                <div className="mt-3">
                  <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full bg-violet-400 transition-[width] duration-200"
                      style={{
                        width: `${Math.round(
                          (aiAllProgress.done / Math.max(aiAllProgress.total, 1)) * 100,
                        )}%`,
                      }}
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {t('editor.aiAllProgress', {
                      defaultValue:
                        'All-languages progress: {{done}}/{{total}} — current {{cur}}, translated {{n}} so far',
                      done: aiAllProgress.done,
                      total: aiAllProgress.total,
                      cur: aiAllProgress.current ?? '—',
                      n: aiAllProgress.translated,
                    })}
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="mb-6 p-4 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-600">
            <p className="font-medium text-slate-800 mb-1">CDN (after publish)</p>
            <code className="break-all text-xs">
              {cdnBase}/api/cdn/{projectId}/{version || 'production'}/{sortedVisible[0] || refLang}/
              {catalog.namespaces[0]?.name || 'common'}
            </code>
          </div>

          {/* Catalog filter / pagination toolbar (Slice D). */}
          <div className="mb-4 flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-3 text-sm">
            <label className="flex flex-col text-xs text-slate-500">
              {t('editor.searchKey', { defaultValue: 'Search keys' })}
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    setCatalogQuery((q) => ({ ...q, q: searchInput.trim(), cursor: null }));
                    setCursorStack([]);
                    void load({ resetStack: true });
                  }
                }}
                placeholder={t('editor.searchPh', {
                  defaultValue: 'e.g. checkout.button',
                })}
                className="mt-1 w-48 rounded-lg border border-slate-300 px-3 py-1.5"
              />
            </label>
            <div className="flex flex-wrap items-center gap-1">
              <span className="mr-1 text-xs text-slate-500">
                {t('editor.filterStatus', { defaultValue: 'Status' })}
              </span>
              {(['all', 'empty', 'stale', 'unapproved'] as const).map((s) => {
                const active = catalogQuery.status === s;
                const requiresLang = s !== 'all';
                const disabled = requiresLang && !catalogQuery.language;
                return (
                  <button
                    key={s}
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      setCatalogQuery((q) => ({ ...q, status: s, cursor: null }));
                      setCursorStack([]);
                      void load({ resetStack: true });
                    }}
                    className={`rounded-full border px-3 py-1 text-xs ${
                      active
                        ? 'border-sky-600 bg-sky-600 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
                    } disabled:cursor-not-allowed disabled:opacity-40`}
                    title={
                      disabled
                        ? t('editor.filterNeedsLang', {
                            defaultValue: 'Pick a language first',
                          })
                        : undefined
                    }
                  >
                    {s === 'all'
                      ? t('editor.chipAll', { defaultValue: 'All' })
                      : s === 'empty'
                        ? t('editor.chipEmpty', { defaultValue: 'Empty' })
                        : s === 'stale'
                          ? t('editor.chipStale', { defaultValue: 'Stale' })
                          : t('editor.chipUnapproved', { defaultValue: 'Unapproved' })}
                  </button>
                );
              })}
            </div>
            <label className="flex flex-col text-xs text-slate-500">
              {t('editor.filterLang', { defaultValue: 'Language' })}
              <select
                value={catalogQuery.language}
                onChange={(e) => {
                  setCatalogQuery((q) => ({ ...q, language: e.target.value, cursor: null }));
                  setCursorStack([]);
                  void load({ resetStack: true });
                }}
                className="mt-1 rounded-lg border border-slate-300 px-2 py-1.5"
              >
                <option value="">{t('editor.filterLangAll', { defaultValue: '— any —' })}</option>
                {catalog.languages.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.code}
                  </option>
                ))}
              </select>
            </label>
            <div className="ml-auto flex items-center gap-2">
              {catalogPage ? (
                <span className="text-xs text-slate-500">
                  {t('editor.showing', {
                    defaultValue: 'Showing up to {{limit}} · total {{total}}',
                    limit: catalogPage.limit,
                    total: catalogPage.total,
                  })}
                </span>
              ) : null}
              <button
                type="button"
                disabled={cursorStack.length === 0}
                onClick={() => {
                  setCursorStack((s) => {
                    const next = s.slice(0, -1);
                    setCatalogQuery((q) => ({
                      ...q,
                      cursor: next.length ? next[next.length - 1] : null,
                    }));
                    void load();
                    return next;
                  });
                }}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-700 disabled:opacity-40"
              >
                ← {t('editor.prev', { defaultValue: 'Prev' })}
              </button>
              <button
                type="button"
                disabled={!catalogPage?.nextCursor}
                onClick={() => {
                  const nc = catalogPage?.nextCursor;
                  if (!nc) return;
                  setCursorStack((s) => (catalogQuery.cursor ? [...s, catalogQuery.cursor] : s));
                  setCatalogQuery((q) => ({ ...q, cursor: nc }));
                  void load();
                }}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-700 disabled:opacity-40"
              >
                {t('editor.next', { defaultValue: 'Next' })} →
              </button>
            </div>
          </div>

          {catalog.namespaces.length === 0 && (
            <p className="text-slate-500">
              No keys yet. Sync via CLI or enable saveMissing in your app.
            </p>
          )}

          {catalog.namespaces.map((ns) => (
            <section key={ns.name} className="mb-10">
              <h2 className="text-lg font-semibold text-slate-800 mb-3">
                Namespace <code className="text-sky-700">{ns.name}</code>
                <span className="text-slate-400 font-normal text-sm ml-2">
                  {ns.keys.length} keys
                </span>
              </h2>
              <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
                <table className="w-full text-sm min-w-[640px]">
                  <thead className="bg-slate-50 text-left text-slate-600">
                    <tr>
                      <th className="px-4 py-3 font-medium sticky left-0 bg-slate-50 z-10">Key</th>
                      {sortedVisible.map((code) => (
                        <th key={code} className="px-4 py-3 font-medium">
                          <span className="font-mono">{code}</span>
                          {code === refLang ? (
                            <span className="ml-1 text-[10px] uppercase tracking-wide text-slate-400">
                              source
                            </span>
                          ) : null}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {ns.keys.map((k) => (
                      <tr key={k.id} className="border-t border-slate-100">
                        <td className="sticky left-0 z-10 w-48 max-w-[12rem] break-all bg-white px-4 py-2 align-top font-mono text-xs text-slate-600">
                          <button
                            type="button"
                            className="text-left hover:text-sky-700 hover:underline"
                            onClick={() =>
                              void openHistory(
                                k.id,
                                k.identifier,
                                sortedVisible.find((c) => c !== refLang) || refLang,
                              )
                            }
                            title="Open revision history"
                          >
                            {k.identifier}
                          </button>
                        </td>
                        {sortedVisible.map((code) => {
                          const meta = k.meta?.[code];
                          return (
                            <td key={code} className="min-w-[14rem] px-4 py-2">
                              <div className="mb-1 flex flex-wrap items-center gap-1">
                                {meta?.stale ? (
                                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-900">
                                    stale
                                  </span>
                                ) : null}
                                {meta?.reviewStatus && meta.reviewStatus !== 'unreviewed' ? (
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                      meta.reviewStatus === 'approved'
                                        ? 'bg-emerald-100 text-emerald-900'
                                        : meta.reviewStatus === 'rejected'
                                          ? 'bg-red-100 text-red-800'
                                          : 'bg-slate-100 text-slate-600'
                                    }`}
                                  >
                                    {meta.reviewStatus}
                                  </span>
                                ) : null}
                                {meta?.origin && meta.origin !== 'human' ? (
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                                    {meta.origin}
                                  </span>
                                ) : null}
                                <button
                                  type="button"
                                  className="text-[10px] text-sky-600 hover:underline"
                                  onClick={() => void openHistory(k.id, k.identifier, code)}
                                >
                                  history
                                </button>
                              </div>
                              <textarea
                                className={`w-full resize-y rounded-lg border px-3 py-2 text-sm min-h-[2.5rem] ${
                                  meta?.stale
                                    ? 'border-amber-300 bg-amber-50/40'
                                    : 'border-slate-200'
                                }`}
                                defaultValue={k.translations[code] || ''}
                                key={`${k.id}-${code}-${k.translations[code] || ''}-${meta?.currentRevisionId || ''}`}
                                disabled={busy}
                                rows={2}
                                placeholder={code === refLang ? '' : k.translations[refLang] || ''}
                                onBlur={(e) => {
                                  const v = e.target.value;
                                  if (v !== (k.translations[code] || '')) {
                                    void saveCell(ns.name, k.identifier, code, v);
                                  }
                                }}
                              />
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </>
      )}

      {/* Key revision history drawer */}
      {historyKey && (
        <div className="fixed inset-0 z-[70] flex justify-end bg-slate-900/40">
          <button
            type="button"
            className="absolute inset-0 cursor-default"
            aria-label={t('editor.close', { defaultValue: 'Close' })}
            onClick={() => {
              setHistoryKey(null);
              setHistory(null);
            }}
          />
          <div className="relative flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-xl">
            <div className="border-b border-slate-200 p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs uppercase tracking-wide text-slate-500">
                    {t('editor.revisions', { defaultValue: 'Revisions' })}
                  </p>
                  <h2 className="mt-1 break-all font-mono text-sm font-semibold text-slate-900">
                    {historyKey.identifier}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">{historyKey.languageCode}</p>
                </div>
                <button
                  type="button"
                  className="rounded-lg border border-slate-200 px-2 py-1 text-sm text-slate-600"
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
                                className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"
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
                                    <p className="font-medium text-slate-900">{r.value || '∅'}</p>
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
