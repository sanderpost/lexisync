'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

type Role = 'owner' | 'admin' | 'manager' | 'developer' | 'translator' | 'reviewer' | 'viewer';
type Member = {
  userId: string;
  name: string | null;
  email: string;
  role: Role;
  languages: string[];
  lastActiveAt: string | null;
  totpEnabled?: boolean;
};
type Invitation = { id: string; email: string; role: Role; languages: string[]; expiresAt: string };
type Data = {
  me: { userId: string; role: Role };
  canManage: boolean;
  smtp: boolean;
  limit: number | null;
  members: Member[];
  invitations: Invitation[];
};

const ROLES: Role[] = [
  'owner',
  'admin',
  'manager',
  'developer',
  'translator',
  'reviewer',
  'viewer',
];
const SCOPED: Role[] = ['translator', 'reviewer'];

/** 'nl, de' -> ['nl', 'de'] */
const parseLangs = (text: string) =>
  text
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

/** Settings > Members (P2-01): list, invite, change role, remove. */
export function MembersPanel() {
  const { t, i18n } = useTranslation('auth');
  const [data, setData] = useState<Data | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  /** Error code from the server (or 'generic'); shown as members.error.<code>. */
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('viewer');
  const [langs, setLangs] = useState('');
  /** Language text being edited per member (userId -> text). */
  const [langEdits, setLangEdits] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ email: string; url: string; emailed: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState('');
  const [resetting, setResetting] = useState('');

  const load = useCallback(async () => {
    const res = await fetch('/api/org/members', { cache: 'no-store' }).catch(() => null);
    if (!res?.ok) return setLoadFailed(true);
    setData((await res.json()) as Data);
    setLoadFailed(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const errorText = (code: string) =>
    i18n.exists('members.error.' + code, { ns: 'auth' })
      ? t('members.error.' + code)
      : t('members.error.generic');

  /** Run a request; on failure show its error code, on success reload the list. */
  async function call(url: string, init: RequestInit): Promise<Response | null> {
    setError('');
    setBusy(true);
    const res = await fetch(url, {
      ...init,
      headers: { 'Content-Type': 'application/json' },
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const body = res ? ((await res.json().catch(() => ({}))) as { error?: string }) : {};
      setError(body.error || 'generic');
      return null;
    }
    return res;
  }

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    setSent(null);
    setCopied(false);
    const res = await call('/api/org/members/invitations', {
      method: 'POST',
      body: JSON.stringify({
        email,
        role,
        ...(SCOPED.includes(role) ? { languages: parseLangs(langs) } : {}),
      }),
    });
    if (!res) return;
    const body = (await res.json()) as {
      url: string;
      emailed: boolean;
      invitation: { email: string };
    };
    setSent({ email: body.invitation.email, url: body.url, emailed: body.emailed });
    setEmail('');
    setLangs('');
    await load();
  }

  async function changeRole(userId: string, next: string) {
    await call('/api/org/members/' + encodeURIComponent(userId), {
      method: 'PATCH',
      body: JSON.stringify({ role: next }),
    });
    // Reload either way: after a refused change the select shows the real role again.
    await load();
  }

  async function saveLanguages(userId: string, memberRole: Role, text: string) {
    await call('/api/org/members/' + encodeURIComponent(userId), {
      method: 'PATCH',
      body: JSON.stringify({ role: memberRole, languages: parseLangs(text) }),
    });
    setLangEdits(({ [userId]: _drop, ...rest }) => rest);
    await load();
  }

  async function resetTotp(userId: string) {
    setResetting('');
    if (
      await call('/api/org/members/' + encodeURIComponent(userId) + '/totp', { method: 'POST' })
    ) {
      await load();
    }
  }

  async function remove(userId: string) {
    setConfirming('');
    if (await call('/api/org/members/' + encodeURIComponent(userId), { method: 'DELETE' })) {
      await load();
    }
  }

  async function revoke(id: string) {
    if (
      await call('/api/org/members/invitations/' + encodeURIComponent(id), { method: 'DELETE' })
    ) {
      await load();
    }
  }

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const fmt = (iso: string, withTime = false) =>
    new Intl.DateTimeFormat(i18n.language || 'en', {
      dateStyle: 'medium',
      ...(withTime ? { timeStyle: 'short' } : {}),
    }).format(new Date(iso));

  /** Roles this actor may hand out: admins never grant owner. */
  const grantable = (actor: Role) => ROLES.filter((r) => actor === 'owner' || r !== 'owner');
  const mayTouch = (actor: Role, target: Role) =>
    actor === 'owner' || (actor === 'admin' && target !== 'owner');
  const ownerCount = data ? data.members.filter((m) => m.role === 'owner').length : 0;

  return (
    <section
      aria-labelledby="members-title"
      data-testid="members-panel"
      className="mb-6 rounded-xl border border-lx-line bg-white dark:bg-lx-surface p-4 shadow-sm sm:p-6"
    >
      <h2 id="members-title" className="mb-1 font-semibold text-lx-ink">
        {t('members.title')}
      </h2>
      <p className="mb-4 text-sm text-slate-600 dark:text-slate-300">{t('members.intro')}</p>

      {loadFailed && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">
          {t('members.loadFailed')}
        </p>
      )}
      {error && (
        <p
          role="alert"
          data-testid="members-error"
          className="mb-3 text-sm text-red-700 dark:text-red-300"
        >
          {errorText(error)}
        </p>
      )}

      {data && (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm" data-testid="members-table">
              <thead>
                <tr className="border-b border-lx-line text-slate-600 dark:text-slate-300">
                  <th scope="col" className="py-2 pr-3 font-medium">
                    {t('members.name')}
                  </th>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    {t('members.email')}
                  </th>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    {t('members.role')}
                  </th>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    {t('members.languages')}
                  </th>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    {t('members.lastActive')}
                  </th>
                  <th scope="col" className="py-2 font-medium">
                    <span className="sr-only">{t('members.actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.members.map((m) => {
                  const label = m.name || m.email;
                  const editable = data.canManage && mayTouch(data.me.role, m.role);
                  // lib/members.ts refuses to remove or demote the last owner; mirror that here.
                  const soleOwner = m.role === 'owner' && ownerCount === 1;
                  return (
                    <tr key={m.userId} data-testid="member-row" className="border-b border-lx-line">
                      <td className="py-2 pr-3 font-medium text-lx-ink">
                        {label}{' '}
                        {m.userId === data.me.userId && (
                          <span className="font-normal text-slate-600 dark:text-slate-300">
                            {t('members.you')}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap py-2 pr-3 text-slate-700 dark:text-slate-200">
                        {m.email}
                      </td>
                      <td className="py-2 pr-3">
                        {editable ? (
                          <select
                            value={m.role}
                            disabled={busy || soleOwner}
                            title={soleOwner ? t('members.lastOwnerHint') : undefined}
                            aria-describedby={
                              soleOwner ? 'member-last-owner-' + m.userId : undefined
                            }
                            aria-label={t('members.roleOf', { name: label })}
                            data-testid="member-role"
                            onChange={(e) => void changeRole(m.userId, e.target.value)}
                            className="rounded-md border border-slate-300 dark:border-lx-line-strong bg-white dark:bg-lx-surface px-2 py-1 text-sm"
                          >
                            {grantable(data.me.role).map((r) => (
                              <option key={r} value={r}>
                                {t('invite.role.' + r)}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span data-testid="member-role-text">{t('invite.role.' + m.role)}</span>
                        )}
                      </td>
                      <td className="py-2 pr-3 text-slate-700 dark:text-slate-200">
                        {!SCOPED.includes(m.role) ? (
                          <span aria-hidden="true">–</span>
                        ) : editable ? (
                          <span className="flex items-center gap-2">
                            <input
                              type="text"
                              data-testid="member-languages"
                              aria-label={t('members.languagesOf', { name: label })}
                              value={langEdits[m.userId] ?? m.languages.join(', ')}
                              onChange={(e) =>
                                setLangEdits({ ...langEdits, [m.userId]: e.target.value })
                              }
                              className="w-28 rounded-md border border-slate-300 dark:border-lx-line-strong px-2 py-1 text-sm"
                            />
                            {langEdits[m.userId] !== undefined && (
                              <button
                                type="button"
                                disabled={busy}
                                data-testid="member-languages-save"
                                onClick={() =>
                                  void saveLanguages(m.userId, m.role, langEdits[m.userId])
                                }
                                className="rounded-md border border-slate-300 dark:border-lx-line-strong px-2 py-1 text-xs text-slate-800 dark:text-lx-ink hover:bg-slate-50 dark:hover:bg-lx-surface-hover"
                              >
                                {t('members.languagesSave')}
                              </button>
                            )}
                          </span>
                        ) : m.languages.length ? (
                          m.languages.join(', ')
                        ) : (
                          t('members.noLanguages')
                        )}
                      </td>
                      <td className="py-2 pr-3 text-slate-700 dark:text-slate-200">
                        {m.lastActiveAt ? fmt(m.lastActiveAt, true) : t('members.never')}
                      </td>
                      <td className="py-2 text-right">
                        {data.canManage &&
                          m.totpEnabled &&
                          m.userId !== data.me.userId &&
                          (resetting === m.userId ? (
                            <span
                              role="group"
                              data-testid="member-totp-reset-confirm"
                              aria-label={t('members.resetTotpConfirm', { name: label })}
                              className="mb-2 block"
                            >
                              <span className="mr-2 text-xs text-slate-700 dark:text-slate-200">
                                {t('members.resetTotpConfirm', { name: label })}
                              </span>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void resetTotp(m.userId)}
                                className="mr-2 rounded-md bg-lx-accent px-2 py-1 text-xs font-semibold text-lx-accent-ink"
                              >
                                {t('members.resetTotpYes')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setResetting('')}
                                className="rounded-md border border-slate-300 dark:border-lx-line-strong px-2 py-1 text-xs text-slate-700 dark:text-slate-200"
                              >
                                {t('members.cancel')}
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              data-testid="member-totp-reset"
                              onClick={() => setResetting(m.userId)}
                              className="mb-2 mr-2 rounded-md border border-slate-300 dark:border-lx-line-strong px-2 py-1 text-xs text-slate-800 dark:text-lx-ink hover:bg-slate-50 dark:hover:bg-lx-surface-hover"
                            >
                              {t('members.resetTotp')}
                              <span className="sr-only"> {label}</span>
                            </button>
                          ))}
                        {editable && soleOwner && (
                          <span
                            id={'member-last-owner-' + m.userId}
                            data-testid="member-last-owner-hint"
                            className="block text-xs text-slate-600 dark:text-slate-300"
                          >
                            {t('members.lastOwnerHint')}
                          </span>
                        )}
                        {editable &&
                          !soleOwner &&
                          (confirming === m.userId ? (
                            <span
                              role="group"
                              aria-label={t('members.removeConfirm', { name: label })}
                            >
                              <span className="mr-2 text-xs text-red-800 dark:text-red-300">
                                {t('members.removeConfirm', { name: label })}
                              </span>
                              <button
                                type="button"
                                disabled={busy}
                                data-testid="member-remove-confirm"
                                onClick={() => void remove(m.userId)}
                                className="mr-2 rounded-md bg-red-700 px-2 py-1 text-xs font-semibold text-white"
                              >
                                {t('members.removeYes')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirming('')}
                                className="rounded-md border border-slate-300 dark:border-lx-line-strong px-2 py-1 text-xs text-slate-700 dark:text-slate-200"
                              >
                                {t('members.cancel')}
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              data-testid="member-remove"
                              onClick={() => setConfirming(m.userId)}
                              className="rounded-md border border-red-300 dark:border-red-800/60 px-2 py-1 text-xs text-red-800 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/50"
                            >
                              {t('members.remove')}
                              <span className="sr-only"> {label}</span>
                            </button>
                          ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {data.canManage && (
            <>
              <form onSubmit={(e) => void invite(e)} className="mt-6 space-y-3">
                <h3 className="text-sm font-semibold text-lx-ink">{t('members.invite.title')}</h3>
                <div className="flex flex-wrap items-end gap-3">
                  <label className="block text-sm">
                    <span className="text-slate-700 dark:text-slate-200">
                      {t('members.invite.email')}
                    </span>
                    <input
                      type="email"
                      required
                      value={email}
                      data-testid="invite-email"
                      autoComplete="off"
                      onChange={(e) => setEmail(e.target.value)}
                      className="mt-1 block w-64 rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="block text-sm">
                    <span className="text-slate-700 dark:text-slate-200">
                      {t('members.invite.role')}
                    </span>
                    <select
                      value={role}
                      data-testid="invite-role"
                      onChange={(e) => setRole(e.target.value as Role)}
                      className="mt-1 block rounded-lg border border-slate-300 dark:border-lx-line-strong bg-white dark:bg-lx-surface px-3 py-2 text-sm"
                    >
                      {grantable(data.me.role).map((r) => (
                        <option key={r} value={r}>
                          {t('invite.role.' + r)}
                        </option>
                      ))}
                    </select>
                  </label>
                  {SCOPED.includes(role) && (
                    <label className="block text-sm">
                      <span className="text-slate-700 dark:text-slate-200">
                        {t('members.invite.languages')}
                      </span>
                      <input
                        type="text"
                        value={langs}
                        data-testid="invite-languages"
                        autoComplete="off"
                        onChange={(e) => setLangs(e.target.value)}
                        className="mt-1 block w-40 rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
                      />
                    </label>
                  )}
                  <button
                    type="submit"
                    disabled={busy}
                    data-testid="invite-submit"
                    className="rounded-lg bg-lx-accent px-4 py-2 text-sm font-semibold text-lx-accent-ink hover:bg-lx-accent-hover disabled:opacity-50"
                  >
                    {t('members.invite.submit')}
                  </button>
                </div>
                {SCOPED.includes(role) && (
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {t('members.languagesHint')}
                  </p>
                )}
                {data.limit !== null && (
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {t('members.limit', { max: data.limit })}
                  </p>
                )}
              </form>

              {sent && (
                <div role="status" data-testid="invite-result" className="mt-3 space-y-2 text-sm">
                  <p className="text-emerald-800 dark:text-emerald-300">
                    {sent.emailed
                      ? t('members.invite.mailed', { email: sent.email })
                      : t('members.invite.copyOnly', { email: sent.email })}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="sr-only" htmlFor="invite-link">
                      {t('members.invite.link')}
                    </label>
                    <input
                      id="invite-link"
                      readOnly
                      value={sent.url}
                      data-testid="invite-link"
                      onFocus={(e) => e.currentTarget.select()}
                      className="w-full max-w-xl rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 font-mono text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => void copy(sent.url)}
                      className="rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm text-slate-800 dark:text-lx-ink hover:bg-slate-50 dark:hover:bg-lx-surface-hover"
                    >
                      {copied ? t('members.invite.copied') : t('members.invite.copy')}
                    </button>
                  </div>
                </div>
              )}

              <h3 className="mt-6 mb-2 text-sm font-semibold text-lx-ink">
                {t('members.pending.title')}
              </h3>
              {data.invitations.length === 0 ? (
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  {t('members.pending.none')}
                </p>
              ) : (
                <ul className="divide-y divide-lx-line text-sm" data-testid="pending-list">
                  {data.invitations.map((i) => (
                    <li key={i.id} className="flex flex-wrap items-center gap-3 py-2">
                      <span className="font-medium text-lx-ink">{i.email}</span>
                      <span className="text-slate-700 dark:text-slate-200">
                        {t('invite.role.' + i.role)}
                        {i.languages.length > 0 && ' (' + i.languages.join(', ') + ')'}
                      </span>
                      <span className="text-slate-600 dark:text-slate-300">
                        {t('members.pending.expires', { date: fmt(i.expiresAt) })}
                      </span>
                      {mayTouch(data.me.role, i.role) && (
                        <button
                          type="button"
                          disabled={busy}
                          data-testid="invite-revoke"
                          onClick={() => void revoke(i.id)}
                          className="ml-auto rounded-md border border-slate-300 dark:border-lx-line-strong px-2 py-1 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-lx-surface-hover"
                        >
                          {t('members.pending.revoke')}
                          <span className="sr-only"> {i.email}</span>
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
