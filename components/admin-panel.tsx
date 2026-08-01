'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslation } from 'react-i18next';

type Overview = {
  admin: { id: string; email: string };
  stats: {
    usersTotal: number;
    usersDisabled: number;
    orgsTotal: number;
    projectsTotal: number;
    keysTotal: number;
    translationsTotal: number;
    logins7: number;
    logins30: number;
    aiRuns30: number;
    aiKeysTranslated30: number;
    cdnHits30: number;
    publish30: number;
  };
  cdnByDay: { day: string; hits: number }[];
  auditLogs: {
    id: string;
    action: string;
    actorUserId: string | null;
    actorEmail: string | null;
    targetUserId: string | null;
    targetEmail: string | null;
    targetName: string | null;
    ip: string | null;
    userAgent: string | null;
    meta: Record<string, unknown> | null;
    createdAt: string;
  }[];
  users: {
    id: string;
    email: string;
    name: string | null;
    isPlatformAdmin: boolean;
    disabled: boolean;
    lastLoginAt: string | null;
    createdAt: string;
    providers: string[];
    loginCount: number;
    orgs: { id: string; name: string; plan: string; role: string }[];
  }[];
  organizations: {
    id: string;
    name: string;
    slug: string;
    plan: string;
    subscriptionStatus: string | null;
    createdAt: string;
    _count: { projects: number; memberships: number };
  }[];
};

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4">
      <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">{label}</p>
      <p className="text-2xl font-bold text-slate-900 mt-1">{value}</p>
    </div>
  );
}

export function AdminPanel({
  initialData = null,
  initialError = null,
}: {
  initialData?: Overview | null;
  initialError?: string | null;
}) {
  const { t } = useTranslation();
  const [data, setData] = useState<Overview | null>(initialData);
  const [error, setError] = useState(initialError || '');
  const [busy, setBusy] = useState<string | null>(null);
  const [tab, setTab] = useState<'stats' | 'users' | 'orgs' | 'audit' | 'ai'>('stats');
  const [aiPricing, setAiPricing] = useState<{
    model: string;
    baseUrl: string;
    inputUsdPerMTok: number;
    outputUsdPerMTok: number;
    maxKeysPerRequest: number;
    charBudgetPerRequest: number;
    enabled: boolean;
    apiKeyConfigured?: boolean;
    apiKeyMasked?: string;
  } | null>(null);
  const [aiApiKeyDraft, setAiApiKeyDraft] = useState('');
  const [aiMsg, setAiMsg] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [createUserEmail, setCreateUserEmail] = useState('');
  const [createUserPassword, setCreateUserPassword] = useState('');
  const [createUserName, setCreateUserName] = useState('');
  const [createUserAdmin, setCreateUserAdmin] = useState(false);
  const [createUserMsg, setCreateUserMsg] = useState('');
  const [createUserBusy, setCreateUserBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; email: string } | null>(null);
  const [deleteEmail, setDeleteEmail] = useState('');
  const [deleteError, setDeleteError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await fetch('/api/admin/overview', { credentials: 'same-origin' });
      const body = (await res.json().catch(() => ({}))) as Overview & {
        error?: string;
        detail?: string;
      };
      if (res.status === 403) {
        setError(
          body.error ||
            t('admin.error.forbidden', { defaultValue: 'Forbidden — platform admin only' }),
        );
        return;
      }
      if (!res.ok) {
        setError(
          [
            body.error ||
              t('admin.error.loadFailed', { defaultValue: 'Failed to load admin data' }),
            body.detail,
          ]
            .filter(Boolean)
            .join(': '),
        );
        return;
      }
      setData(body);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : t('admin.error.loadFailed', { defaultValue: 'Failed to load admin data' }),
      );
    }
  }, []);

  useEffect(() => {
    // Already hydrated from server — only refetch on demand (actions call load)
    if (initialData) return;
    void load();
  }, [load, initialData]);

  async function act(userId: string, action: string, extra?: { confirmEmail?: string }) {
    setBusy(`${userId}:${action}`);
    try {
      const res = await fetch('/api/admin/overview', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, action, ...extra }),
      });
      const body = await res.json();
      if (!res.ok)
        throw new Error(
          body.error || t('admin.error.actionFailed', { defaultValue: 'Action failed' }),
        );
      await load();
      if (action === 'remove') {
        setDeleteTarget(null);
        setDeleteEmail('');
        setDeleteError('');
      }
    } catch (e) {
      const msg =
        e instanceof Error
          ? e.message
          : t('admin.error.actionFailed', { defaultValue: 'Action failed' });
      if (action === 'remove') setDeleteError(msg);
      else setError(msg);
    } finally {
      setBusy(null);
    }
  }

  async function confirmAdminDelete() {
    if (!deleteTarget) return;
    const ok = deleteEmail.trim().toLowerCase() === deleteTarget.email.trim().toLowerCase();
    if (!ok) {
      setDeleteError(
        t('admin.delete.emailMismatch', {
          defaultValue: 'Email does not match the target account',
        }),
      );
      return;
    }
    await act(deleteTarget.id, 'remove', { confirmEmail: deleteEmail });
  }

  if (error && !data) {
    return (
      <div className="p-4 sm:p-6 lg:p-8">
        <p className="mb-4 text-red-600">{error}</p>
        <Link href="/dashboard" className="text-sm text-sky-600">
          ← Dashboard
        </Link>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="p-4 text-slate-500 sm:p-6 lg:p-8">
        {t('admin.loading', { defaultValue: 'Loading admin…' })}
      </div>
    );
  }

  const s = data.stats;

  async function loadAiPricing() {
    setAiMsg('');
    try {
      const res = await fetch('/api/admin/ai-pricing', { credentials: 'same-origin' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      setAiPricing(body.pricing);
    } catch (e) {
      setAiMsg(e instanceof Error ? e.message : 'Failed to load AI pricing');
    }
  }

  async function saveAiPricing() {
    if (!aiPricing) return;
    setAiBusy(true);
    setAiMsg('');
    try {
      const res = await fetch('/api/admin/ai-pricing', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...aiPricing,
          ...(aiApiKeyDraft.trim() ? { apiKey: aiApiKeyDraft.trim() } : {}),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      setAiPricing(body.pricing);
      setAiApiKeyDraft('');
      setAiMsg(
        t('admin.ai.saved', {
          defaultValue: 'AI pricing saved — used for cost estimates and request gating.',
        }),
      );
    } catch (e) {
      setAiMsg(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setAiBusy(false);
    }
  }

  async function createLocalUser() {
    setCreateUserBusy(true);
    setCreateUserMsg('');
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: createUserEmail,
          password: createUserPassword,
          name: createUserName || undefined,
          makePlatformAdmin: createUserAdmin,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || body.message || `HTTP ${res.status}`);
      setCreateUserMsg(
        t('admin.users.created', {
          defaultValue: 'Created {{email}}',
          email: body.user?.email || createUserEmail,
        }),
      );
      setCreateUserEmail('');
      setCreateUserPassword('');
      setCreateUserName('');
      setCreateUserAdmin(false);
      await load();
    } catch (e) {
      setCreateUserMsg(e instanceof Error ? e.message : 'Create failed');
    } finally {
      setCreateUserBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl p-4 sm:p-6 lg:p-8">
      <div className="mb-6">
        <Link href="/dashboard" className="text-sm text-sky-600">
          ← {t('admin.backToDashboard', { defaultValue: 'Dashboard' })}
        </Link>
        <h1 className="mt-2 text-2xl font-bold text-slate-900 sm:text-3xl">
          {t('admin.title', { defaultValue: 'Platform admin' })}
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          {t('admin.header.signedInAs', {
            defaultValue: 'Signed in as {{email}} · root operator',
            email: data.admin.email,
          })}
        </p>
      </div>

      {error && <p className="mb-4 text-sm text-red-600">{error}</p>}

      <div className="-mx-1 mb-6 flex gap-1 overflow-x-auto border-b border-slate-200 px-1 sm:gap-2">
        {(
          [
            ['stats', t('admin.tabs.overview', { defaultValue: 'Overview' })],
            ['users', t('admin.tabs.accounts', { defaultValue: 'Accounts' })],
            ['orgs', t('admin.tabs.organizations', { defaultValue: 'Organizations' })],
            ['audit', t('admin.tabs.audit', { defaultValue: 'Audit log' })],
            ['ai', t('admin.tabs.ai', { defaultValue: 'AI pricing' })],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setTab(id);
              if (id === 'ai') void loadAiPricing();
            }}
            className={`-mb-px shrink-0 px-3 py-2 text-sm font-medium border-b-2 sm:px-4 ${
              tab === id
                ? 'border-sky-600 text-sky-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'stats' && (
        <div className="space-y-8">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4 sm:gap-4">
            <Stat label={t('admin.stat.users', { defaultValue: 'Users' })} value={s.usersTotal} />
            <Stat
              label={t('admin.stat.disabled', { defaultValue: 'Disabled' })}
              value={s.usersDisabled}
            />
            <Stat
              label={t('admin.stat.orgs', { defaultValue: 'Organizations' })}
              value={s.orgsTotal}
            />
            <Stat
              label={t('admin.stat.projects', { defaultValue: 'Projects' })}
              value={s.projectsTotal}
            />
            <Stat
              label={t('admin.stat.keys', { defaultValue: 'Keys' })}
              value={s.keysTotal.toLocaleString()}
            />
            <Stat
              label={t('admin.stat.translations', { defaultValue: 'Translations' })}
              value={s.translationsTotal.toLocaleString()}
            />
            <Stat
              label={t('admin.stat.logins7', { defaultValue: 'Logins (7d)' })}
              value={s.logins7}
            />
            <Stat
              label={t('admin.stat.logins30', { defaultValue: 'Logins (30d)' })}
              value={s.logins30}
            />
            <Stat
              label={t('admin.stat.cdnHits30', { defaultValue: 'CDN hits (30d)' })}
              value={s.cdnHits30.toLocaleString()}
            />
            <Stat
              label={t('admin.stat.aiRuns30', { defaultValue: 'AI runs (30d)' })}
              value={s.aiRuns30}
            />
            <Stat
              label={t('admin.stat.aiKeysTranslated30', {
                defaultValue: 'AI keys translated (30d)',
              })}
              value={s.aiKeysTranslated30}
            />
            <Stat
              label={t('admin.stat.publishes30', { defaultValue: 'Publishes (30d)' })}
              value={s.publish30}
            />
          </div>

          <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
            <h2 className="mb-3 font-semibold text-slate-900">
              {t('admin.cdn.title', { defaultValue: 'CDN downloads (14 days)' })}
            </h2>
            {data.cdnByDay.length === 0 ? (
              <p className="text-sm text-slate-500">
                {t('admin.cdn.empty', { defaultValue: 'No CDN traffic yet.' })}
              </p>
            ) : (
              <div className="space-y-2">
                {data.cdnByDay.map((d) => {
                  const max = Math.max(...data.cdnByDay.map((x) => x.hits), 1);
                  const pct = Math.round((d.hits / max) * 100);
                  return (
                    <div key={d.day} className="flex items-center gap-3 text-sm">
                      <span className="w-24 shrink-0 font-mono text-xs text-slate-500">
                        {d.day}
                      </span>
                      <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full bg-sky-500" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="w-16 shrink-0 text-right font-medium">{d.hits}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'users' && (
        <>
          <div className="mb-4 rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="text-sm font-semibold text-slate-900">
              {t('admin.users.createTitle', { defaultValue: 'Create local account' })}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              {t('admin.users.createHelp', {
                defaultValue:
                  'Self-host without OIDC: create email/password users. They get Pro features by default.',
              })}
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <input
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="Email"
                value={createUserEmail}
                onChange={(e) => setCreateUserEmail(e.target.value)}
              />
              <input
                type="password"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="Password (min 8)"
                value={createUserPassword}
                onChange={(e) => setCreateUserPassword(e.target.value)}
              />
              <input
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="Name (optional)"
                value={createUserName}
                onChange={(e) => setCreateUserName(e.target.value)}
              />
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={createUserAdmin}
                  onChange={(e) => setCreateUserAdmin(e.target.checked)}
                />
                {t('admin.users.makeAdmin', { defaultValue: 'Platform admin' })}
              </label>
            </div>
            <button
              type="button"
              disabled={createUserBusy || !createUserEmail || createUserPassword.length < 8}
              onClick={() => void createLocalUser()}
              className="mt-3 rounded-lg bg-sky-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40"
            >
              {createUserBusy
                ? t('admin.users.creating', { defaultValue: 'Creating…' })
                : t('admin.users.create', { defaultValue: 'Create user' })}
            </button>
            {createUserMsg && <p className="mt-2 text-sm text-slate-600">{createUserMsg}</p>}
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[40rem] text-sm">
              <thead className="bg-slate-50 text-left text-slate-600">
                <tr>
                  <th className="px-3 py-3 font-medium sm:px-4">
                    {t('admin.users.col.user', { defaultValue: 'User' })}
                  </th>
                  <th className="px-3 py-3 font-medium sm:px-4">
                    {t('admin.users.col.providers', { defaultValue: 'Providers' })}
                  </th>
                  <th className="px-3 py-3 font-medium sm:px-4">
                    {t('admin.users.col.orgs', { defaultValue: 'Orgs' })}
                  </th>
                  <th className="px-3 py-3 font-medium sm:px-4">
                    {t('admin.users.col.logins', { defaultValue: 'Logins' })}
                  </th>
                  <th className="px-3 py-3 font-medium sm:px-4">
                    {t('admin.users.col.status', { defaultValue: 'Status' })}
                  </th>
                  <th className="px-3 py-3 font-medium sm:px-4">
                    {t('admin.users.col.actions', { defaultValue: 'Actions' })}
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.users.map((u) => (
                  <tr key={u.id} className="align-top border-t border-slate-100">
                    <td className="px-3 py-3 sm:px-4">
                      <div className="font-medium text-slate-900">{u.name || '—'}</div>
                      <div className="break-all text-xs text-slate-500">{u.email}</div>
                      {u.isPlatformAdmin && (
                        <span className="mt-1 inline-block rounded bg-violet-100 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-violet-700">
                          {t('admin.users.platformAdmin', { defaultValue: 'platform admin' })}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-xs sm:px-4">{u.providers.join(', ') || '—'}</td>
                    <td className="px-3 py-3 text-xs sm:px-4">
                      {u.orgs.map((o) => (
                        <div key={o.id}>
                          {o.name} <span className="text-slate-400">({o.plan})</span>
                        </div>
                      ))}
                    </td>
                    <td className="px-3 py-3 sm:px-4">
                      <div>{u.loginCount}</div>
                      <div className="text-xs text-slate-400">
                        {u.lastLoginAt
                          ? new Date(u.lastLoginAt).toLocaleString()
                          : t('admin.users.never', { defaultValue: 'never' })}
                      </div>
                    </td>
                    <td className="px-3 py-3 sm:px-4">
                      {u.disabled ? (
                        <span className="font-medium text-red-600">
                          {t('admin.users.disabled', { defaultValue: 'Disabled' })}
                        </span>
                      ) : (
                        <span className="text-emerald-600">
                          {t('admin.users.active', { defaultValue: 'Active' })}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 sm:px-4">
                      <div className="flex flex-wrap gap-1">
                        {u.disabled ? (
                          <button
                            type="button"
                            disabled={busy !== null}
                            onClick={() => void act(u.id, 'enable')}
                            className="rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs text-emerald-700"
                          >
                            {t('admin.users.enable', { defaultValue: 'Enable' })}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy !== null || u.id === data.admin.id}
                            onClick={() => void act(u.id, 'disable')}
                            className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-xs text-amber-800 disabled:opacity-40"
                          >
                            {t('admin.users.disable', { defaultValue: 'Disable' })}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy !== null || u.id === data.admin.id}
                          onClick={() => {
                            setDeleteTarget({ id: u.id, email: u.email });
                            setDeleteEmail('');
                            setDeleteError('');
                          }}
                          className="rounded border border-red-200 bg-red-50 px-2 py-1 text-xs text-red-700 disabled:opacity-40"
                        >
                          {t('admin.users.remove', { defaultValue: 'Remove' })}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === 'orgs' && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[36rem] text-sm">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th className="px-3 py-3 font-medium sm:px-4">
                  {t('admin.orgs.col.org', { defaultValue: 'Organization' })}
                </th>
                <th className="px-3 py-3 font-medium sm:px-4">
                  {t('admin.orgs.col.plan', { defaultValue: 'Plan' })}
                </th>
                <th className="px-3 py-3 font-medium sm:px-4">
                  {t('admin.orgs.col.projects', { defaultValue: 'Projects' })}
                </th>
                <th className="px-3 py-3 font-medium sm:px-4">
                  {t('admin.orgs.col.members', { defaultValue: 'Members' })}
                </th>
                <th className="px-3 py-3 font-medium sm:px-4">
                  {t('admin.orgs.col.created', { defaultValue: 'Created' })}
                </th>
              </tr>
            </thead>
            <tbody>
              {data.organizations.map((o) => (
                <tr key={o.id} className="border-t border-slate-100">
                  <td className="px-3 py-3 sm:px-4">
                    <div className="font-medium">{o.name}</div>
                    <div className="font-mono text-xs text-slate-400">{o.slug}</div>
                  </td>
                  <td className="px-3 py-3 capitalize sm:px-4">
                    {o.plan}
                    {o.subscriptionStatus ? (
                      <span className="block text-xs text-slate-400">{o.subscriptionStatus}</span>
                    ) : null}
                  </td>
                  <td className="px-3 py-3 sm:px-4">{o._count.projects}</td>
                  <td className="px-3 py-3 sm:px-4">{o._count.memberships}</td>
                  <td className="px-3 py-3 text-xs text-slate-500 sm:px-4">
                    {new Date(o.createdAt).toLocaleDateString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'ai' && (
        <div className="max-w-xl space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {t('admin.ai.title', { defaultValue: 'AI Gateway pricing' })}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {t('admin.ai.help', {
                defaultValue:
                  'Token rates depend on the underlying model. These prices drive cost estimates, usage ledger cents, and whether user translate requests are allowed under plan monthly AI budgets.',
              })}
            </p>
          </div>
          {aiPricing && (
            <div className="space-y-3">
              <label className="block text-sm">
                <span className="font-medium text-slate-700">
                  {t('admin.ai.model', { defaultValue: 'Model id' })}
                </span>
                <input
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  value={aiPricing.model}
                  onChange={(e) => setAiPricing({ ...aiPricing, model: e.target.value })}
                  placeholder="gpt-4.1-nano"
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-slate-700">
                  {t('admin.ai.baseUrl', {
                    defaultValue: 'OpenAI-compatible base URL',
                  })}
                </span>
                <input
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  value={aiPricing.baseUrl}
                  onChange={(e) => setAiPricing({ ...aiPricing, baseUrl: e.target.value })}
                  placeholder="https://api.openai.com/v1"
                />
                <span className="mt-1 block text-xs text-slate-400">
                  {t('admin.ai.baseUrlHint', {
                    defaultValue:
                      'Must be OpenAI REST-compatible (/v1). Works with OpenAI, Azure OpenAI (compatible), Vercel AI Gateway, etc.',
                  })}
                </span>
              </label>
              <label className="block text-sm">
                <span className="font-medium text-slate-700">
                  {t('admin.ai.apiKey', { defaultValue: 'API key (BYOK)' })}
                </span>
                <input
                  type="password"
                  autoComplete="off"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  value={aiApiKeyDraft}
                  onChange={(e) => setAiApiKeyDraft(e.target.value)}
                  placeholder={
                    aiPricing.apiKeyConfigured
                      ? aiPricing.apiKeyMasked || '•••• stored — paste to replace'
                      : 'sk-…'
                  }
                />
                <span className="mt-1 block text-xs text-slate-400">
                  {aiPricing.apiKeyConfigured
                    ? t('admin.ai.apiKeyStored', {
                        defaultValue: 'A key is stored (encrypted). Leave blank to keep it.',
                      })
                    : t('admin.ai.apiKeyEnv', {
                        defaultValue:
                          'No BYOK key yet — falls back to OPENAI_API_KEY / AI_GATEWAY_API_KEY env if set.',
                      })}
                </span>
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-sm">
                  <span className="font-medium text-slate-700">
                    {t('admin.ai.inputRate', { defaultValue: 'Input $ / 1M tokens' })}
                  </span>
                  <input
                    type="number"
                    step="0.001"
                    min={0}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                    value={aiPricing.inputUsdPerMTok}
                    onChange={(e) =>
                      setAiPricing({ ...aiPricing, inputUsdPerMTok: Number(e.target.value) })
                    }
                  />
                </label>
                <label className="block text-sm">
                  <span className="font-medium text-slate-700">
                    {t('admin.ai.outputRate', { defaultValue: 'Output $ / 1M tokens' })}
                  </span>
                  <input
                    type="number"
                    step="0.001"
                    min={0}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                    value={aiPricing.outputUsdPerMTok}
                    onChange={(e) =>
                      setAiPricing({ ...aiPricing, outputUsdPerMTok: Number(e.target.value) })
                    }
                  />
                </label>
                <label className="block text-sm">
                  <span className="font-medium text-slate-700">
                    {t('admin.ai.maxKeys', { defaultValue: 'Max keys / request' })}
                  </span>
                  <input
                    type="number"
                    min={1}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                    value={aiPricing.maxKeysPerRequest}
                    onChange={(e) =>
                      setAiPricing({ ...aiPricing, maxKeysPerRequest: Number(e.target.value) })
                    }
                  />
                </label>
                <label className="block text-sm">
                  <span className="font-medium text-slate-700">
                    {t('admin.ai.charBudget', { defaultValue: 'Char budget / request' })}
                  </span>
                  <input
                    type="number"
                    min={1000}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                    value={aiPricing.charBudgetPerRequest}
                    onChange={(e) =>
                      setAiPricing({
                        ...aiPricing,
                        charBudgetPerRequest: Number(e.target.value),
                      })
                    }
                  />
                </label>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={aiPricing.enabled}
                  onChange={(e) => setAiPricing({ ...aiPricing, enabled: e.target.checked })}
                />
                <span>
                  {t('admin.ai.enabled', {
                    defaultValue: 'AI translate enabled platform-wide',
                  })}
                </span>
              </label>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={aiBusy}
                  onClick={() => void saveAiPricing()}
                  className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
                >
                  {aiBusy
                    ? t('admin.ai.saving', { defaultValue: 'Saving…' })
                    : t('admin.ai.save', { defaultValue: 'Save pricing' })}
                </button>
                <button
                  type="button"
                  disabled={aiBusy}
                  onClick={() => void loadAiPricing()}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-600"
                >
                  {t('admin.ai.reload', { defaultValue: 'Reload' })}
                </button>
              </div>
              {aiMsg && <p className="text-sm text-slate-600">{aiMsg}</p>}
              <p className="text-xs text-slate-400">
                {t('admin.ai.note', {
                  defaultValue:
                    'Rates feed ledger cents and monthly budget gating for user translate jobs. Match them to your Vercel AI Gateway / model card.',
                })}
              </p>
            </div>
          )}
        </div>
      )}

      {tab === 'audit' && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[44rem] text-sm">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th className="px-3 py-3 font-medium sm:px-4">
                  {t('admin.audit.col.when', { defaultValue: 'When' })}
                </th>
                <th className="px-3 py-3 font-medium sm:px-4">
                  {t('admin.audit.col.action', { defaultValue: 'Action' })}
                </th>
                <th className="px-3 py-3 font-medium sm:px-4">
                  {t('admin.audit.col.actor', { defaultValue: 'Actor' })}
                </th>
                <th className="px-3 py-3 font-medium sm:px-4">
                  {t('admin.audit.col.target', { defaultValue: 'Target' })}
                </th>
                <th className="px-3 py-3 font-medium sm:px-4">
                  {t('admin.audit.col.ipMeta', { defaultValue: 'IP / meta' })}
                </th>
              </tr>
            </thead>
            <tbody>
              {(data.auditLogs || []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    {t('admin.audit.empty', { defaultValue: 'No audit events yet.' })}
                  </td>
                </tr>
              ) : (
                data.auditLogs.map((e) => {
                  const meta = e.meta || {};
                  const provider = typeof meta.provider === 'string' ? meta.provider : null;
                  const deletedOrgs = Array.isArray(meta.deletedOrgs)
                    ? (meta.deletedOrgs as { slug?: string }[])
                        .map((o) => o.slug)
                        .filter(Boolean)
                        .join(', ')
                    : null;
                  return (
                    <tr key={e.id} className="border-t border-slate-100 align-top">
                      <td className="whitespace-nowrap px-3 py-2 text-xs sm:px-4">
                        {new Date(e.createdAt).toLocaleString()}
                      </td>
                      <td className="px-3 py-2 sm:px-4">
                        <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-800">
                          {e.action}
                        </code>
                      </td>
                      <td className="break-all px-3 py-2 text-xs sm:px-4">
                        {e.actorEmail || e.actorUserId || '—'}
                      </td>
                      <td className="break-all px-3 py-2 text-xs sm:px-4">
                        <div>{e.targetEmail || e.targetName || '—'}</div>
                        {e.targetName && e.targetEmail && (
                          <div className="text-slate-400">{e.targetName}</div>
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs text-slate-600 sm:px-4">
                        <div>{e.ip || '—'}</div>
                        {provider && (
                          <div className="text-slate-400">
                            {t('admin.audit.provider', { defaultValue: 'provider' })}: {provider}
                          </div>
                        )}
                        {deletedOrgs && (
                          <div className="text-slate-400">
                            {t('admin.audit.orgsWiped', { defaultValue: 'orgs wiped' })}:{' '}
                            {deletedOrgs}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Double-confirm delete modal (type target email) */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/50 p-4 sm:items-center">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="admin-delete-title"
            className="w-full max-w-md rounded-xl border border-red-200 bg-white p-5 shadow-xl"
          >
            <h2 id="admin-delete-title" className="text-lg font-semibold text-red-800">
              {t('admin.delete.title', { defaultValue: 'Permanently delete user' })}
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              {t('admin.delete.body', {
                defaultValue:
                  'This wipes the account and sole-owned orgs (GDPR hard delete). Type the user\u2019s email to confirm:',
              })}
            </p>
            <p className="mt-2 break-all font-mono text-sm font-medium text-slate-900">
              {deleteTarget.email}
            </p>
            <input
              type="text"
              name={`admin-del-${deleteTarget.id}`}
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              data-1p-ignore
              data-lpignore="true"
              data-form-type="other"
              readOnly
              onFocus={(e) => e.currentTarget.removeAttribute('readonly')}
              placeholder={t('admin.delete.placeholder', { defaultValue: 'Type email to confirm' })}
              value={deleteEmail}
              onChange={(e) => setDeleteEmail(e.target.value)}
              className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm outline-none focus:border-red-400 focus:ring-2 focus:ring-red-200"
            />
            {deleteError && <p className="mt-2 text-sm text-red-600">{deleteError}</p>}
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={
                  busy !== null ||
                  deleteEmail.trim().toLowerCase() !== deleteTarget.email.trim().toLowerCase()
                }
                onClick={() => void confirmAdminDelete()}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-40"
              >
                {busy === `${deleteTarget.id}:remove`
                  ? t('admin.delete.deleting', { defaultValue: 'Deleting…' })
                  : t('admin.delete.confirm', { defaultValue: 'Delete forever' })}
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteEmail('');
                  setDeleteError('');
                }}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-600"
              >
                {t('admin.delete.cancel', { defaultValue: 'Cancel' })}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
