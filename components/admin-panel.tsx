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
  recentLogins: {
    id: string;
    email: string | null;
    provider: string | null;
    ip: string | null;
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

export function AdminPanel() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [tab, setTab] = useState<'stats' | 'users' | 'orgs' | 'logins'>('stats');

  const load = useCallback(async () => {
    setError('');
    const res = await fetch('/api/admin/overview');
    if (res.status === 403) {
      setError('Forbidden — platform admin only');
      return;
    }
    if (!res.ok) {
      setError('Failed to load admin data');
      return;
    }
    setData(await res.json());
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(userId: string, action: string) {
    if (action === 'remove' && !confirm('Permanently delete this user?')) return;
    setBusy(`${userId}:${action}`);
    try {
      const res = await fetch('/api/admin/overview', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, action }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Action failed');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action failed');
    } finally {
      setBusy(null);
    }
  }

  if (error && !data) {
    return (
      <div className="p-8">
        <p className="text-red-600 mb-4">{error}</p>
        <Link href="/dashboard" className="text-sky-600 text-sm">
          ← Dashboard
        </Link>
      </div>
    );
  }

  if (!data) {
    return <div className="p-8 text-slate-500">Loading admin…</div>;
  }

  const s = data.stats;

  return (
    <div className="p-8 max-w-6xl">
      <div className="mb-6">
        <Link href="/dashboard" className="text-sm text-sky-600">
          ← Dashboard
        </Link>
        <h1 className="text-3xl font-bold text-slate-900 mt-2">Platform admin</h1>
        <p className="text-slate-500 text-sm mt-1">
          Signed in as {data.admin.email} · root operator
        </p>
      </div>

      {error && <p className="mb-4 text-sm text-red-600">{error}</p>}

      <div className="flex gap-2 mb-6 border-b border-slate-200">
        {(
          [
            ['stats', 'Overview'],
            ['users', 'Accounts'],
            ['orgs', 'Organizations'],
            ['logins', 'Logins'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px ${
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
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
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

          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="font-semibold text-slate-900 mb-3">CDN downloads (14 days)</h2>
            {data.cdnByDay.length === 0 ? (
              <p className="text-sm text-slate-500">No CDN traffic yet.</p>
            ) : (
              <div className="space-y-2">
                {data.cdnByDay.map((d) => {
                  const max = Math.max(...data.cdnByDay.map((x) => x.hits), 1);
                  const pct = Math.round((d.hits / max) * 100);
                  return (
                    <div key={d.day} className="flex items-center gap-3 text-sm">
                      <span className="w-24 font-mono text-xs text-slate-500">{d.day}</span>
                      <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-sky-500" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="w-16 text-right font-medium">{d.hits}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'users' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th className="px-4 py-3 font-medium">User</th>
                <th className="px-4 py-3 font-medium">Providers</th>
                <th className="px-4 py-3 font-medium">Orgs</th>
                <th className="px-4 py-3 font-medium">Logins</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.users.map((u) => (
                <tr key={u.id} className="border-t border-slate-100 align-top">
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{u.name || '—'}</div>
                    <div className="text-xs text-slate-500">{u.email}</div>
                    {u.isPlatformAdmin && (
                      <span className="inline-block mt-1 text-[10px] uppercase tracking-wide bg-violet-100 text-violet-700 px-1.5 py-0.5 rounded">
                        platform admin
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs">{u.providers.join(', ') || '—'}</td>
                  <td className="px-4 py-3 text-xs">
                    {u.orgs.map((o) => (
                      <div key={o.id}>
                        {o.name} <span className="text-slate-400">({o.plan})</span>
                      </div>
                    ))}
                  </td>
                  <td className="px-4 py-3">
                    <div>{u.loginCount}</div>
                    <div className="text-xs text-slate-400">
                      {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : 'never'}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {u.disabled ? (
                      <span className="text-red-600 font-medium">Disabled</span>
                    ) : (
                      <span className="text-emerald-600">Active</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {u.disabled ? (
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() => void act(u.id, 'enable')}
                          className="text-xs px-2 py-1 rounded bg-emerald-50 text-emerald-700 border border-emerald-200"
                        >
                          Enable
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy !== null || u.id === data.admin.id}
                          onClick={() => void act(u.id, 'disable')}
                          className="text-xs px-2 py-1 rounded bg-amber-50 text-amber-800 border border-amber-200 disabled:opacity-40"
                        >
                          Disable
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy !== null || u.id === data.admin.id}
                        onClick={() => void act(u.id, 'remove')}
                        className="text-xs px-2 py-1 rounded bg-red-50 text-red-700 border border-red-200 disabled:opacity-40"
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
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th className="px-4 py-3 font-medium">Organization</th>
                <th className="px-4 py-3 font-medium">Plan</th>
                <th className="px-4 py-3 font-medium">Projects</th>
                <th className="px-4 py-3 font-medium">Members</th>
                <th className="px-4 py-3 font-medium">Created</th>
              </tr>
            </thead>
            <tbody>
              {data.organizations.map((o) => (
                <tr key={o.id} className="border-t border-slate-100">
                  <td className="px-4 py-3">
                    <div className="font-medium">{o.name}</div>
                    <div className="text-xs font-mono text-slate-400">{o.slug}</div>
                  </td>
                  <td className="px-4 py-3 capitalize">
                    {o.plan}
                    {o.subscriptionStatus ? (
                      <span className="text-xs text-slate-400 block">{o.subscriptionStatus}</span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">{o._count.projects}</td>
                  <td className="px-4 py-3">{o._count.memberships}</td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {new Date(o.createdAt).toLocaleDateString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'logins' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th className="px-4 py-3 font-medium">When</th>
                <th className="px-4 py-3 font-medium">Email</th>
                <th className="px-4 py-3 font-medium">Provider</th>
                <th className="px-4 py-3 font-medium">IP</th>
              </tr>
            </thead>
            <tbody>
              {data.recentLogins.map((l) => (
                <tr key={l.id} className="border-t border-slate-100">
                  <td className="px-4 py-2 text-xs whitespace-nowrap">
                    {new Date(l.createdAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-2">{l.email || '—'}</td>
                  <td className="px-4 py-2 capitalize">{l.provider || '—'}</td>
                  <td className="px-4 py-2 font-mono text-xs">{l.ip || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
