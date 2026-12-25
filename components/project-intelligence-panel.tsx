'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { registerOwnedJob, clearOwnedJob } from '@/components/owned-jobs-registry';
import {
  DEFAULT_MT_PROVIDER,
  KNOWN_MT_PROVIDERS,
  addProvider,
  moveProvider,
  removeProvider,
  resolveProviderOrder,
  type KnownMtProvider,
} from '@/lib/i18n-intelligence/policy';
import type { AutoTranslateConfig } from '@/lib/i18n-intelligence/types';

// ─── Local types (mirror server shapes; we trust the API contract) ─────────

type AutoTranslatePolicy = {
  enabled: boolean;
  onSourceWrite: 'off' | 'enqueue' | 'enqueue_if_pro';
  modes: { fillMissing: boolean; refreshStale: boolean; suggestOnly: boolean };
  targetLanguages: 'all' | string[];
  provider: string;
  fallbackProviders: string[];
  providerOrder?: string[];
  preferTranslationMemory: boolean;
  tm: { exact: boolean; normalized: boolean };
  writeMode: 'fill' | 'refresh_stale' | 'suggest';
  review: 'follow_project' | 'required' | 'optional';
  maxKeysPerJob: number;
  maxProviderCallsPerJob: number;
};

type StyleGuide = {
  tone: string;
  formality: string;
  capitalization: string;
  uiRules: string[];
  customNotes: string;
};

type GlossaryTerm = {
  id: string;
  sourceTerm: string;
  languageCode: string | null;
  targetTerm: string | null;
  kind: 'required' | 'preferred' | 'forbidden';
  caseSensitive: boolean;
  notes: string | null;
  enabled: boolean;
};

type Job = {
  id: string;
  type: string;
  status: string;
  trigger: string;
  targetLanguages: string[];
  itemCount: number;
  doneCount: number;
  tmHitCount: number;
  providerCallCount: number;
  failedCount: number;
  quarantinedCount: number;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  error: string | null;
};

type JobItem = {
  id: string;
  keyId: string;
  languageCode: string;
  status: string;
  sourceText: string;
  resultText: string | null;
  confidence: string | null;
  attempts: number;
  lastError: string | null;
  quarantineReason: string | null;
};

const KINDS = ['required', 'preferred', 'forbidden'] as const;
const ON_SOURCE_WRITE = ['off', 'enqueue', 'enqueue_if_pro'] as const;
const JOB_TYPES = [
  ['fill_missing', 'Fill missing'],
  ['refresh_stale', 'Refresh stale'],
  ['bulk', 'Bulk translate all'],
] as const;
const STATUS_COLOR: Record<string, string> = {
  queued: 'bg-slate-100 dark:bg-lx-surface-subtle text-slate-700 dark:text-slate-200',
  running: 'bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-300',
  completed: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300',
  partial: 'bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200',
  failed: 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300',
  cancelled: 'bg-slate-100 dark:bg-lx-surface-subtle text-slate-600 dark:text-slate-300',
};

type SubTab = 'policy' | 'style' | 'glossary' | 'jobs';

export function ProjectIntelligencePanel({
  projectId,
  languages = [],
}: {
  projectId: string;
  languages?: string[];
}) {
  const { t } = useTranslation();
  const { t: ta } = useTranslation('auth');
  const [sub, setSub] = useState<SubTab>('policy');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [policy, setPolicy] = useState<AutoTranslatePolicy | null>(null);
  const [policyDirty, setPolicyDirty] = useState(false);

  const [styleGuide, setStyleGuide] = useState<StyleGuide | null>(null);
  const [styleDirty, setStyleDirty] = useState(false);
  const [uiRuleInput, setUiRuleInput] = useState('');

  const [terms, setTerms] = useState<GlossaryTerm[]>([]);
  const [termDraft, setTermDraft] = useState({
    sourceTerm: '',
    targetTerm: '',
    kind: 'preferred' as 'required' | 'preferred' | 'forbidden',
    languageCode: '',
    caseSensitive: false,
    notes: '',
  });

  const [jobs, setJobs] = useState<Job[]>([]);
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});
  const [jobsCursor, setJobsCursor] = useState<string | null>(null);
  const [jobsLoadingMore, setJobsLoadingMore] = useState(false);
  const [expandedJob, setExpandedJob] = useState<string | null>(null);
  const [jobDetail, setJobDetail] = useState<{
    items: JobItem[];
    statusCounts: Record<string, number>;
  } | null>(null);
  const [itemsCursor, setItemsCursor] = useState<string | null>(null);
  const [itemsLoadingMore, setItemsLoadingMore] = useState(false);
  const [jobDetailLoading, setJobDetailLoading] = useState(false);

  const flash = (ok: string | null, err: string | null = null) => {
    setMsg(ok);
    setError(err);
  };

  const langOptions = useMemo(() => [...new Set(languages)].sort(), [languages]);

  // ─── Loaders ────────────────────────────────────────────────────────────

  const loadPolicy = useCallback(async () => {
    const res = await fetch(
      `/api/intelligence?projectId=${encodeURIComponent(projectId)}&action=get_policy`,
    );
    if (!res.ok)
      throw new Error((await res.json().catch(() => ({}))).error || 'Policy load failed');
    const data = await res.json();
    setPolicy(data.policy);
    setPolicyDirty(false);
  }, [projectId]);

  const loadStyle = useCallback(async () => {
    const res = await fetch(
      `/api/intelligence?projectId=${encodeURIComponent(projectId)}&action=get_style`,
    );
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Style load failed');
    const data = await res.json();
    setStyleGuide(data.styleGuide);
    setStyleDirty(false);
  }, [projectId]);

  const loadGlossary = useCallback(async () => {
    const res = await fetch(
      `/api/intelligence?projectId=${encodeURIComponent(projectId)}&action=list_glossary`,
    );
    if (!res.ok)
      throw new Error((await res.json().catch(() => ({}))).error || 'Glossary load failed');
    const data = await res.json();
    setTerms(data.terms || []);
  }, [projectId]);

  const loadJobs = useCallback(
    async (opts?: { append?: boolean; cursor?: string | null }) => {
      const params = new URLSearchParams({
        projectId,
        action: 'list_jobs',
        limit: '30',
      });
      const cursor = opts?.cursor ?? (opts?.append ? jobsCursor : null);
      if (cursor) params.set('cursor', cursor);
      const res = await fetch(`/api/intelligence?${params.toString()}`);
      if (!res.ok)
        throw new Error((await res.json().catch(() => ({}))).error || 'Jobs load failed');
      const data = await res.json();
      const page = data.jobs || [];
      if (opts?.append) {
        setJobs((prev) => [...prev, ...page]);
      } else {
        setJobs(page);
      }
      setStatusCounts(data.statusCounts || {});
      setJobsCursor(data.nextCursor ?? null);
    },
    [projectId, jobsCursor],
  );

  const loadMoreJobs = useCallback(async () => {
    if (!jobsCursor || jobsLoadingMore) return;
    setJobsLoadingMore(true);
    try {
      await loadJobs({ append: true });
    } catch (e) {
      flash(null, e instanceof Error ? e.message : 'Load more failed');
    } finally {
      setJobsLoadingMore(false);
    }
  }, [loadJobs, jobsCursor, jobsLoadingMore, flash]);

  const loadJobDetail = useCallback(
    async (id: string, opts?: { append?: boolean; cursor?: string | null }) => {
      if (!opts?.append) setJobDetailLoading(true);
      try {
        const params = new URLSearchParams({
          projectId,
          action: 'get_job',
          id,
          itemLimit: '100',
        });
        const cursor = opts?.cursor ?? (opts?.append ? itemsCursor : null);
        if (cursor) params.set('itemCursor', cursor);
        const res = await fetch(`/api/intelligence?${params.toString()}`);
        if (!res.ok)
          throw new Error((await res.json().catch(() => ({}))).error || 'Job load failed');
        const data = await res.json();
        const page = data.items || [];
        setJobDetail((prev) => {
          if (!opts?.append) {
            return { items: page, statusCounts: data.statusCounts || {} };
          }
          const merged = [...(prev?.items ?? []), ...page];
          // statusCounts is page-scoped; keep prior + new for a useful total.
          const mergedCounts: Record<string, number> = { ...(prev?.statusCounts ?? {}) };
          for (const [k, v] of Object.entries(data.statusCounts || {})) {
            mergedCounts[k] = (mergedCounts[k] || 0) + (typeof v === 'number' ? v : 0);
          }
          return { items: merged, statusCounts: mergedCounts };
        });
        setItemsCursor(data.nextItemCursor ?? null);
      } catch (e) {
        flash(null, e instanceof Error ? e.message : 'Job load failed');
      } finally {
        if (!opts?.append) setJobDetailLoading(false);
      }
    },
    [projectId, itemsCursor, flash],
  );

  const loadMoreItems = useCallback(async () => {
    if (!expandedJob || !itemsCursor || itemsLoadingMore) return;
    setItemsLoadingMore(true);
    try {
      await loadJobDetail(expandedJob, { append: true });
    } finally {
      setItemsLoadingMore(false);
    }
  }, [expandedJob, itemsCursor, itemsLoadingMore, loadJobDetail]);

  const refresh = useCallback(async () => {
    setBusy(true);
    flash(null);
    try {
      if (sub === 'policy') await loadPolicy();
      else if (sub === 'style') await loadStyle();
      else if (sub === 'glossary') await loadGlossary();
      else if (sub === 'jobs') await loadJobs();
    } catch (e) {
      flash(null, e instanceof Error ? e.message : 'Load failed');
    } finally {
      setBusy(false);
    }
  }, [sub, loadPolicy, loadStyle, loadGlossary, loadJobs]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // ─── Actions: policy ────────────────────────────────────────────────────

  async function savePolicy() {
    if (!policy) return;
    setBusy(true);
    flash(null);
    try {
      const res = await fetch('/api/intelligence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, action: 'set_policy', policy }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Save failed');
      setPolicy(data.policy);
      setPolicyDirty(false);
      flash(t('intel.policySaved', { defaultValue: 'Auto-translate policy saved' }));
    } catch (e) {
      flash(null, e instanceof Error ? e.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  }

  function providerName(id: string): string {
    if (id === 'deepl') return ta('mt.provider.deepl');
    if (id === 'google') return ta('mt.provider.google');
    return ta('mt.provider.openai');
  }

  function applyOrder(next: KnownMtProvider[]) {
    setPolicyDirty(true);
    setPolicy((p) =>
      p
        ? {
            ...p,
            providerOrder: next,
            provider: next[0] ?? DEFAULT_MT_PROVIDER,
            fallbackProviders: next.slice(1),
          }
        : p,
    );
  }

  function patchPolicy<K extends keyof AutoTranslatePolicy>(key: K, value: AutoTranslatePolicy[K]) {
    setPolicyDirty(true);
    setPolicy((p) => (p ? { ...p, [key]: value } : p));
  }

  function patchModes<K extends keyof AutoTranslatePolicy['modes']>(
    key: K,
    value: AutoTranslatePolicy['modes'][K],
  ) {
    setPolicyDirty(true);
    setPolicy((p) => (p ? { ...p, modes: { ...p.modes, [key]: value } } : p));
  }

  function patchTm<K extends keyof AutoTranslatePolicy['tm']>(
    key: K,
    value: AutoTranslatePolicy['tm'][K],
  ) {
    setPolicyDirty(true);
    setPolicy((p) => (p ? { ...p, tm: { ...p.tm, [key]: value } } : p));
  }

  // ─── Actions: style guide ───────────────────────────────────────────────

  async function saveStyle() {
    if (!styleGuide) return;
    setBusy(true);
    flash(null);
    try {
      const res = await fetch('/api/intelligence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, action: 'set_style', styleGuide }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Save failed');
      setStyleGuide(data.styleGuide);
      setStyleDirty(false);
      flash(t('intel.styleSaved', { defaultValue: 'Style guide saved' }));
    } catch (e) {
      flash(null, e instanceof Error ? e.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  }

  function patchStyle<K extends keyof StyleGuide>(key: K, value: StyleGuide[K]) {
    setStyleDirty(true);
    setStyleGuide((s) => (s ? { ...s, [key]: value } : s));
  }

  function addUiRule() {
    const r = uiRuleInput.trim();
    if (!r || !styleGuide) return;
    patchStyle('uiRules', [...styleGuide.uiRules, r]);
    setUiRuleInput('');
  }
  function removeUiRule(idx: number) {
    if (!styleGuide) return;
    patchStyle(
      'uiRules',
      styleGuide.uiRules.filter((_, i) => i !== idx),
    );
  }

  // ─── Actions: glossary ──────────────────────────────────────────────────

  async function upsertTerm() {
    const sourceTerm = termDraft.sourceTerm.trim();
    if (!sourceTerm) {
      flash(null, 'Source term required');
      return;
    }
    setBusy(true);
    flash(null);
    try {
      const res = await fetch('/api/intelligence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          action: 'upsert_glossary_term',
          sourceTerm,
          targetTerm: termDraft.targetTerm.trim() || null,
          kind: termDraft.kind,
          languageCode: termDraft.languageCode.trim() || null,
          caseSensitive: termDraft.caseSensitive,
          notes: termDraft.notes.trim() || null,
          enabled: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Save failed');
      flash(t('intel.glossarySaved', { defaultValue: 'Glossary term saved' }));
      setTermDraft({
        sourceTerm: '',
        targetTerm: '',
        kind: 'preferred',
        languageCode: '',
        caseSensitive: false,
        notes: '',
      });
      await loadGlossary();
    } catch (e) {
      flash(null, e instanceof Error ? e.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  }

  async function deleteTerm(id: string) {
    if (
      !window.confirm(t('intel.deleteTermConfirm', { defaultValue: 'Delete this glossary term?' }))
    )
      return;
    setBusy(true);
    try {
      const res = await fetch('/api/intelligence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, action: 'delete_glossary_term', termId: id }),
      });
      if (!res.ok) throw new Error((await res.json()).error || 'Delete failed');
      await loadGlossary();
    } catch (e) {
      flash(null, e instanceof Error ? e.message : 'Delete failed');
    } finally {
      setBusy(false);
    }
  }

  // ─── Actions: jobs ─────────────────────────────────────────────────────

  async function startJob(jobType: 'fill_missing' | 'refresh_stale' | 'bulk') {
    if (
      !window.confirm(
        t('intel.startJobConfirm', {
          defaultValue: 'Start a {{type}} job now?',
          type: jobType,
        }),
      )
    )
      return;
    setBusy(true);
    flash(null);
    try {
      const res = await fetch('/api/intelligence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, action: 'start_job', jobType }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Start failed');
      // Surface in the global Operations Center so the user can cancel
      // from anywhere in the dashboard, not just the Intelligence tab.
      if (data.jobId) registerOwnedJob(data.jobId);
      flash(
        t('intel.jobStarted', {
          defaultValue: data.reused
            ? 'Reusing existing job ({{count}} items)'
            : 'Job created ({{count}} items)',
          count: data.itemCount,
        }),
      );
      await loadJobs();
    } catch (e) {
      flash(null, e instanceof Error ? e.message : 'Start failed');
    } finally {
      setBusy(false);
    }
  }

  async function cancelJob(jobId: string) {
    if (!window.confirm(t('intel.cancelJobConfirm', { defaultValue: 'Cancel this job?' }))) return;
    setBusy(true);
    try {
      const res = await fetch('/api/intelligence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, action: 'cancel_job', jobId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Cancel failed');
      // Drop from the operations-center registry so the FAB collapses
      // back to read-only state across all dashboard pages.
      clearOwnedJob(jobId);
      flash(t('intel.jobCancelled', { defaultValue: 'Job cancelled' }));
      await loadJobs();
      if (expandedJob === jobId) await loadJobDetail(jobId);
    } catch (e) {
      flash(null, e instanceof Error ? e.message : 'Cancel failed');
    } finally {
      setBusy(false);
    }
  }

  async function retryQuarantined(jobId: string) {
    setBusy(true);
    flash(null);
    try {
      const res = await fetch('/api/intelligence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, action: 'retry_quarantined', jobId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Retry failed');
      flash(
        t('intel.retryOk', {
          defaultValue: 'Re-queued {{count}} quarantined item(s)',
          count: data.retried,
        }),
      );
      await loadJobs();
      if (expandedJob === jobId) await loadJobDetail(jobId);
    } catch (e) {
      flash(null, e instanceof Error ? e.message : 'Retry failed');
    } finally {
      setBusy(false);
    }
  }

  async function drainOutbox() {
    setBusy(true);
    flash(null);
    try {
      const res = await fetch('/api/intelligence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, action: 'drain', drainLimit: 10 }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Drain failed');
      const s = data.summary || {};
      flash(
        t('intel.drainOk', {
          defaultValue: 'Drained {{processed}}/{{attempted}} outbox events',
          processed: s.processed || 0,
          attempted: s.attempted || 0,
        }),
      );
      await loadJobs();
    } catch (e) {
      flash(null, e instanceof Error ? e.message : 'Drain failed');
    } finally {
      setBusy(false);
    }
  }

  // ─── Render ─────────────────────────────────────────────────────────────

  const tabs: Array<[SubTab, string]> = [
    ['policy', t('intel.tab.policy', { defaultValue: 'Auto-translate policy' })],
    ['style', t('intel.tab.style', { defaultValue: 'Style guide' })],
    ['glossary', t('intel.tab.glossary', { defaultValue: 'Glossary' })],
    ['jobs', t('intel.tab.jobs', { defaultValue: 'Jobs' })],
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-lx-ink">
            {t('intel.title', { defaultValue: 'AI translate intelligence' })}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {t('intel.subtitle', {
              defaultValue:
                'Auto-translate policy, style guide, glossary, and job visibility. All AI writes still flow through the translate job engine.',
            })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void drainOutbox()}
            className="rounded-lg border border-slate-200 dark:border-lx-line px-3 py-2 text-sm text-slate-700 dark:text-slate-200 disabled:opacity-40"
            title={t('intel.drainHelp', {
              defaultValue: 'Advance queued translate.segment events without waiting for cron',
            })}
          >
            {t('intel.drain', { defaultValue: 'Drain outbox' })}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void refresh()}
            className="rounded-lg border border-slate-200 dark:border-lx-line px-3 py-2 text-sm text-slate-700 dark:text-slate-200 disabled:opacity-40"
          >
            {t('intel.refresh', { defaultValue: 'Refresh' })}
          </button>
        </div>
      </div>

      {(msg || error) && (
        <p
          className={`text-sm ${error ? 'text-red-600 dark:text-red-300' : 'text-emerald-700 dark:text-emerald-300'}`}
        >
          {error || msg}
        </p>
      )}

      <div className="flex gap-2 border-b border-slate-200 dark:border-lx-line overflow-x-auto">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSub(id)}
            className={`shrink-0 border-b-2 px-3 py-2 text-sm font-medium -mb-px ${
              sub === id
                ? 'border-sky-600 text-sky-700 dark:text-sky-300'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-lx-ink'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* ── Policy ─────────────────────────────────────────────────────── */}
      {sub === 'policy' && policy && (
        <section className="rounded-xl border border-slate-200 dark:border-lx-line bg-white dark:bg-lx-surface p-4 sm:p-6 space-y-6">
          <div>
            <h3 className="font-semibold text-slate-900 dark:text-lx-ink">
              {t('intel.policyTitle', { defaultValue: 'Auto-translate policy' })}
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {t('intel.policySub', {
                defaultValue:
                  'Default is OFF — existing projects are unaffected. Enabling this drives the translate job engine for missing / stale targets.',
              })}
            </p>
          </div>

          <label className="flex items-center gap-3 text-sm text-slate-800 dark:text-lx-ink">
            <input
              type="checkbox"
              checked={policy.enabled}
              onChange={(e) => patchPolicy('enabled', e.target.checked)}
            />
            <span className="font-medium">
              {t('intel.policyEnabled', { defaultValue: 'Enable auto-translate' })}
            </span>
            <span
              className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                policy.enabled
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                  : 'bg-slate-100 dark:bg-lx-surface-subtle text-slate-600 dark:text-slate-300'
              }`}
            >
              {policy.enabled
                ? t('intel.on', { defaultValue: 'on' })
                : t('intel.off', { defaultValue: 'off' })}
            </span>
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm text-slate-700 dark:text-slate-200">
              {t('intel.onSourceWrite', { defaultValue: 'On source write' })}
              <select
                className="mt-1 block w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
                value={policy.onSourceWrite}
                onChange={(e) =>
                  patchPolicy(
                    'onSourceWrite',
                    e.target.value as AutoTranslatePolicy['onSourceWrite'],
                  )
                }
              >
                {ON_SOURCE_WRITE.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm text-slate-700 dark:text-slate-200">
              {t('intel.writeMode', { defaultValue: 'Write mode' })}
              <select
                className="mt-1 block w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
                value={policy.writeMode}
                onChange={(e) =>
                  patchPolicy('writeMode', e.target.value as AutoTranslatePolicy['writeMode'])
                }
              >
                <option value="fill">fill</option>
                <option value="refresh_stale">refresh_stale</option>
                <option value="suggest">suggest</option>
              </select>
            </label>
          </div>

          <div>
            <div className="mb-2 text-sm font-medium text-slate-800 dark:text-lx-ink">
              {t('intel.modes', { defaultValue: 'Job modes' })}
            </div>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['fillMissing', t('intel.mode.fillMissing', { defaultValue: 'Fill missing' })],
                  ['refreshStale', t('intel.mode.refreshStale', { defaultValue: 'Refresh stale' })],
                  ['suggestOnly', t('intel.mode.suggestOnly', { defaultValue: 'Suggest only' })],
                ] as const
              ).map(([key, label]) => {
                const on = policy.modes[key];
                return (
                  <label
                    key={key}
                    className={`cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-medium ${
                      on
                        ? 'border-sky-300 dark:border-sky-800/60 bg-sky-50 dark:bg-sky-950/40 text-sky-900 dark:text-sky-200'
                        : 'border-slate-200 dark:border-lx-line text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="mr-1.5 align-middle"
                      checked={on}
                      onChange={(e) => patchModes(key, e.target.checked)}
                    />
                    {label}
                  </label>
                );
              })}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm text-slate-700 dark:text-slate-200">
              {t('intel.preferTM', { defaultValue: 'Prefer translation memory' })}
              <select
                className="mt-1 block w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
                value={policy.preferTranslationMemory ? 'yes' : 'no'}
                onChange={(e) => patchPolicy('preferTranslationMemory', e.target.value === 'yes')}
              >
                <option value="yes">yes</option>
                <option value="no">no</option>
              </select>
            </label>
            <label className="text-sm text-slate-700 dark:text-slate-200">
              {t('intel.tmExact', { defaultValue: 'TM exact lookup' })}
              <select
                className="mt-1 block w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
                value={policy.tm.exact ? 'yes' : 'no'}
                onChange={(e) => patchTm('exact', e.target.value === 'yes')}
              >
                <option value="yes">yes</option>
                <option value="no">no</option>
              </select>
            </label>
            <label className="text-sm text-slate-700 dark:text-slate-200">
              {t('intel.tmNormalized', { defaultValue: 'TM normalized lookup' })}
              <select
                className="mt-1 block w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
                value={policy.tm.normalized ? 'yes' : 'no'}
                onChange={(e) => patchTm('normalized', e.target.value === 'yes')}
              >
                <option value="yes">yes</option>
                <option value="no">no</option>
              </select>
            </label>
            <label className="text-sm text-slate-700 dark:text-slate-200">
              {t('intel.maxKeys', { defaultValue: 'Max keys per job' })}
              <input
                type="number"
                min={1}
                className="mt-1 block w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
                value={policy.maxKeysPerJob}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isFinite(n) && n > 0) patchPolicy('maxKeysPerJob', n);
                }}
              />
            </label>
          </div>

          <div>
            <div className="text-sm font-medium text-slate-800 dark:text-lx-ink">
              {ta('mt.orderTitle')}
            </div>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{ta('mt.orderHelp')}</p>
            <ol className="mt-3 space-y-2">
              {resolveProviderOrder({
                provider: policy.provider,
                fallbackProviders: policy.fallbackProviders,
                providerOrder: policy.providerOrder ?? [],
              } as AutoTranslateConfig).map((id, index, order) => (
                <li
                  key={id}
                  className="flex flex-wrap items-center gap-2 text-sm text-slate-800 dark:text-lx-ink"
                >
                  <span className="w-5 text-slate-600 dark:text-slate-300">{index + 1}.</span>
                  <span className="min-w-32 flex-1">{providerName(id)}</span>
                  <button
                    type="button"
                    className="rounded border border-slate-300 dark:border-lx-line-strong px-2 py-1 text-xs text-slate-700 dark:text-slate-200 disabled:opacity-40"
                    aria-label={ta('mt.moveUp', { provider: providerName(id) })}
                    disabled={index === 0}
                    onClick={() => applyOrder(moveProvider(order, id, -1))}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="rounded border border-slate-300 dark:border-lx-line-strong px-2 py-1 text-xs text-slate-700 dark:text-slate-200 disabled:opacity-40"
                    aria-label={ta('mt.moveDown', { provider: providerName(id) })}
                    disabled={index === order.length - 1}
                    onClick={() => applyOrder(moveProvider(order, id, 1))}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="rounded border border-slate-300 dark:border-lx-line-strong px-2 py-1 text-xs text-slate-700 dark:text-slate-200 disabled:opacity-40"
                    aria-label={ta('mt.remove', { provider: providerName(id) })}
                    disabled={order.length <= 1}
                    onClick={() => applyOrder(removeProvider(order, id))}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ol>
            <div className="mt-2 flex flex-wrap gap-2">
              {KNOWN_MT_PROVIDERS.filter(
                (id) =>
                  !resolveProviderOrder({
                    provider: policy.provider,
                    fallbackProviders: policy.fallbackProviders,
                    providerOrder: policy.providerOrder ?? [],
                  } as AutoTranslateConfig).includes(id),
              ).map((id) => (
                <button
                  key={id}
                  type="button"
                  className="rounded border border-slate-300 dark:border-lx-line-strong px-2 py-1 text-xs text-slate-700 dark:text-slate-200"
                  onClick={() =>
                    applyOrder(
                      addProvider(
                        resolveProviderOrder({
                          provider: policy.provider,
                          fallbackProviders: policy.fallbackProviders,
                          providerOrder: policy.providerOrder ?? [],
                        } as AutoTranslateConfig),
                        id,
                      ),
                    )
                  }
                >
                  {ta('mt.add', { provider: providerName(id) })}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            disabled={busy || !policyDirty}
            onClick={() => void savePolicy()}
            className="rounded-lg bg-lx-accent px-4 py-2 text-sm font-medium text-lx-accent-ink disabled:opacity-40"
          >
            {t('intel.savePolicy', { defaultValue: 'Save policy' })}
          </button>
        </section>
      )}

      {/* ── Style guide ────────────────────────────────────────────────── */}
      {sub === 'style' && styleGuide && (
        <section className="rounded-xl border border-slate-200 dark:border-lx-line bg-white dark:bg-lx-surface p-4 sm:p-6 space-y-6">
          <div>
            <h3 className="font-semibold text-slate-900 dark:text-lx-ink">
              {t('intel.styleTitle', { defaultValue: 'Project style guide' })}
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {t('intel.styleSub', {
                defaultValue:
                  'Tone and constraints baked into every translate-job prompt. Defaults are safe to keep.',
              })}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm text-slate-700 dark:text-slate-200">
              {t('intel.tone', { defaultValue: 'Tone' })}
              <input
                className="mt-1 block w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
                value={styleGuide.tone}
                onChange={(e) => patchStyle('tone', e.target.value)}
                placeholder="neutral"
              />
            </label>
            <label className="text-sm text-slate-700 dark:text-slate-200">
              {t('intel.formality', { defaultValue: 'Formality' })}
              <input
                className="mt-1 block w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
                value={styleGuide.formality}
                onChange={(e) => patchStyle('formality', e.target.value)}
                placeholder="formal"
              />
            </label>
            <label className="text-sm text-slate-700 dark:text-slate-200">
              {t('intel.capitalization', { defaultValue: 'Capitalization' })}
              <input
                className="mt-1 block w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
                value={styleGuide.capitalization}
                onChange={(e) => patchStyle('capitalization', e.target.value)}
                placeholder="sentence"
              />
            </label>
          </div>

          <div>
            <div className="mb-2 text-sm font-medium text-slate-800 dark:text-lx-ink">
              {t('intel.uiRules', { defaultValue: 'UI rules' })}
            </div>
            <div className="flex flex-wrap gap-2">
              {styleGuide.uiRules.map((r, idx) => (
                <span
                  key={`${idx}-${r}`}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-lx-line bg-slate-50 dark:bg-lx-surface-subtle px-2 py-1 text-xs"
                >
                  {r}
                  <button
                    type="button"
                    onClick={() => removeUiRule(idx)}
                    className="text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-300"
                    aria-label="remove"
                  >
                    ×
                  </button>
                </span>
              ))}
              {!styleGuide.uiRules.length && (
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {t('intel.uiRulesEmpty', { defaultValue: 'No UI rules yet.' })}
                </span>
              )}
            </div>
            <div className="mt-2 flex gap-2">
              <input
                className="flex-1 rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
                value={uiRuleInput}
                onChange={(e) => setUiRuleInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addUiRule();
                  }
                }}
                placeholder={t('intel.uiRulePlaceholder', {
                  defaultValue: 'Always use sentence case',
                })}
              />
              <button
                type="button"
                disabled={!uiRuleInput.trim()}
                onClick={addUiRule}
                className="rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm disabled:opacity-40"
              >
                {t('intel.add', { defaultValue: 'Add' })}
              </button>
            </div>
          </div>

          <label className="block text-sm text-slate-700 dark:text-slate-200">
            {t('intel.customNotes', { defaultValue: 'Custom notes' })}
            <textarea
              rows={4}
              className="mt-1 block w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
              value={styleGuide.customNotes}
              onChange={(e) => patchStyle('customNotes', e.target.value)}
              placeholder={t('intel.customNotesPh', {
                defaultValue: 'e.g. Prefer "Buy now" over "Purchase now" in CTAs.',
              })}
            />
          </label>

          <button
            type="button"
            disabled={busy || !styleDirty}
            onClick={() => void saveStyle()}
            className="rounded-lg bg-lx-accent px-4 py-2 text-sm font-medium text-lx-accent-ink disabled:opacity-40"
          >
            {t('intel.saveStyle', { defaultValue: 'Save style guide' })}
          </button>
        </section>
      )}

      {/* ── Glossary ───────────────────────────────────────────────────── */}
      {sub === 'glossary' && (
        <section className="rounded-xl border border-slate-200 dark:border-lx-line bg-white dark:bg-lx-surface p-4 sm:p-6 space-y-6">
          <div>
            <h3 className="font-semibold text-slate-900 dark:text-lx-ink">
              {t('intel.glossaryTitle', { defaultValue: 'Project glossary' })}
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {t('intel.glossarySub', {
                defaultValue:
                  'Forced wording in AI translations. required = must appear, preferred = soft guidance, forbidden = banned.',
              })}
            </p>
          </div>

          <div className="grid gap-3 rounded-lg border border-slate-100 dark:border-lx-line bg-slate-50 dark:bg-lx-surface-subtle p-3 sm:grid-cols-2">
            <label className="text-xs text-slate-500 dark:text-slate-400">
              {t('intel.termSource', { defaultValue: 'Source term' })}
              <input
                className="mt-1 block w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
                value={termDraft.sourceTerm}
                onChange={(e) => setTermDraft((d) => ({ ...d, sourceTerm: e.target.value }))}
                placeholder="Checkout"
              />
            </label>
            <label className="text-xs text-slate-500 dark:text-slate-400">
              {t('intel.termTarget', { defaultValue: 'Target term' })}
              <input
                className="mt-1 block w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
                value={termDraft.targetTerm}
                onChange={(e) => setTermDraft((d) => ({ ...d, targetTerm: e.target.value }))}
                placeholder="Afrekenen"
                disabled={termDraft.kind === 'forbidden'}
              />
            </label>
            <label className="text-xs text-slate-500 dark:text-slate-400">
              {t('intel.termKind', { defaultValue: 'Kind' })}
              <select
                className="mt-1 block w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
                value={termDraft.kind}
                onChange={(e) =>
                  setTermDraft((d) => ({
                    ...d,
                    kind: e.target.value as 'required' | 'preferred' | 'forbidden',
                  }))
                }
              >
                {KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-slate-500 dark:text-slate-400">
              {t('intel.termLang', { defaultValue: 'Target language (blank = all)' })}
              <input
                className="mt-1 block w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 font-mono text-sm"
                value={termDraft.languageCode}
                onChange={(e) => setTermDraft((d) => ({ ...d, languageCode: e.target.value }))}
                placeholder="nl"
                list="intel-lang-list"
              />
              <datalist id="intel-lang-list">
                {langOptions.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <input
                type="checkbox"
                checked={termDraft.caseSensitive}
                onChange={(e) => setTermDraft((d) => ({ ...d, caseSensitive: e.target.checked }))}
              />
              {t('intel.termCaseSensitive', { defaultValue: 'Case-sensitive' })}
            </label>
            <label className="text-xs text-slate-500 dark:text-slate-400">
              {t('intel.termNotes', { defaultValue: 'Notes (optional)' })}
              <input
                className="mt-1 block w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
                value={termDraft.notes}
                onChange={(e) => setTermDraft((d) => ({ ...d, notes: e.target.value }))}
                placeholder={t('intel.termNotesPh', { defaultValue: 'Internal product name' })}
              />
            </label>
            <div className="sm:col-span-2 flex justify-end">
              <button
                type="button"
                disabled={busy || !termDraft.sourceTerm.trim()}
                onClick={() => void upsertTerm()}
                className="rounded-lg bg-lx-accent px-4 py-2 text-sm font-medium text-lx-accent-ink disabled:opacity-40"
              >
                {t('intel.addTerm', { defaultValue: 'Add term' })}
              </button>
            </div>
          </div>

          {!terms.length ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {t('intel.glossaryEmpty', {
                defaultValue: 'No glossary terms yet. Add the first one above.',
              })}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[40rem] text-sm">
                <thead className="text-left text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="pb-2 font-medium">
                      {t('intel.col.source', { defaultValue: 'Source' })}
                    </th>
                    <th className="pb-2 font-medium">
                      {t('intel.col.target', { defaultValue: 'Target' })}
                    </th>
                    <th className="pb-2 font-medium">
                      {t('intel.col.kind', { defaultValue: 'Kind' })}
                    </th>
                    <th className="pb-2 font-medium">
                      {t('intel.col.lang', { defaultValue: 'Lang' })}
                    </th>
                    <th className="pb-2 font-medium">
                      {t('intel.col.cs', { defaultValue: 'CS' })}
                    </th>
                    <th className="pb-2 font-medium">
                      {t('intel.col.actions', { defaultValue: 'Actions' })}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {terms.map((term) => (
                    <tr key={term.id} className="border-t border-slate-100 dark:border-lx-line">
                      <td className="py-2 font-mono text-xs">{term.sourceTerm}</td>
                      <td className="py-2 font-mono text-xs">
                        {term.targetTerm || (
                          <span className="text-slate-600 dark:text-slate-300">—</span>
                        )}
                      </td>
                      <td className="py-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                            term.kind === 'required'
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                              : term.kind === 'forbidden'
                                ? 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                                : 'bg-slate-100 dark:bg-lx-surface-subtle text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {term.kind}
                        </span>
                      </td>
                      <td className="py-2 font-mono text-xs">{term.languageCode || '*'}</td>
                      <td className="py-2 text-xs">{term.caseSensitive ? 'yes' : 'no'}</td>
                      <td className="py-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void deleteTerm(term.id)}
                          className="rounded border border-red-200 dark:border-red-800/60 px-2 py-0.5 text-[11px] text-red-700 dark:text-red-300"
                        >
                          {t('intel.delete', { defaultValue: 'Delete' })}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ── Jobs ───────────────────────────────────────────────────────── */}
      {sub === 'jobs' && (
        <section className="rounded-xl border border-slate-200 dark:border-lx-line bg-white dark:bg-lx-surface p-4 sm:p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-lx-ink">
                {t('intel.jobsTitle', { defaultValue: 'Translate jobs' })}
              </h3>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {t('intel.jobsSub', {
                  defaultValue:
                    'Every AI write goes through a job. Start, cancel, retry quarantined items, and drain the outbox manually.',
                })}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {JOB_TYPES.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  disabled={busy}
                  onClick={() => void startJob(id as 'fill_missing' | 'refresh_stale' | 'bulk')}
                  className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-40"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {Object.keys(statusCounts).length > 0 && (
            <div className="flex flex-wrap gap-2 text-xs">
              {Object.entries(statusCounts).map(([s, n]) => (
                <span
                  key={s}
                  className={`rounded px-2 py-0.5 font-medium ${STATUS_COLOR[s] || 'bg-slate-100 dark:bg-lx-surface-subtle text-slate-600 dark:text-slate-300'}`}
                >
                  {s}: {n}
                </span>
              ))}
            </div>
          )}

          {!jobs.length ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {t('intel.jobsEmpty', {
                defaultValue: 'No jobs yet. Start one above to translate missing or stale targets.',
              })}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[44rem] text-sm">
                <thead className="text-left text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="pb-2 font-medium">
                      {t('intel.col.when', { defaultValue: 'When' })}
                    </th>
                    <th className="pb-2 font-medium">
                      {t('intel.col.type', { defaultValue: 'Type' })}
                    </th>
                    <th className="pb-2 font-medium">
                      {t('intel.col.status', { defaultValue: 'Status' })}
                    </th>
                    <th className="pb-2 font-medium">
                      {t('intel.col.langs', { defaultValue: 'Targets' })}
                    </th>
                    <th className="pb-2 font-medium">
                      {t('intel.col.progress', { defaultValue: 'Progress' })}
                    </th>
                    <th className="pb-2 font-medium">
                      {t('intel.col.actions', { defaultValue: 'Actions' })}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {jobs.map((j) => {
                    const color =
                      STATUS_COLOR[j.status] ||
                      'bg-slate-100 dark:bg-lx-surface-subtle text-slate-600 dark:text-slate-300';
                    const pct = j.itemCount > 0 ? Math.round((j.doneCount / j.itemCount) * 100) : 0;
                    return (
                      <tr
                        key={j.id}
                        className="border-t border-slate-100 dark:border-lx-line align-top"
                      >
                        <td className="whitespace-nowrap py-2 text-xs text-slate-600 dark:text-slate-300">
                          {new Date(j.createdAt).toLocaleString()}
                        </td>
                        <td className="py-2 font-mono text-xs">{j.type}</td>
                        <td className="py-2">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${color}`}
                          >
                            {j.status}
                          </span>
                          {j.error && (
                            <div className="mt-1 max-w-[12rem] text-[10px] text-red-600 dark:text-red-300">
                              {j.error}
                            </div>
                          )}
                        </td>
                        <td className="py-2 font-mono text-xs">
                          {j.targetLanguages.length ? j.targetLanguages.join(', ') : '—'}
                        </td>
                        <td className="py-2 text-xs">
                          <div>
                            {j.doneCount}/{j.itemCount} ({pct}%)
                          </div>
                          {(j.tmHitCount > 0 || j.quarantinedCount > 0) && (
                            <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                              {j.tmHitCount > 0 && <span className="mr-2">TM {j.tmHitCount}</span>}
                              {j.failedCount > 0 && (
                                <span className="mr-2 text-red-600 dark:text-red-300">
                                  failed {j.failedCount}
                                </span>
                              )}
                              {j.quarantinedCount > 0 && (
                                <span className="text-amber-700 dark:text-amber-300">
                                  quarantined {j.quarantinedCount}
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-2">
                          <div className="flex flex-wrap gap-1">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={async () => {
                                const next = expandedJob === j.id ? null : j.id;
                                setExpandedJob(next);
                                if (next) {
                                  setItemsCursor(null);
                                  setJobDetail(null);
                                  await loadJobDetail(next);
                                } else {
                                  setJobDetail(null);
                                  setItemsCursor(null);
                                }
                              }}
                              className="rounded border border-slate-200 dark:border-lx-line px-2 py-0.5 text-[11px] text-slate-700 dark:text-slate-200"
                            >
                              {expandedJob === j.id
                                ? t('intel.hide', { defaultValue: 'Hide' })
                                : t('intel.details', { defaultValue: 'Details' })}
                            </button>
                            {(j.status === 'queued' || j.status === 'running') && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void cancelJob(j.id)}
                                className="rounded border border-red-200 dark:border-red-800/60 bg-red-50 dark:bg-red-950/40 px-2 py-0.5 text-[11px] text-red-800 dark:text-red-300"
                              >
                                {t('intel.cancel', { defaultValue: 'Cancel' })}
                              </button>
                            )}
                            {j.quarantinedCount > 0 && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void retryQuarantined(j.id)}
                                className="rounded border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 text-[11px] text-amber-900 dark:text-amber-200"
                              >
                                {t('intel.retryQuarantined', {
                                  defaultValue: 'Retry quarantined',
                                })}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {jobsCursor && (
            <div className="mt-3 flex justify-center">
              <button
                type="button"
                disabled={busy || jobsLoadingMore}
                onClick={() => void loadMoreJobs()}
                className="rounded-lg border border-slate-300 dark:border-lx-line-strong px-4 py-2 text-sm disabled:opacity-40"
              >
                {jobsLoadingMore
                  ? t('intel.loading', { defaultValue: 'Loading…' })
                  : t('intel.loadMore', { defaultValue: 'Load more' })}
              </button>
            </div>
          )}

          {expandedJob && (
            <div className="rounded-lg border border-slate-100 dark:border-lx-line bg-slate-50 dark:bg-lx-surface-subtle p-3">
              <div className="mb-2 flex items-center justify-between">
                <h4 className="text-sm font-semibold text-slate-800 dark:text-lx-ink">
                  {t('intel.jobDetailTitle', { defaultValue: 'Job items' })}
                </h4>
                <button
                  type="button"
                  onClick={() => {
                    setExpandedJob(null);
                    setJobDetail(null);
                  }}
                  className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-lx-ink"
                >
                  {t('intel.close', { defaultValue: 'Close' })}
                </button>
              </div>
              {jobDetailLoading ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t('intel.loading', { defaultValue: 'Loading…' })}
                </p>
              ) : !jobDetail || !jobDetail.items.length ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t('intel.noItems', { defaultValue: 'No items in this job.' })}
                </p>
              ) : (
                <>
                  <div className="mb-2 flex flex-wrap gap-1 text-[11px]">
                    {Object.entries(jobDetail.statusCounts).map(([s, n]) => (
                      <span
                        key={s}
                        className={`rounded px-1.5 py-0.5 font-medium ${STATUS_COLOR[s] || 'bg-slate-100 dark:bg-lx-surface-subtle text-slate-600 dark:text-slate-300'}`}
                      >
                        {s}: {n}
                      </span>
                    ))}
                  </div>
                  <div className="max-h-72 overflow-y-auto">
                    <table className="w-full text-xs">
                      <thead className="text-left text-slate-500 dark:text-slate-400">
                        <tr>
                          <th className="pb-1 font-medium">
                            {t('intel.col.status', { defaultValue: 'Status' })}
                          </th>
                          <th className="pb-1 font-medium">
                            {t('intel.col.lang', { defaultValue: 'Lang' })}
                          </th>
                          <th className="pb-1 font-medium">
                            {t('intel.col.sourceText', { defaultValue: 'Source' })}
                          </th>
                          <th className="pb-1 font-medium">
                            {t('intel.col.error', { defaultValue: 'Error' })}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {jobDetail.items.slice(0, 200).map((it) => (
                          <tr key={it.id} className="border-t border-slate-100 dark:border-lx-line">
                            <td className="py-1">
                              <span
                                className={`rounded px-1 py-0.5 text-[10px] ${STATUS_COLOR[it.status] || 'bg-slate-100 dark:bg-lx-surface-subtle text-slate-600 dark:text-slate-300'}`}
                              >
                                {it.status}
                              </span>
                            </td>
                            <td className="py-1 font-mono">{it.languageCode}</td>
                            <td className="max-w-md truncate py-1" title={it.sourceText}>
                              {it.sourceText}
                            </td>
                            <td
                              className="max-w-xs truncate py-1 text-red-700 dark:text-red-300"
                              title={it.lastError || ''}
                            >
                              {it.lastError || ''}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {itemsCursor && (
                    <div className="mt-2 flex justify-center">
                      <button
                        type="button"
                        disabled={itemsLoadingMore}
                        onClick={() => void loadMoreItems()}
                        className="rounded border border-slate-300 dark:border-lx-line-strong px-3 py-1 text-[11px] disabled:opacity-40"
                      >
                        {itemsLoadingMore
                          ? t('intel.loading', { defaultValue: 'Loading…' })
                          : t('intel.loadMore', { defaultValue: 'Load more' })}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
