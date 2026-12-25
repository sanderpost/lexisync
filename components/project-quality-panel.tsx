'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useEditorT } from '@/components/editor/use-editor-t';
import { glossaryInflectionText } from './quality-issue-copy';

type LangStatus = {
  language: string;
  isReference: boolean;
  keys: number;
  filled: number;
  empty: number;
  stale: number;
  unapproved: number;
  errors: number;
  warnings: number;
  ready: boolean;
};

type Issue = {
  id: string;
  code: string;
  severity: string;
  message: string;
  status: string;
  languageCode: string | null;
  keyId: string | null;
  namespace?: string;
  identifier?: string;
  meta?: { terms?: { expected?: string; found?: string }[] } | null;
  createdAt: string;
};

type QualityConfig = {
  blockPublishOn?: string[];
  review?: {
    mode?: string;
    languages?: string[];
    aiGenerated?: string;
    humanEdited?: string;
    production?: string;
  };
};

type Webhook = {
  id: string;
  url: string;
  events: string[];
  enabled: boolean;
  hasSecret: boolean;
  createdAt: string;
};

const BLOCK_OPTIONS = [
  'placeholder_mismatch',
  'invalid_message_syntax',
  'missing_plural_form',
  'empty_value',
  'markup_mismatch',
  'stale_target',
  'unapproved_revision',
];

const REVIEW_MODES = ['off', 'ai_only', 'selected', 'production', 'all'] as const;

export function ProjectQualityPanel({
  projectId,
  languages = [],
}: {
  projectId: string;
  languages?: string[];
}) {
  const t = useEditorT();
  const [sub, setSub] = useState<'status' | 'issues' | 'diff' | 'policy'>('status');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [status, setStatus] = useState<{
    referenceLng: string;
    languages: LangStatus[];
    ready: boolean;
  } | null>(null);

  const [issues, setIssues] = useState<Issue[]>([]);
  const [issuesCursor, setIssuesCursor] = useState<string | null>(null);
  const [issuesLoadingMore, setIssuesLoadingMore] = useState(false);
  const [issueFilters, setIssueFilters] = useState({
    status: 'open',
    severity: '',
    language: '',
    code: '',
  });

  const [diffSince, setDiffSince] = useState('production');
  const [diff, setDiff] = useState<{
    counts: { added: number; removed: number; changed: number };
    added: { namespace: string; identifier: string; languageCode: string }[];
    removed: { namespace: string; identifier: string; languageCode: string }[];
    changed: {
      namespace: string;
      identifier: string;
      languageCode: string;
      before: string;
      after: string;
    }[];
  } | null>(null);

  const [checkReport, setCheckReport] = useState<{
    ready: boolean;
    checked: number;
    blockingCount: number;
    byCode: Record<string, number>;
  } | null>(null);

  const [config, setConfig] = useState<QualityConfig | null>(null);
  const [configDirty, setConfigDirty] = useState(false);

  const [webhooks, setWebhooks] = useState<Webhook[]>([]);
  const [whUrl, setWhUrl] = useState('');
  const [whEvents, setWhEvents] = useState<string[]>(['publish', 'issue']);
  const [lastSecret, setLastSecret] = useState<string | null>(null);

  const [bulkLang, setBulkLang] = useState('');
  const [bulkOrigin, setBulkOrigin] = useState('');
  const [bulkPreview, setBulkPreview] = useState<{
    matched: number;
    sample: {
      namespace: string;
      identifier: string;
      languageCode: string;
      origin: string;
      reviewStatus: string;
      value: string;
    }[];
  } | null>(null);
  const [bulkPreviewTick, setBulkPreviewTick] = useState(0);
  const [selectedIssueIds, setSelectedIssueIds] = useState<Set<string>>(new Set());

  const langOptions = useMemo(() => {
    const set = new Set(languages);
    status?.languages.forEach((l) => set.add(l.language));
    return [...set].sort();
  }, [languages, status]);

  const flash = (ok: string | null, err: string | null = null) => {
    setMsg(ok);
    setError(err);
  };

  const loadStatus = useCallback(async () => {
    const res = await fetch(
      `/api/quality?projectId=${encodeURIComponent(projectId)}&op=fast_status`,
    );
    if (!res.ok)
      throw new Error((await res.json().catch(() => ({}))).error || t('quality.err.status'));
    setStatus(await res.json());
  }, [projectId]);

  const loadIssues = useCallback(
    async (opts?: { append?: boolean; cursor?: string | null }) => {
      const q = new URLSearchParams({
        projectId,
        op: 'issues',
        status: issueFilters.status || 'open',
      });
      if (issueFilters.severity) q.set('severity', issueFilters.severity);
      if (issueFilters.language) q.set('language', issueFilters.language);
      if (issueFilters.code) q.set('code', issueFilters.code);
      const cursor = opts?.cursor ?? (opts?.append ? issuesCursor : null);
      if (cursor) q.set('cursor', cursor);
      const res = await fetch(`/api/quality?${q}`);
      if (!res.ok)
        throw new Error((await res.json().catch(() => ({}))).error || t('quality.err.issues'));
      const data = await res.json();
      const page = data.issues || [];
      if (opts?.append) {
        setIssues((prev) => [...prev, ...page]);
      } else {
        setIssues(page);
      }
      setIssuesCursor(data.nextCursor ?? null);
      if (!opts?.append) setSelectedIssueIds(new Set());
    },
    [projectId, issueFilters, issuesCursor],
  );

  const loadMoreIssues = useCallback(async () => {
    if (!issuesCursor || issuesLoadingMore) return;
    setIssuesLoadingMore(true);
    try {
      await loadIssues({ append: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : t('quality.err.loadMore'));
    } finally {
      setIssuesLoadingMore(false);
    }
  }, [loadIssues, issuesCursor, issuesLoadingMore]);

  const loadConfig = useCallback(async () => {
    const res = await fetch(`/api/quality?projectId=${encodeURIComponent(projectId)}&op=config`);
    if (!res.ok)
      throw new Error((await res.json().catch(() => ({}))).error || t('quality.err.config'));
    const data = await res.json();
    setConfig(data.qualityConfig);
    setConfigDirty(false);
  }, [projectId]);

  const loadWebhooks = useCallback(async () => {
    const res = await fetch(`/api/quality?projectId=${encodeURIComponent(projectId)}&op=webhooks`);
    if (!res.ok)
      throw new Error((await res.json().catch(() => ({}))).error || t('quality.err.webhooks'));
    setWebhooks((await res.json()).webhooks || []);
  }, [projectId]);

  const refresh = useCallback(async () => {
    setBusy(true);
    flash(null);
    try {
      if (sub === 'status') await loadStatus();
      else if (sub === 'issues') await loadIssues();
      else if (sub === 'policy') await loadConfig();
    } catch (e) {
      flash(null, e instanceof Error ? e.message : t('quality.err.load'));
    } finally {
      setBusy(false);
    }
  }, [sub, loadStatus, loadIssues, loadConfig, loadWebhooks]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // UX-03: Jira-style preview of the rows the bulk actions will touch.
  useEffect(() => {
    if (sub !== 'status') return;
    let alive = true;
    const q = new URLSearchParams({ projectId, op: 'bulk_preview' });
    if (bulkLang) q.set('language', bulkLang);
    if (bulkOrigin) q.set('origin', bulkOrigin);
    setBulkPreview(null);
    fetch(`/api/quality?${q}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('preview failed');
        return res.json();
      })
      .then((data) => {
        if (alive) setBulkPreview({ matched: data.matched ?? 0, sample: data.sample ?? [] });
      })
      .catch(() => {
        if (alive) setBulkPreview({ matched: 0, sample: [] });
      });
    return () => {
      alive = false;
    };
  }, [projectId, bulkLang, bulkOrigin, sub, bulkPreviewTick]);

  async function runCheck(version?: string) {
    setBusy(true);
    flash(null);
    try {
      const res = await fetch('/api/quality', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          op: 'check',
          version: version || undefined,
          persist: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t('quality.err.check'));
      setCheckReport({
        ready: data.ready,
        checked: data.checked,
        blockingCount: data.blockingCount,
        byCode: data.byCode || {},
      });
      flash(
        data.ready
          ? t('quality.checkReady', {
              n: data.checked,
            })
          : t('quality.checkBlocked', {
              n: data.blockingCount,
            }),
      );
      await loadStatus();
      if (sub === 'issues') await loadIssues();
    } catch (e) {
      flash(null, e instanceof Error ? e.message : t('quality.err.check'));
    } finally {
      setBusy(false);
    }
  }

  async function runDiff() {
    setBusy(true);
    flash(null);
    try {
      const res = await fetch(
        `/api/quality?projectId=${encodeURIComponent(projectId)}&op=diff&since=${encodeURIComponent(diffSince)}`,
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t('quality.err.diff'));
      setDiff(data);
    } catch (e) {
      flash(null, e instanceof Error ? e.message : t('quality.err.diff'));
    } finally {
      setBusy(false);
    }
  }

  async function reviewOne(
    action: 'approve' | 'reject' | 'reopen',
    opts: {
      keyId?: string | null;
      languageCode?: string | null;
      identifier?: string;
      namespace?: string;
    },
  ) {
    setBusy(true);
    flash(null);
    try {
      const res = await fetch('/api/quality', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          op: 'review',
          action,
          keyId: opts.keyId || undefined,
          languageCode: opts.languageCode || undefined,
          identifier: opts.identifier,
          namespace: opts.namespace,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t('quality.err.review'));
      flash(t('quality.reviewOk', { action: t(`quality.action.${action}`) }));
      await loadIssues();
      await loadStatus();
    } catch (e) {
      flash(null, e instanceof Error ? e.message : t('quality.err.review'));
    } finally {
      setBusy(false);
    }
  }

  async function bulk(action: string) {
    if (action === 'delete' && !window.confirm(t('quality.bulkDeleteConfirm'))) {
      return;
    }
    setBusy(true);
    flash(null);
    try {
      const res = await fetch('/api/quality', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          op: 'bulk',
          action,
          filter: {
            languageCode: bulkLang || undefined,
            origin: bulkOrigin || undefined,
            reviewStatus: action === 'approve' ? 'unreviewed' : undefined,
          },
          limit: 500,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t('quality.err.bulk'));
      flash(
        t('quality.bulkOk', {
          action:
            action === 'approve' || action === 'reject' || action === 'reopen'
              ? t(`quality.action.${action}`)
              : action,
          ok: data.ok,
          matched: data.matched,
        }),
      );
      await loadStatus();
      await loadIssues();
      setBulkPreviewTick((n) => n + 1);
    } catch (e) {
      flash(null, e instanceof Error ? e.message : t('quality.err.bulk'));
    } finally {
      setBusy(false);
    }
  }

  async function setIssueStatus(id: string, status: string) {
    setBusy(true);
    try {
      const res = await fetch('/api/quality', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, op: 'issue_status', id, status }),
      });
      if (!res.ok) throw new Error((await res.json()).error || t('quality.err.update'));
      await loadIssues();
    } catch (e) {
      flash(null, e instanceof Error ? e.message : t('quality.err.update'));
    } finally {
      setBusy(false);
    }
  }

  async function saveConfig() {
    if (!config) return;
    setBusy(true);
    flash(null);
    try {
      const res = await fetch('/api/quality', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, op: 'config_save', qualityConfig: config }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t('quality.err.save'));
      setConfig(data.qualityConfig);
      setConfigDirty(false);
      flash(t('quality.configSaved'));
    } catch (e) {
      flash(null, e instanceof Error ? e.message : t('quality.err.save'));
    } finally {
      setBusy(false);
    }
  }

  async function createWebhook() {
    setBusy(true);
    flash(null);
    setLastSecret(null);
    try {
      const res = await fetch('/api/quality', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          op: 'webhook_create',
          url: whUrl,
          events: whEvents,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t('quality.err.create'));
      setLastSecret(data.secret || null);
      setWhUrl('');
      flash(t('quality.webhookCreated'));
      await loadWebhooks();
    } catch (e) {
      flash(null, e instanceof Error ? e.message : t('quality.err.create'));
    } finally {
      setBusy(false);
    }
  }

  async function deleteWebhook(id: string) {
    if (!window.confirm(t('quality.webhookDeleteConfirm'))) return;
    setBusy(true);
    try {
      const res = await fetch('/api/quality', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, op: 'webhook_delete', id }),
      });
      if (!res.ok) throw new Error((await res.json()).error || t('quality.err.delete'));
      await loadWebhooks();
    } catch (e) {
      flash(null, e instanceof Error ? e.message : t('quality.err.delete'));
    } finally {
      setBusy(false);
    }
  }

  const tabs = [
    ['status', t('quality.tab.status')],
    ['issues', t('quality.tab.issues')],
    ['diff', t('quality.tab.diff')],
    ['policy', t('quality.tab.policy')],
  ] as const;

  return (
    <section
      aria-labelledby="quality-heading"
      data-testid="settings-quality-panel"
      className="space-y-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="quality-heading" className="text-lg font-semibold text-lx-ink">
            {t('quality.title')}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">{t('quality.subtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void runCheck()}
            className="rounded-lg bg-lx-accent px-3 py-2 text-sm font-medium text-lx-accent-ink disabled:opacity-40"
          >
            {busy ? t('quality.running') : t('quality.runCheck')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runCheck('production')}
            className="rounded-lg border border-slate-300 dark:border-lx-line-strong bg-white dark:bg-lx-surface px-3 py-2 text-sm text-slate-800 dark:text-lx-ink disabled:opacity-40"
          >
            {t('quality.checkProduction')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void refresh()}
            className="rounded-lg border border-lx-line px-3 py-2 text-sm text-slate-700 dark:text-slate-200"
          >
            {t('quality.refresh')}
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

      {checkReport && (
        <div
          className={`rounded-xl border p-4 text-sm ${
            checkReport.ready
              ? 'border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
              : 'border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/40 text-amber-950'
          }`}
        >
          <div className="font-medium">
            {checkReport.ready ? t('quality.badgeReady') : t('quality.badgeBlocked')}
          </div>
          <div className="mt-1 text-xs opacity-90">
            {t('quality.checkSummary', {
              checked: checkReport.checked,
              blocking: checkReport.blockingCount,
            })}
            {Object.keys(checkReport.byCode).length > 0 && (
              <span className="ml-2">
                {Object.entries(checkReport.byCode)
                  .map(([k, v]) => `${k}:${v}`)
                  .join(' · ')}
              </span>
            )}
          </div>
        </div>
      )}

      <div className="flex gap-2 border-b border-lx-line overflow-x-auto">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSub(id)}
            className={`shrink-0 border-b-2 px-3 py-2 text-sm font-medium -mb-px ${
              sub === id
                ? 'border-lx-accent text-lx-accent'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-lx-ink'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* ── Readiness ── */}
      {sub === 'status' && (
        <div className="space-y-6">
          <section className="rounded-xl border border-lx-line bg-white dark:bg-lx-surface p-4 sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-semibold text-lx-ink">{t('quality.readinessTitle')}</h3>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {status
                    ? t('quality.refLang', {
                        lng: status.referenceLng,
                        ready: status.ready
                          ? t('quality.pill.ready')
                          : t('quality.overallNotReady'),
                      })
                    : t('quality.loading')}
                </p>
              </div>
            </div>
            {!status ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">{t('quality.loading')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[40rem] text-sm">
                  <thead className="text-left text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="pb-2 font-medium">{t('quality.col.lang')}</th>
                      <th className="pb-2 font-medium">{t('quality.col.filled')}</th>
                      <th className="pb-2 font-medium">{t('quality.col.empty')}</th>
                      <th className="pb-2 font-medium">{t('quality.col.stale')}</th>
                      <th className="pb-2 font-medium">{t('quality.col.errors')}</th>
                      <th className="pb-2 font-medium">{t('quality.col.unapproved')}</th>
                      <th className="pb-2 font-medium">{t('quality.col.ready')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {status.languages.map((l) => {
                      const lang = encodeURIComponent(l.language);
                      const base = `/projects/${encodeURIComponent(projectId)}/translations?lang=${lang}`;
                      const pill =
                        l.errors > 0 || l.empty > 0
                          ? 'blocked'
                          : l.unapproved > 0 || !l.ready
                            ? 'needsReview'
                            : 'ready';
                      const pillClass =
                        pill === 'ready'
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                          : pill === 'needsReview'
                            ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200'
                            : 'bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300';
                      const pillLabel =
                        pill === 'ready'
                          ? t('quality.pill.ready')
                          : pill === 'needsReview'
                            ? t('quality.pill.needsReview')
                            : t('quality.pill.blocked');
                      const cell = (value: number, href: string, testId: string) =>
                        value > 0 ? (
                          <Link
                            href={href}
                            data-testid={testId}
                            className="rounded px-1 font-medium text-lx-accent-text underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lx-accent"
                          >
                            {value}
                          </Link>
                        ) : (
                          <span data-testid={testId}>{value}</span>
                        );
                      return (
                        <tr
                          key={l.language}
                          data-testid={`quality-row-${l.language}`}
                          className="border-t border-slate-100 dark:border-lx-line"
                        >
                          <td className="py-2 font-mono text-xs">
                            <Link
                              href={base}
                              data-testid={`quality-lang-${l.language}`}
                              className="rounded text-lx-accent-text underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lx-accent"
                            >
                              {l.language}
                            </Link>
                            {l.isReference ? (
                              <span className="ml-1 rounded bg-slate-100 dark:bg-lx-surface-subtle px-1 text-[10px] text-lx-ink-muted">
                                {t('quality.refBadge')}
                              </span>
                            ) : null}
                          </td>
                          <td className="py-2">
                            {l.filled}/{l.keys}
                          </td>
                          <td className="py-2">
                            {cell(
                              l.empty,
                              `${base}&status=untranslated`,
                              `quality-empty-${l.language}`,
                            )}
                          </td>
                          <td className="py-2">
                            {cell(l.stale, `${base}&flag=stale`, `quality-stale-${l.language}`)}
                          </td>
                          <td className="py-2">
                            {cell(l.errors, `${base}&flag=issues`, `quality-errors-${l.language}`)}
                          </td>
                          <td className="py-2">
                            {cell(
                              l.unapproved,
                              `${base}&status=needs_review`,
                              `quality-unapproved-${l.language}`,
                            )}
                          </td>
                          <td className="py-2">
                            {pill === 'needsReview' ? (
                              <Link
                                href={`${base}&status=needs_review`}
                                data-testid={`quality-pill-${l.language}`}
                                data-state={pill}
                                className={`rounded px-1.5 py-0.5 text-[11px] font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lx-accent ${pillClass}`}
                              >
                                {pillLabel}
                              </Link>
                            ) : (
                              <span
                                data-testid={`quality-pill-${l.language}`}
                                data-state={pill}
                                className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${pillClass}`}
                              >
                                {pillLabel}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="rounded-xl border border-lx-line bg-white dark:bg-lx-surface p-4 sm:p-6">
            <h3 className="mb-1 font-semibold text-lx-ink">{t('quality.bulkTitle')}</h3>
            <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">
              {t('quality.bulkSub')}
            </p>
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-xs text-slate-500 dark:text-slate-400">
                {t('quality.filterLang')}
                <select
                  className="mt-1 block rounded-lg border border-slate-300 dark:border-lx-line-strong px-2 py-2 text-sm"
                  value={bulkLang}
                  onChange={(e) => setBulkLang(e.target.value)}
                >
                  <option value="">{t('quality.any')}</option>
                  {langOptions.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-slate-500 dark:text-slate-400">
                {t('quality.filterOrigin')}
                <select
                  className="mt-1 block rounded-lg border border-slate-300 dark:border-lx-line-strong px-2 py-2 text-sm"
                  value={bulkOrigin}
                  onChange={(e) => setBulkOrigin(e.target.value)}
                >
                  <option value="">{t('quality.any')}</option>
                  <option value="ai">{t('quality.origin.ai')}</option>
                  <option value="human">{t('quality.origin.human')}</option>
                  <option value="sync">{t('quality.origin.sync')}</option>
                  <option value="system">{t('quality.origin.system')}</option>
                  <option value="import">{t('quality.origin.import')}</option>
                </select>
              </label>
              {(['approve', 'reject', 'reopen'] as const).map((action) => {
                const matched = bulkPreview?.matched ?? 0;
                const label =
                  action === 'approve'
                    ? t('quality.bulkApprove')
                    : action === 'reject'
                      ? t('quality.bulkReject')
                      : t('quality.bulkReopen');
                const cls =
                  action === 'approve'
                    ? 'rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-40'
                    : action === 'reject'
                      ? 'rounded-lg border border-red-200 dark:border-red-800/60 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-sm text-red-800 dark:text-red-300 disabled:opacity-40'
                      : 'rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm text-slate-800 dark:text-lx-ink disabled:opacity-40';
                return (
                  <button
                    key={action}
                    type="button"
                    data-testid={`quality-bulk-${action}`}
                    disabled={busy || !bulkPreview || matched === 0}
                    onClick={() => void bulk(action)}
                    className={cls}
                  >
                    {matched > 0 ? `${label} (${matched})` : label}
                  </button>
                );
              })}
            </div>
            <div
              data-testid="quality-bulk-preview"
              aria-live="polite"
              className="mt-4 rounded-lg border border-lx-line bg-slate-50 p-3 text-sm dark:bg-lx-surface-subtle"
            >
              {!bulkPreview ? (
                <p className="text-slate-500 dark:text-slate-400">{t('quality.loading')}</p>
              ) : bulkPreview.matched === 0 ? (
                <p className="text-slate-500 dark:text-slate-400">{t('quality.previewNone')}</p>
              ) : (
                <>
                  <p className="font-medium text-lx-ink">
                    {t('quality.previewMatched', { count: bulkPreview.matched })}
                  </p>
                  <ul className="mt-2 space-y-1">
                    {bulkPreview.sample.map((row, idx) => (
                      <li
                        key={`${row.namespace}/${row.identifier}/${row.languageCode}/${idx}`}
                        data-testid="quality-bulk-preview-row"
                        className="flex flex-wrap items-baseline gap-x-2 font-mono text-xs text-lx-ink"
                      >
                        <span>
                          {row.namespace}/{row.identifier}
                        </span>
                        <span className="text-lx-ink-muted">@{row.languageCode}</span>
                        <span className="text-lx-ink-muted">{row.origin}</span>
                        <span className="text-lx-ink-muted">{row.reviewStatus}</span>
                        <span className="min-w-0 truncate">{row.value}</span>
                      </li>
                    ))}
                  </ul>
                  {bulkPreview.matched > bulkPreview.sample.length && (
                    <p
                      data-testid="quality-bulk-preview-more"
                      className="mt-2 text-xs text-slate-500 dark:text-slate-400"
                    >
                      {t('quality.previewMore', {
                        count: bulkPreview.matched - bulkPreview.sample.length,
                      })}
                    </p>
                  )}
                </>
              )}
            </div>
          </section>
        </div>
      )}

      {/* ── Issues ── */}
      {sub === 'issues' && (
        <section className="rounded-xl border border-lx-line bg-white dark:bg-lx-surface p-4 sm:p-6">
          <div className="mb-4 flex flex-wrap items-end gap-3">
            <label className="text-xs text-slate-500 dark:text-slate-400">
              {t('quality.issueStatus')}
              <select
                className="mt-1 block rounded-lg border border-slate-300 dark:border-lx-line-strong px-2 py-2 text-sm"
                value={issueFilters.status}
                onChange={(e) => setIssueFilters((f) => ({ ...f, status: e.target.value }))}
              >
                <option value="open">{t('quality.issueStatusOpt.open')}</option>
                <option value="resolved">{t('quality.issueStatusOpt.resolved')}</option>
                <option value="ignored">{t('quality.issueStatusOpt.ignored')}</option>
                <option value="all">{t('quality.issueStatusOpt.all')}</option>
              </select>
            </label>
            <label className="text-xs text-slate-500 dark:text-slate-400">
              {t('quality.severity')}
              <select
                className="mt-1 block rounded-lg border border-slate-300 dark:border-lx-line-strong px-2 py-2 text-sm"
                value={issueFilters.severity}
                onChange={(e) => setIssueFilters((f) => ({ ...f, severity: e.target.value }))}
              >
                <option value="">{t('quality.any')}</option>
                <option value="error">{t('quality.severityOpt.error')}</option>
                <option value="warning">{t('quality.severityOpt.warning')}</option>
                <option value="info">{t('quality.severityOpt.info')}</option>
              </select>
            </label>
            <label className="text-xs text-slate-500 dark:text-slate-400">
              {t('quality.filterLang')}
              <select
                className="mt-1 block rounded-lg border border-slate-300 dark:border-lx-line-strong px-2 py-2 text-sm"
                value={issueFilters.language}
                onChange={(e) => setIssueFilters((f) => ({ ...f, language: e.target.value }))}
              >
                <option value="">{t('quality.any')}</option>
                {langOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-slate-500 dark:text-slate-400">
              {t('quality.code')}
              <select
                className="mt-1 block rounded-lg border border-slate-300 dark:border-lx-line-strong px-2 py-2 text-sm"
                value={issueFilters.code}
                onChange={(e) => setIssueFilters((f) => ({ ...f, code: e.target.value }))}
              >
                <option value="">{t('quality.any')}</option>
                {[...BLOCK_OPTIONS, 'glossary_inflection'].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={busy}
              onClick={() => void loadIssues()}
              className="rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
            >
              {t('quality.applyFilters')}
            </button>
          </div>

          {!issues.length ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">{t('quality.noIssues')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[48rem] text-sm">
                <thead className="text-left text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="pb-2 font-medium">{t('quality.issueCol.sev')}</th>
                    <th className="pb-2 font-medium">{t('quality.issueCol.code')}</th>
                    <th className="pb-2 font-medium">{t('quality.issueCol.key')}</th>
                    <th className="pb-2 font-medium">{t('quality.issueCol.lang')}</th>
                    <th className="pb-2 font-medium">{t('quality.issueCol.message')}</th>
                    <th className="pb-2 font-medium">{t('quality.issueCol.actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {issues.map((i) => (
                    <tr
                      key={i.id}
                      className="border-t border-slate-100 dark:border-lx-line align-top"
                    >
                      <td className="py-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                            i.severity === 'error'
                              ? 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                              : i.severity === 'warning'
                                ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                                : 'bg-slate-100 dark:bg-lx-surface-subtle text-lx-ink-muted'
                          }`}
                        >
                          {t(`quality.severityOpt.${i.severity as 'error' | 'warning' | 'info'}`)}
                        </span>
                      </td>
                      <td className="py-2 font-mono text-[11px]">{i.code}</td>
                      <td className="py-2 font-mono text-[11px]">
                        {i.namespace ? `${i.namespace}/` : ''}
                        {i.identifier || i.keyId?.slice(0, 8) || '—'}
                      </td>
                      <td className="py-2 font-mono text-xs">{i.languageCode || '—'}</td>
                      <td className="max-w-xs py-2 text-xs text-lx-ink-muted">
                        {(i.code === 'glossary_inflection' &&
                          glossaryInflectionText(t as never, i.meta)) ||
                          i.message}
                      </td>
                      <td className="py-2">
                        <div className="flex flex-wrap gap-1">
                          {i.keyId && i.languageCode && (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void reviewOne('approve', {
                                    keyId: i.keyId,
                                    languageCode: i.languageCode,
                                  })
                                }
                                className="rounded border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 text-[11px] text-emerald-900 dark:text-emerald-200"
                              >
                                {t('quality.approve')}
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void reviewOne('reject', {
                                    keyId: i.keyId,
                                    languageCode: i.languageCode,
                                  })
                                }
                                className="rounded border border-red-200 dark:border-red-800/60 bg-red-50 dark:bg-red-950/40 px-2 py-0.5 text-[11px] text-red-800 dark:text-red-300"
                              >
                                {t('quality.reject')}
                              </button>
                            </>
                          )}
                          {i.status === 'open' && (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void setIssueStatus(i.id, 'resolved')}
                                className="rounded border border-lx-line px-2 py-0.5 text-[11px] text-slate-700 dark:text-slate-200"
                              >
                                {t('quality.resolve')}
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void setIssueStatus(i.id, 'ignored')}
                                className="rounded border border-lx-line px-2 py-0.5 text-[11px] text-slate-500 dark:text-slate-400"
                              >
                                {t('quality.ignore')}
                              </button>
                            </>
                          )}
                          {i.status !== 'open' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void setIssueStatus(i.id, 'open')}
                              className="rounded border border-lx-line px-2 py-0.5 text-[11px] text-slate-700 dark:text-slate-200"
                            >
                              {t('quality.reopenIssue')}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {issuesCursor && (
            <div className="mt-3 flex justify-center">
              <button
                type="button"
                disabled={busy || issuesLoadingMore}
                onClick={() => void loadMoreIssues()}
                className="rounded-lg border border-slate-300 dark:border-lx-line-strong px-4 py-2 text-sm disabled:opacity-40"
              >
                {issuesLoadingMore ? t('quality.loading') : t('quality.loadMore')}
              </button>
            </div>
          )}
        </section>
      )}

      {/* ── Diff ── */}
      {sub === 'diff' && (
        <section className="rounded-xl border border-lx-line bg-white dark:bg-lx-surface p-4 sm:p-6">
          <h3 className="mb-1 font-semibold text-lx-ink">{t('quality.diffTitle')}</h3>
          <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">{t('quality.diffSub')}</p>
          <div className="mb-4 flex flex-wrap items-end gap-3">
            <label className="text-xs text-slate-500 dark:text-slate-400">
              {t('quality.sinceVersion')}
              <input
                className="mt-1 block rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 font-mono text-sm"
                value={diffSince}
                onChange={(e) => setDiffSince(e.target.value)}
                placeholder={t('quality.productionPlaceholder')}
              />
            </label>
            <button
              type="button"
              disabled={busy}
              onClick={() => void runDiff()}
              className="rounded-lg bg-lx-accent hover:bg-lx-accent-hover px-4 py-2 text-sm font-medium text-lx-accent-ink disabled:opacity-40"
            >
              {t('quality.runDiff')}
            </button>
          </div>
          {diff && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-3 text-sm">
                <span className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1 text-emerald-800 dark:text-emerald-300">
                  {t('quality.diffAdded', { count: diff.counts.added })}
                </span>
                <span className="rounded-lg bg-amber-50 dark:bg-amber-950/40 px-3 py-1 text-amber-900 dark:text-amber-200">
                  {t('quality.diffChanged', { count: diff.counts.changed })}
                </span>
                <span className="rounded-lg bg-red-50 dark:bg-red-950/40 px-3 py-1 text-red-800 dark:text-red-300">
                  {t('quality.diffRemoved', { count: diff.counts.removed })}
                </span>
              </div>
              <div className="max-h-96 space-y-1 overflow-y-auto font-mono text-xs">
                {diff.changed.slice(0, 80).map((c, idx) => (
                  <div
                    key={`c${idx}`}
                    className="rounded border border-amber-100 dark:border-amber-800/60 bg-amber-50/50 dark:bg-amber-950/40 px-2 py-1"
                  >
                    ~ {c.namespace}/{c.identifier} @{c.languageCode}
                  </div>
                ))}
                {diff.added.slice(0, 40).map((a, idx) => (
                  <div
                    key={`a${idx}`}
                    className="rounded border border-emerald-100 dark:border-emerald-800/60 bg-emerald-50/50 dark:bg-emerald-950/40 px-2 py-1"
                  >
                    + {a.namespace}/{a.identifier} @{a.languageCode}
                  </div>
                ))}
                {diff.removed.slice(0, 40).map((r, idx) => (
                  <div
                    key={`r${idx}`}
                    className="rounded border border-red-100 dark:border-red-800/60 bg-red-50/50 dark:bg-red-950/40 px-2 py-1"
                  >
                    − {r.namespace}/{r.identifier} @{r.languageCode}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* ── Policy ── */}
      {sub === 'policy' && config && (
        <section className="rounded-xl border border-lx-line bg-white dark:bg-lx-surface p-4 sm:p-6 space-y-6">
          <div>
            <h3 className="font-semibold text-lx-ink">{t('quality.policyTitle')}</h3>
            <p className="text-sm text-slate-500 dark:text-slate-400">{t('quality.policySub')}</p>
          </div>

          <div>
            <div className="mb-2 text-sm font-medium text-slate-800 dark:text-lx-ink">
              {t('quality.blockOn')}
            </div>
            <div className="flex flex-wrap gap-2">
              {BLOCK_OPTIONS.map((code) => {
                const on = (config.blockPublishOn || []).includes(code);
                return (
                  <label
                    key={code}
                    className={`cursor-pointer rounded-lg border px-2 py-1.5 text-xs font-mono ${
                      on
                        ? 'border-sky-300 dark:border-sky-800/60 bg-sky-50 dark:bg-sky-950/40 text-sky-900 dark:text-sky-200'
                        : 'border-lx-line text-lx-ink-muted'
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="mr-1.5 align-middle"
                      checked={on}
                      onChange={() => {
                        setConfigDirty(true);
                        setConfig((c) => {
                          if (!c) return c;
                          const set = new Set(c.blockPublishOn || []);
                          if (set.has(code)) set.delete(code);
                          else set.add(code);
                          return { ...c, blockPublishOn: [...set] };
                        });
                      }}
                    />
                    {code}
                  </label>
                );
              })}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm text-slate-700 dark:text-slate-200">
              {t('quality.reviewMode')}
              <select
                className="mt-1 block w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
                value={config.review?.mode || 'off'}
                onChange={(e) => {
                  setConfigDirty(true);
                  setConfig((c) =>
                    c
                      ? {
                          ...c,
                          review: { ...c.review, mode: e.target.value },
                        }
                      : c,
                  );
                }}
              >
                {REVIEW_MODES.map((m) => (
                  <option key={m} value={m}>
                    {t(`quality.reviewModeOpt.${m}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm text-slate-700 dark:text-slate-200">
              {t('quality.selectedLangs')}
              <input
                className="mt-1 block w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 font-mono text-sm"
                value={(config.review?.languages || []).join(', ')}
                onChange={(e) => {
                  setConfigDirty(true);
                  const languages = e.target.value
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean);
                  setConfig((c) => (c ? { ...c, review: { ...c.review, languages } } : c));
                }}
                placeholder={t('quality.langsPlaceholder')}
              />
            </label>
            <label className="text-sm text-slate-700 dark:text-slate-200">
              {t('quality.aiGenerated')}
              <select
                className="mt-1 block w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
                value={config.review?.aiGenerated || 'required'}
                onChange={(e) => {
                  setConfigDirty(true);
                  setConfig((c) =>
                    c ? { ...c, review: { ...c.review, aiGenerated: e.target.value } } : c,
                  );
                }}
              >
                <option value="required">{t('quality.reqOpt.required')}</option>
                <option value="optional">{t('quality.reqOpt.optional')}</option>
                <option value="off">{t('quality.reqOpt.off')}</option>
              </select>
            </label>
            <label className="text-sm text-slate-700 dark:text-slate-200">
              {t('quality.humanEdited')}
              <select
                className="mt-1 block w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
                value={config.review?.humanEdited || 'optional'}
                onChange={(e) => {
                  setConfigDirty(true);
                  setConfig((c) =>
                    c ? { ...c, review: { ...c.review, humanEdited: e.target.value } } : c,
                  );
                }}
              >
                <option value="required">{t('quality.reqOpt.required')}</option>
                <option value="optional">{t('quality.reqOpt.optional')}</option>
                <option value="off">{t('quality.reqOpt.off')}</option>
              </select>
            </label>
          </div>

          <button
            type="button"
            disabled={busy || !configDirty}
            onClick={() => void saveConfig()}
            className="rounded-lg bg-lx-accent px-4 py-2 text-sm font-medium text-lx-accent-ink disabled:opacity-40"
          >
            {t('quality.savePolicy')}
          </button>
        </section>
      )}
    </section>
  );
}
