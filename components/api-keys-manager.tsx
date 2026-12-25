'use client';

import { useEffect, useState } from 'react';
import { KeyRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';

type KeyRow = {
  id: string;
  name: string;
  scopes: string[];
  keyPreview: string | null;
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
};

const SCOPES = ['read', 'source:write', 'translation:write', 'publish', 'mcp'];

export function ApiKeysManager({ projectId }: { projectId: string }) {
  const { t } = useTranslation();
  const [keys, setKeys] = useState<KeyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<KeyRow | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [busy, setBusy] = useState(false);

  // create form
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<string[]>(['read']);
  const [expiration, setExpiration] = useState<'7' | '30' | '90' | 'custom' | 'never'>('30');
  const [customDate, setCustomDate] = useState('');
  const [description, setDescription] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/projects/${projectId}/keys`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Failed to load');
      setKeys(body.credentials || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  async function createKey() {
    setBusy(true);
    setError('');
    try {
      let expiresAt: string | undefined;
      if (expiration === 'custom' && customDate) {
        expiresAt = new Date(customDate).toISOString();
      } else if (expiration !== 'never') {
        const days = Number(expiration);
        expiresAt = new Date(Date.now() + days * 86400000).toISOString();
      }
      const res = await fetch(`/api/projects/${projectId}/keys`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, scopes, expiresAt, description }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Failed to create');
      setSecret(body.key);
      setName('');
      setScopes(['read']);
      setExpiration('30');
      setCustomDate('');
      setDescription('');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to create');
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    if (!revokeTarget) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/keys?id=${revokeTarget.id}`, {
        method: 'DELETE',
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Failed to revoke');
      setRevokeTarget(null);
      setConfirmRevoke(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to revoke');
    } finally {
      setBusy(false);
    }
  }

  const filtered = keys.filter((k) => k.name.toLowerCase().includes(search.toLowerCase()));

  return (
    <section className="mt-8 rounded-xl border border-slate-200 dark:border-lx-line bg-white dark:bg-lx-surface px-6 py-4">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-semibold text-slate-900 dark:text-lx-ink">
            {t('apiKeys.title', { defaultValue: 'API keys' })}
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            {t('apiKeys.subtitle', {
              defaultValue:
                'Manage keys for this project. Secrets are shown only once at creation.',
            })}
          </p>
          <a
            href={`/projects/${projectId}?tab=intelligence`}
            className="mt-1 inline-block text-sm text-lx-accent-text hover:underline"
            data-testid="intelligence-tab-link"
          >
            Need auto-translate policies or style guides? Open Intelligence tab →
          </a>
        </div>
        <div className="flex gap-2">
          {filtered.length >= 5 && (
            <input
              data-testid="api-keys-search"
              type="search"
              aria-label="Search API keys"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name or scope…"
              className="h-10 rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
            />
          )}
          <button
            data-testid="create-key-button"
            onClick={() => setCreateOpen(true)}
            className="h-10 rounded-lg bg-lx-accent px-4 py-2 text-sm font-semibold text-lx-accent-ink hover:bg-lx-accent-hover"
          >
            {filtered.length === 0
              ? t('apiKeys.emptyCta', { defaultValue: 'Create your first key' })
              : t('apiKeys.create', { defaultValue: 'Create key' })}
          </button>
        </div>
      </div>

      {error && <p className="mb-3 text-sm text-red-700 dark:text-red-300">{error}</p>}

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-8 animate-pulse rounded bg-slate-100 dark:bg-lx-surface-subtle"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div
          data-testid="api-keys-empty"
          role="status"
          aria-live="polite"
          className="py-12 text-center"
        >
          <KeyRound className="mx-auto mb-4 h-10 w-10 text-slate-300" />
          <h3 className="text-base font-semibold text-slate-900 dark:text-lx-ink">
            No API keys yet
          </h3>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            Create a key to authenticate the CLI, SDK, or MCP server. The secret is shown only once.
          </p>
          <button
            data-testid="api-keys-empty-cta"
            onClick={() => setCreateOpen(true)}
            className="mt-4 h-10 rounded-lg bg-lx-accent px-4 py-2 text-sm font-semibold text-lx-accent-ink hover:bg-lx-accent-hover"
          >
            Create your first key
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table data-testid="api-keys-table" className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-lx-line text-left text-xs text-slate-500 dark:text-slate-400">
                <th className="px-2 py-2">{t('apiKeys.col.name', { defaultValue: 'Name' })}</th>
                <th className="px-2 py-2">{t('apiKeys.col.scopes', { defaultValue: 'Scopes' })}</th>
                <th className="px-2 py-2">
                  {t('apiKeys.col.preview', { defaultValue: 'Key preview' })}
                </th>
                <th className="px-2 py-2">
                  {t('apiKeys.col.created', { defaultValue: 'Created' })}
                </th>
                <th className="px-2 py-2">
                  {t('apiKeys.col.expires', { defaultValue: 'Expires' })}
                </th>
                <th className="px-2 py-2">
                  {t('apiKeys.col.lastUsed', { defaultValue: 'Last used' })}
                </th>
                <th className="px-2 py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((k) => (
                <tr
                  key={k.id}
                  data-testid="api-keys-row"
                  className="border-b border-slate-100 dark:border-lx-line hover:bg-slate-50 dark:hover:bg-lx-surface-hover"
                >
                  <td data-testid="api-key-name" className="px-2 py-2 font-medium">
                    {k.name}
                  </td>
                  <td className="px-2 py-2">
                    <div className="flex flex-wrap gap-1">
                      {k.scopes.slice(0, 3).map((s) => (
                        <span
                          key={s}
                          data-testid="scopes-chip"
                          className="rounded bg-slate-100 dark:bg-lx-surface-subtle px-2 py-0.5 text-xs"
                        >
                          {s}
                        </span>
                      ))}
                      {k.scopes.length > 3 && (
                        <span className="rounded bg-slate-100 dark:bg-lx-surface-subtle px-2 py-0.5 text-xs">
                          +{k.scopes.length - 3}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-2 py-2 font-mono text-xs" data-testid="key-preview">
                    {k.keyPreview || '—'}
                  </td>
                  <td className="px-2 py-2 text-xs text-slate-500 dark:text-slate-400">
                    {new Date(k.createdAt).toLocaleDateString()}
                  </td>
                  <td className="px-2 py-2 text-xs text-slate-500 dark:text-slate-400">
                    {k.expiresAt
                      ? new Date(k.expiresAt).toLocaleDateString()
                      : t('apiKeys.never', { defaultValue: 'Never' })}
                  </td>
                  <td className="px-2 py-2 text-xs text-slate-500 dark:text-slate-400">
                    {k.lastUsedAt
                      ? new Date(k.lastUsedAt).toLocaleDateString()
                      : t('apiKeys.never', { defaultValue: 'Never' })}
                  </td>
                  <td className="px-2 py-2">
                    <button
                      onClick={() => {
                        setRevokeTarget(k);
                        setConfirmRevoke(false);
                      }}
                      className="text-xs text-rose-600 dark:text-rose-300 hover:underline"
                    >
                      Revoke
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Create dialog */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div
            data-testid="create-key-dialog"
            role="dialog"
            aria-modal
            className="w-full max-w-lg rounded-xl bg-white dark:bg-lx-surface p-6 shadow-xl"
          >
            {secret ? (
              <div>
                <h3 className="text-lg font-semibold">
                  {t('apiKeys.secret.title', { defaultValue: 'Key created' })}
                </h3>
                <div
                  data-testid="secret-display"
                  className="mt-4 rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/40 p-3 font-mono text-sm break-all"
                >
                  {secret}
                </div>
                <div className="mt-2 flex gap-2">
                  <button
                    data-testid="copy-secret"
                    onClick={() => navigator.clipboard?.writeText(secret)}
                    className="rounded-lg border border-slate-200 dark:border-lx-line px-3 py-1.5 text-sm"
                  >
                    {t('apiKeys.secret.copy', { defaultValue: 'Copy' })}
                  </button>
                </div>
                <p className="mt-3 text-sm text-amber-700 dark:text-amber-300">
                  {t('apiKeys.secret.warning', {
                    defaultValue:
                      "This secret is shown only once. Copy it now — you won't be able to see it again.",
                  })}
                </p>
                <div className="mt-4 flex justify-end">
                  <button
                    onClick={() => {
                      setSecret(null);
                      setCreateOpen(false);
                    }}
                    className="rounded-lg bg-lx-accent px-4 py-2 text-sm font-semibold text-lx-accent-ink hover:bg-lx-accent-hover"
                  >
                    {t('apiKeys.secret.done', { defaultValue: 'Done' })}
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <h3 className="text-lg font-semibold">
                  {t('apiKeys.dialog.title', { defaultValue: 'Create API key' })}
                </h3>
                <div className="mt-4 space-y-4">
                  <label className="block">
                    <span className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                      {t('apiKeys.dialog.name', { defaultValue: 'Name' })}
                    </span>
                    <input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      maxLength={64}
                      className="mt-1 w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
                    />
                  </label>
                  <div>
                    <span className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                      {t('apiKeys.dialog.scopes', { defaultValue: 'Scopes' })}
                    </span>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      {SCOPES.map((s) => (
                        <label key={s} className="flex items-center gap-2 text-sm">
                          <input
                            data-testid="scope-checkbox"
                            type="checkbox"
                            checked={scopes.includes(s)}
                            onChange={(e) => {
                              if (e.target.checked) setScopes([...scopes, s]);
                              else setScopes(scopes.filter((x) => x !== s));
                            }}
                          />
                          {s}
                        </label>
                      ))}
                    </div>
                    {scopes.length === 0 && (
                      <p className="mt-1 text-xs text-red-600 dark:text-red-300">
                        {t('apiKeys.dialog.scopesRequired', {
                          defaultValue: 'Select at least one scope',
                        })}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => setScopes([...SCOPES])}
                      className="mt-2 text-xs text-lx-accent-text hover:underline"
                    >
                      {t('apiKeys.dialog.selectAll', { defaultValue: 'Select all' })}
                    </button>
                  </div>
                  <div>
                    <span className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                      {t('apiKeys.dialog.expiration', { defaultValue: 'Expiration' })}
                    </span>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {(['7', '30', '90', 'custom', 'never'] as const).map((p) => (
                        <button
                          key={p}
                          data-testid="expiration-preset"
                          onClick={() => setExpiration(p)}
                          className={`rounded-lg border px-3 py-1.5 text-xs ${expiration === p ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/40 text-lx-accent-text' : 'border-slate-200 dark:border-lx-line text-slate-600 dark:text-slate-300'}`}
                        >
                          {p === 'never'
                            ? t('apiKeys.never', { defaultValue: 'Never' })
                            : p === 'custom'
                              ? 'Custom'
                              : `${p} days`}
                        </button>
                      ))}
                    </div>
                    {expiration === 'custom' && (
                      <input
                        data-testid="custom-date"
                        type="date"
                        value={customDate}
                        onChange={(e) => setCustomDate(e.target.value)}
                        className="mt-2 rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
                      />
                    )}
                  </div>
                  <label className="block">
                    <span className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                      {t('apiKeys.dialog.description', { defaultValue: 'Description (optional)' })}
                    </span>
                    <textarea
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      maxLength={280}
                      className="mt-1 w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
                    />
                  </label>
                </div>
                <div className="mt-6 flex justify-end gap-2">
                  <button
                    onClick={() => setCreateOpen(false)}
                    className="rounded-lg border border-slate-200 dark:border-lx-line px-4 py-2 text-sm text-slate-600 dark:text-slate-300"
                  >
                    {t('projectSettings.cancel', { defaultValue: 'Cancel' })}
                  </button>
                  <button
                    onClick={createKey}
                    disabled={!name.trim() || scopes.length === 0 || busy}
                    className="rounded-lg bg-lx-accent px-4 py-2 text-sm font-semibold text-lx-accent-ink hover:bg-lx-accent-hover disabled:opacity-40"
                  >
                    {t('apiKeys.dialog.submit', { defaultValue: 'Create key' })}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Revoke dialog */}
      {revokeTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div
            data-testid="revoke-dialog"
            role="dialog"
            aria-modal
            className="w-full max-w-md rounded-xl bg-white dark:bg-lx-surface p-6 shadow-xl"
          >
            <h3 className="text-lg font-semibold">
              {t('apiKeys.revoke.title', { defaultValue: 'Revoke API key?' })}
            </h3>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              {t('apiKeys.revoke.body', {
                defaultValue: `Revoking '${revokeTarget.name}' immediately disables it. This cannot be undone.`,
              })}
            </p>
            <label className="mt-4 flex items-center gap-2 text-sm">
              <input
                data-testid="revoke-confirm-checkbox"
                type="checkbox"
                checked={confirmRevoke}
                onChange={(e) => setConfirmRevoke(e.target.checked)}
              />
              {t('apiKeys.revoke.confirm', {
                defaultValue: 'I understand this key will stop working immediately.',
              })}
            </label>
            <div className="mt-6 flex justify-end gap-2">
              <button
                onClick={() => {
                  setRevokeTarget(null);
                  setConfirmRevoke(false);
                }}
                className="rounded-lg border border-slate-200 dark:border-lx-line px-4 py-2 text-sm text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                data-testid="revoke-submit"
                disabled={!confirmRevoke || busy}
                onClick={revoke}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-500 disabled:opacity-40"
              >
                {t('apiKeys.revoke.submit', { defaultValue: 'Revoke' })}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
