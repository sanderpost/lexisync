'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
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
  const { t } = useTranslation();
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
  const [bulkOrigin, setBulkOrigin] = useState('ai');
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
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Status failed');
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
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Issues failed');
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
      setError(e instanceof Error ? e.message : 'Load more failed');
    } finally {
      setIssuesLoadingMore(false);
    }
  }, [loadIssues, issuesCursor, issuesLoadingMore]);

  const loadConfig = useCallback(async () => {
    const res = await fetch(`/api/quality?projectId=${encodeURIComponent(projectId)}&op=config`);
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Config failed');
    const data = await res.json();
    setConfig(data.qualityConfig);
    setConfigDirty(false);
  }, [projectId]);

  const loadWebhooks = useCallback(async () => {
    const res = await fetch(`/api/quality?projectId=${encodeURIComponent(projectId)}&op=webhooks`);
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Webhooks failed');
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
      flash(null, e instanceof Error ? e.message : 'Load failed');
    } finally {
      setBusy(false);
    }
  }, [sub, loadStatus, loadIssues, loadConfig, loadWebhooks]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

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
      if (!res.ok) throw new Error(data.error || 'Check failed');
      setCheckReport({
        ready: data.ready,
        checked: data.checked,
        blockingCount: data.blockingCount,
        byCode: data.byCode || {},
      });
      flash(
        data.ready
          ? t('quality.checkReady', {
              defaultValue: 'Ready — {{n}} strings checked',
              n: data.checked,
            })
          : t('quality.checkBlocked', {
              defaultValue: 'Not ready — {{n}} blocking issue(s)',
              n: data.blockingCount,
            }),
      );
      await loadStatus();
      if (sub === 'issues') await loadIssues();
    } catch (e) {
      flash(null, e instanceof Error ? e.message : 'Check failed');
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
      if (!res.ok) throw new Error(data.error || 'Diff failed');
      setDiff(data);
    } catch (e) {
      flash(null, e instanceof Error ? e.message : 'Diff failed');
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
      if (!res.ok) throw new Error(data.error || 'Review failed');
      flash(t('quality.reviewOk', { defaultValue: 'Review {{action}} saved', action }));
      await loadIssues();
      await loadStatus();
    } catch (e) {
      flash(null, e instanceof Error ? e.message : 'Review failed');
    } finally {
      setBusy(false);
    }
  }

  async function bulk(action: string) {
    if (
      action === 'delete' &&
      !window.confirm(
        t('quality.bulkDeleteConfirm', { defaultValue: 'Delete matching translations?' }),
      )
    ) {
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
      if (!res.ok) throw new Error(data.error || 'Bulk failed');
      flash(
        t('quality.bulkOk', {
          defaultValue: 'Bulk {{action}}: {{ok}}/{{matched}} ok',
          action,
          ok: data.ok,
          matched: data.matched,
        }),
      );
      await loadStatus();
      await loadIssues();
    } catch (e) {
      flash(null, e instanceof Error ? e.message : 'Bulk failed');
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
      if (!res.ok) throw new Error((await res.json()).error || 'Update failed');
      await loadIssues();
    } catch (e) {
      flash(null, e instanceof Error ? e.message : 'Update failed');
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
      if (!res.ok) throw new Error(data.error || 'Save failed');
      setConfig(data.qualityConfig);
      setConfigDirty(false);
      flash(t('quality.configSaved', { defaultValue: 'Quality policy saved' }));
    } catch (e) {
      flash(null, e instanceof Error ? e.message : 'Save failed');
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
      if (!res.ok) throw new Error(data.error || 'Create failed');
      setLastSecret(data.secret || null);
      setWhUrl('');
      flash(t('quality.webhookCreated', { defaultValue: 'Webhook created — copy the secret now' }));
      await loadWebhooks();
    } catch (e) {
      flash(null, e instanceof Error ? e.message : 'Create failed');
    } finally {
      setBusy(false);
    }
  }

  async function deleteWebhook(id: string) {
    if (
      !window.confirm(t('quality.webhookDeleteConfirm', { defaultValue: 'Delete this webhook?' }))
    )
      return;
    setBusy(true);
    try {
      const res = await fetch('/api/quality', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, op: 'webhook_delete', id }),
      });
      if (!res.ok) throw new Error((await res.json()).error || 'Delete failed');
      await loadWebhooks();
    } catch (e) {
      flash(null, e instanceof Error ? e.message : 'Delete failed');
    } finally {
      setBusy(false);
    }
  }

  const tabs = [
    ['status', t('quality.tab.status', { defaultValue: 'Readiness' })],
    ['issues', t('quality.tab.issues', { defaultValue: 'Issues' })],
    ['diff', t('quality.tab.diff', { defaultValue: 'Diff vs published' })],
    ['policy', t('quality.tab.policy', { defaultValue: 'Policy' })],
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
            {t('quality.title', { defaultValue: 'Quality & review' })}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {t('quality.subtitle', {
              defaultValue:
                'Deterministic checks, review-lite, publication gates, bulk actions, and webhooks.',
            })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void runCheck()}
            className="rounded-lg bg-lx-accent px-3 py-2 text-sm font-medium text-lx-accent-ink disabled:opacity-40"
          >
            {busy
              ? t('quality.running', { defaultValue: 'Running…' })
              : t('quality.runCheck', { defaultValue: 'Run check' })}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runCheck('production')}
            className="rounded-lg border border-slate-300 dark:border-lx-line-strong bg-white dark:bg-lx-surface px-3 py-2 text-sm text-slate-800 dark:text-lx-ink disabled:opacity-40"
          >
            {t('quality.checkProduction', { defaultValue: 'Check as production' })}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void refresh()}
            className="rounded-lg border border-lx-line px-3 py-2 text-sm text-slate-700 dark:text-slate-200"
          >
            {t('quality.refresh', { defaultValue: 'Refresh' })}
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
            {checkReport.ready
              ? t('quality.badgeReady', { defaultValue: 'Localization ready' })
              : t('quality.badgeBlocked', { defaultValue: 'Not ready to publish' })}
          </div>
          <div className="mt-1 text-xs opacity-90">
            {t('quality.checkSummary', {
              defaultValue: '{{checked}} checked · {{blocking}} blocking',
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
                <h3 className="font-semibold text-lx-ink">
                  {t('quality.readinessTitle', { defaultValue: 'Per-language readiness' })}
                </h3>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {status
                    ? t('quality.refLang', {
                        defaultValue: 'Reference: {{lng}} · overall {{ready}}',
                        lng: status.referenceLng,
                        ready: status.ready ? 'ready' : 'not ready',
                      })
                    : t('quality.loading', { defaultValue: 'Loading…' })}
                </p>
              </div>
            </div>
            {!status ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {t('quality.loading', { defaultValue: 'Loading…' })}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[40rem] text-sm">
                  <thead className="text-left text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="pb-2 font-medium">
                        {t('quality.col.lang', { defaultValue: 'Language' })}
                      </th>
                      <th className="pb-2 font-medium">
                        {t('quality.col.filled', { defaultValue: 'Filled' })}
                      </th>
                      <th className="pb-2 font-medium">
                        {t('quality.col.empty', { defaultValue: 'Empty' })}
                      </th>
                      <th className="pb-2 font-medium">
                        {t('quality.col.stale', { defaultValue: 'Stale' })}
                      </th>
                      <th className="pb-2 font-medium">
                        {t('quality.col.errors', { defaultValue: 'Errors' })}
                      </th>
                      <th className="pb-2 font-medium">
                        {t('quality.col.unapproved', { defaultValue: 'Unapproved' })}
                      </th>
                      <th className="pb-2 font-medium">
                        {t('quality.col.ready', { defaultValue: 'Ready' })}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {status.languages.map((l) => (
                      <tr
                        key={l.language}
                        className="border-t border-slate-100 dark:border-lx-line"
                      >
                        <td className="py-2 font-mono text-xs">
                          {l.language}
                          {l.isReference ? (
                            <span className="ml-1 rounded bg-slate-100 dark:bg-lx-surface-subtle px-1 text-[10px] text-lx-ink-muted">
                              ref
                            </span>
                          ) : null}
                        </td>
                        <td className="py-2">
                          {l.filled}/{l.keys}
                        </td>
                        <td className="py-2">{l.empty}</td>
                        <td className="py-2">{l.stale}</td>
                        <td className="py-2">{l.errors}</td>
                        <td className="py-2">{l.unapproved}</td>
                        <td className="py-2">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                              l.ready
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                                : 'bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200'
                            }`}
                          >
                            {l.ready ? 'ready' : 'blocked'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="rounded-xl border border-lx-line bg-white dark:bg-lx-surface p-4 sm:p-6">
            <h3 className="mb-1 font-semibold text-lx-ink">
              {t('quality.bulkTitle', { defaultValue: 'Bulk operations' })}
            </h3>
            <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">
              {t('quality.bulkSub', {
                defaultValue: 'Apply review actions to filtered sets (max 500).',
              })}
            </p>
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-xs text-slate-500 dark:text-slate-400">
                {t('quality.filterLang', { defaultValue: 'Language' })}
                <select
                  className="mt-1 block rounded-lg border border-slate-300 dark:border-lx-line-strong px-2 py-2 text-sm"
                  value={bulkLang}
                  onChange={(e) => setBulkLang(e.target.value)}
                >
                  <option value="">{t('quality.any', { defaultValue: 'Any' })}</option>
                  {langOptions.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-slate-500 dark:text-slate-400">
                {t('quality.filterOrigin', { defaultValue: 'Origin' })}
                <select
                  className="mt-1 block rounded-lg border border-slate-300 dark:border-lx-line-strong px-2 py-2 text-sm"
                  value={bulkOrigin}
                  onChange={(e) => setBulkOrigin(e.target.value)}
                >
                  <option value="">{t('quality.any', { defaultValue: 'Any' })}</option>
                  <option value="ai">ai</option>
                  <option value="human">human</option>
                  <option value="sync">sync</option>
                  <option value="system">system</option>
                  <option value="import">import</option>
                </select>
              </label>
              <button
                type="button"
                disabled={busy}
                onClick={() => void bulk('approve')}
                className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-40"
              >
                {t('quality.bulkApprove', { defaultValue: 'Approve matching' })}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void bulk('reject')}
                className="rounded-lg border border-red-200 dark:border-red-800/60 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-sm text-red-800 dark:text-red-300 disabled:opacity-40"
              >
                {t('quality.bulkReject', { defaultValue: 'Reject matching' })}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void bulk('reopen')}
                className="rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm text-slate-800 dark:text-lx-ink disabled:opacity-40"
              >
                {t('quality.bulkReopen', { defaultValue: 'Reopen matching' })}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* ── Issues ── */}
      {sub === 'issues' && (
        <section className="rounded-xl border border-lx-line bg-white dark:bg-lx-surface p-4 sm:p-6">
          <div className="mb-4 flex flex-wrap items-end gap-3">
            <label className="text-xs text-slate-500 dark:text-slate-400">
              Status
              <select
                className="mt-1 block rounded-lg border border-slate-300 dark:border-lx-line-strong px-2 py-2 text-sm"
                value={issueFilters.status}
                onChange={(e) => setIssueFilters((f) => ({ ...f, status: e.target.value }))}
              >
                <option value="open">open</option>
                <option value="resolved">resolved</option>
                <option value="ignored">ignored</option>
                <option value="all">all</option>
              </select>
            </label>
            <label className="text-xs text-slate-500 dark:text-slate-400">
              Severity
              <select
                className="mt-1 block rounded-lg border border-slate-300 dark:border-lx-line-strong px-2 py-2 text-sm"
                value={issueFilters.severity}
                onChange={(e) => setIssueFilters((f) => ({ ...f, severity: e.target.value }))}
              >
                <option value="">any</option>
                <option value="error">error</option>
                <option value="warning">warning</option>
                <option value="info">info</option>
              </select>
            </label>
            <label className="text-xs text-slate-500 dark:text-slate-400">
              Language
              <select
                className="mt-1 block rounded-lg border border-slate-300 dark:border-lx-line-strong px-2 py-2 text-sm"
                value={issueFilters.language}
                onChange={(e) => setIssueFilters((f) => ({ ...f, language: e.target.value }))}
              >
                <option value="">any</option>
                {langOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-slate-500 dark:text-slate-400">
              Code
              <select
                className="mt-1 block rounded-lg border border-slate-300 dark:border-lx-line-strong px-2 py-2 text-sm"
                value={issueFilters.code}
                onChange={(e) => setIssueFilters((f) => ({ ...f, code: e.target.value }))}
              >
                <option value="">any</option>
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
              {t('quality.applyFilters', { defaultValue: 'Apply filters' })}
            </button>
          </div>

          {!issues.length ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {t('quality.noIssues', { defaultValue: 'No issues match. Run check to refresh.' })}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[48rem] text-sm">
                <thead className="text-left text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="pb-2 font-medium">Sev</th>
                    <th className="pb-2 font-medium">Code</th>
                    <th className="pb-2 font-medium">Key</th>
                    <th className="pb-2 font-medium">Lang</th>
                    <th className="pb-2 font-medium">Message</th>
                    <th className="pb-2 font-medium">Actions</th>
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
                          {i.severity}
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
                                Approve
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
                                Reject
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
                                Resolve
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void setIssueStatus(i.id, 'ignored')}
                                className="rounded border border-lx-line px-2 py-0.5 text-[11px] text-slate-500 dark:text-slate-400"
                              >
                                Ignore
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
                              Reopen issue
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
                {issuesLoadingMore
                  ? t('quality.loading', { defaultValue: 'Loading…' })
                  : t('quality.loadMore', { defaultValue: 'Load more' })}
              </button>
            </div>
          )}
        </section>
      )}

      {/* ── Diff ── */}
      {sub === 'diff' && (
        <section className="rounded-xl border border-lx-line bg-white dark:bg-lx-surface p-4 sm:p-6">
          <h3 className="mb-1 font-semibold text-lx-ink">
            {t('quality.diffTitle', { defaultValue: 'Working copy vs published' })}
          </h3>
          <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">
            {t('quality.diffSub', {
              defaultValue: 'Shows keys added, removed, or changed since a CDN version tag.',
            })}
          </p>
          <div className="mb-4 flex flex-wrap items-end gap-3">
            <label className="text-xs text-slate-500 dark:text-slate-400">
              {t('quality.sinceVersion', { defaultValue: 'Since version' })}
              <input
                className="mt-1 block rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 font-mono text-sm"
                value={diffSince}
                onChange={(e) => setDiffSince(e.target.value)}
                placeholder="production"
              />
            </label>
            <button
              type="button"
              disabled={busy}
              onClick={() => void runDiff()}
              className="rounded-lg bg-lx-accent hover:bg-lx-accent-hover px-4 py-2 text-sm font-medium text-lx-accent-ink disabled:opacity-40"
            >
              {t('quality.runDiff', { defaultValue: 'Diff' })}
            </button>
          </div>
          {diff && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-3 text-sm">
                <span className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1 text-emerald-800 dark:text-emerald-300">
                  +{diff.counts.added} added
                </span>
                <span className="rounded-lg bg-amber-50 dark:bg-amber-950/40 px-3 py-1 text-amber-900 dark:text-amber-200">
                  ~{diff.counts.changed} changed
                </span>
                <span className="rounded-lg bg-red-50 dark:bg-red-950/40 px-3 py-1 text-red-800 dark:text-red-300">
                  −{diff.counts.removed} removed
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
            <h3 className="font-semibold text-lx-ink">
              {t('quality.policyTitle', { defaultValue: 'Publication & review policy' })}
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {t('quality.policySub', {
                defaultValue:
                  'Controls what blocks Publish and when approval is required. Default review mode is off.',
              })}
            </p>
          </div>

          <div>
            <div className="mb-2 text-sm font-medium text-slate-800 dark:text-lx-ink">
              {t('quality.blockOn', { defaultValue: 'Block publish on' })}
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
              {t('quality.reviewMode', { defaultValue: 'Review mode' })}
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
                    {m}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm text-slate-700 dark:text-slate-200">
              {t('quality.selectedLangs', { defaultValue: 'Selected languages (mode=selected)' })}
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
                placeholder="nl, de, fr"
              />
            </label>
            <label className="text-sm text-slate-700 dark:text-slate-200">
              AI-generated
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
                <option value="required">required</option>
                <option value="optional">optional</option>
                <option value="off">off</option>
              </select>
            </label>
            <label className="text-sm text-slate-700 dark:text-slate-200">
              Human-edited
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
                <option value="required">required</option>
                <option value="optional">optional</option>
                <option value="off">off</option>
              </select>
            </label>
          </div>

          <button
            type="button"
            disabled={busy || !configDirty}
            onClick={() => void saveConfig()}
            className="rounded-lg bg-lx-accent px-4 py-2 text-sm font-medium text-lx-accent-ink disabled:opacity-40"
          >
            {t('quality.savePolicy', { defaultValue: 'Save policy' })}
          </button>
        </section>
      )}
    </section>
  );
}
