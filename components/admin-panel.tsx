'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';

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
  const [data, setData] = useState<Overview | null>(initialData);
  const [error, setError] = useState(initialError || '');
  const [busy, setBusy] = useState<string | null>(null);
  const [tab, setTab] = useState<'stats' | 'users' | 'orgs' | 'audit'>('stats');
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
        setError(body.error || 'Forbidden — platform admin only');
        return;
      }
      if (!res.ok) {
        setError(
          [body.error || 'Failed to load admin data', body.detail].filter(Boolean).join(': '),
        );
        return;
      }
      setData(body);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load admin data');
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
      if (!res.ok) throw new Error(body.error || 'Action failed');
      await load();
      if (action === 'remove') {
        setDeleteTarget(null);
        setDeleteEmail('');
        setDeleteError('');
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Action failed';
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
      setDeleteError('Email does not match the target account');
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
    return <div className="p-4 text-slate-500 sm:p-6 lg:p-8">Loading admin…</div>;
  }

  const s = data.stats;

  return (
    <div className="mx-auto w-full max-w-6xl p-4 sm:p-6 lg:p-8">
      <div className="mb-6">
        <Link href="/dashboard" className="text-sm text-sky-600">
          ← Dashboard
        </Link>
        <h1 className="mt-2 text-2xl font-bold text-slate-900 sm:text-3xl">Platform admin</h1>
        <p className="mt-1 text-sm text-slate-500">
          Signed in as {data.admin.email} · root operator
        </p>
      </div>

      {error && <p className="mb-4 text-sm text-red-600">{error}</p>}

      <div className="-mx-1 mb-6 flex gap-1 overflow-x-auto border-b border-slate-200 px-1 sm:gap-2">
        {(
          [
            ['stats', 'Overview'],
            ['users', 'Accounts'],
            ['orgs', 'Organizations'],
            ['audit', 'Audit log'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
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
            <Stat label="Users" value={s.usersTotal} />
            <Stat label="Disabled" value={s.usersDisabled} />
            <Stat label="Organizations" value={s.orgsTotal} />
            <Stat label="Projects" value={s.projectsTotal} />
            <Stat label="Keys" value={s.keysTotal.toLocaleString()} />
            <Stat label="Translations" value={s.translationsTotal.toLocaleString()} />
            <Stat label="Logins (7d)" value={s.logins7} />
            <Stat label="Logins (30d)" value={s.logins30} />
            <Stat label="CDN hits (30d)" value={s.cdnHits30.toLocaleString()} />
            <Stat label="AI runs (30d)" value={s.aiRuns30} />
            <Stat label="AI keys translated (30d)" value={s.aiKeysTranslated30} />
            <Stat label="Publishes (30d)" value={s.publish30} />
          </div>

          <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
            <h2 className="mb-3 font-semibold text-slate-900">CDN downloads (14 days)</h2>
            {data.cdnByDay.length === 0 ? (
              <p className="text-sm text-slate-500">No CDN traffic yet.</p>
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
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[40rem] text-sm">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th className="px-3 py-3 font-medium sm:px-4">User</th>
                <th className="px-3 py-3 font-medium sm:px-4">Providers</th>
                <th className="px-3 py-3 font-medium sm:px-4">Orgs</th>
                <th className="px-3 py-3 font-medium sm:px-4">Logins</th>
                <th className="px-3 py-3 font-medium sm:px-4">Status</th>
                <th className="px-3 py-3 font-medium sm:px-4">Actions</th>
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
                        platform admin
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
                      {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : 'never'}
                    </div>
                  </td>
                  <td className="px-3 py-3 sm:px-4">
                    {u.disabled ? (
                      <span className="font-medium text-red-600">Disabled</span>
                    ) : (
                      <span className="text-emerald-600">Active</span>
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
                          Enable
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy !== null || u.id === data.admin.id}
                          onClick={() => void act(u.id, 'disable')}
                          className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-xs text-amber-800 disabled:opacity-40"
                        >
                          Disable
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
                        Remove
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'orgs' && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[36rem] text-sm">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th className="px-3 py-3 font-medium sm:px-4">Organization</th>
                <th className="px-3 py-3 font-medium sm:px-4">Plan</th>
                <th className="px-3 py-3 font-medium sm:px-4">Projects</th>
                <th className="px-3 py-3 font-medium sm:px-4">Members</th>
                <th className="px-3 py-3 font-medium sm:px-4">Created</th>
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

      {tab === 'audit' && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[44rem] text-sm">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th className="px-3 py-3 font-medium sm:px-4">When</th>
                <th className="px-3 py-3 font-medium sm:px-4">Action</th>
                <th className="px-3 py-3 font-medium sm:px-4">Actor</th>
                <th className="px-3 py-3 font-medium sm:px-4">Target</th>
                <th className="px-3 py-3 font-medium sm:px-4">IP / meta</th>
              </tr>
            </thead>
            <tbody>
              {(data.auditLogs || []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    No audit events yet.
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
                        {provider && <div className="text-slate-400">provider: {provider}</div>}
                        {deletedOrgs && (
                          <div className="text-slate-400">orgs wiped: {deletedOrgs}</div>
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
              Permanently delete user
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              This wipes the account and sole-owned orgs (GDPR hard delete). Type the user&apos;s
              email to confirm:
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
              placeholder="Type email to confirm"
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
                {busy === `${deleteTarget.id}:remove` ? 'Deleting…' : 'Delete forever'}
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
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
