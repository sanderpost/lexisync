'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslation } from 'react-i18next';

type Creator = { id: string; name: string | null; email: string };
type Credential = {
  id: string;
  name: string;
  scopes: string[];
  revokedAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  keyPreview: string | null;
  projectName: string | null;
  creator: Creator | null;
  rotateRecommended: boolean;
  canRotate: boolean;
  canRevoke: boolean;
};
type Payload = {
  canCreate: boolean;
  canRotateLegacy: boolean;
  legacy: {
    createdAt: string;
    secret: { preview: string | null; rotateRecommended: boolean };
    public: { preview: string | null; rotateRecommended: boolean };
  };
  availableScopes: string[];
  credentials: Credential[];
};

type Confirm =
  | { kind: 'revoke'; id: string; name: string }
  | { kind: 'rotate'; id: string; name: string }
  | { kind: 'legacy'; which: 'secret' | 'public'; name: string; missing: boolean };

const KNOWN_SCOPES = ['read', 'source:write', 'translation:write', 'publish', 'mcp'] as const;

/** Settings > API keys: list, create, rotate and revoke organization credentials. */
export function OrgApiKeys() {
  const { t, i18n } = useTranslation('auth');
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorCode, setErrorCode] = useState('');
  const [errorScopes, setErrorScopes] = useState('');
  const [busy, setBusy] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<string[]>(['read']);

  const errorText = (code: string) => {
    switch (code) {
      case 'forbidden':
        return t('apiKeys.error.forbidden');
      case 'page_forbidden':
        return t('apiKeys.forbidden');
      case 'load_failed':
        return t('apiKeys.loadFailed');
      case 'unauthorized':
        return t('apiKeys.error.unauthorized');
      case 'not_found':
        return t('apiKeys.error.not_found');
      case 'scopes_required':
        return t('apiKeys.error.scopes_required');
      case 'scopes_forbidden':
        return t('apiKeys.error.scopes_forbidden', { scopes: errorScopes });
      case 'invalid':
        return t('apiKeys.error.invalid');
      case 'copy_failed':
        return t('apiKeys.error.copy_failed');
      default:
        return t('apiKeys.error.generic');
    }
  };

  const scopeLabel = (scope: string) => {
    switch (scope) {
      case 'read':
        return t('apiKeys.scope.read');
      case 'source:write':
        return t('apiKeys.scope.sourceWrite');
      case 'translation:write':
        return t('apiKeys.scope.translationWrite');
      case 'publish':
        return t('apiKeys.scope.publish');
      case 'mcp':
        return t('apiKeys.scope.mcp');
      default:
        return scope;
    }
  };

  const fmt = (iso: string | null) => {
    if (!iso) return t('apiKeys.never');
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return t('apiKeys.notTracked');
    return new Intl.DateTimeFormat(i18n.language || 'en', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date);
  };

  const load = useCallback(async () => {
    const res = await fetch('/api/org/keys', { cache: 'no-store' }).catch(() => null);
    if (!res) {
      setErrorCode('generic');
      setLoading(false);
      return;
    }
    if (res.status === 401) {
      setErrorCode('unauthorized');
      setData(null);
      setLoading(false);
      return;
    }
    if (res.status === 403) {
      setErrorCode('page_forbidden');
      setData(null);
      setLoading(false);
      return;
    }
    if (!res.ok) {
      setErrorCode('load_failed');
      setLoading(false);
      return;
    }
    setData((await res.json()) as Payload);
    setErrorCode('');
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function call(url: string, init: RequestInit): Promise<Record<string, unknown> | null> {
    setErrorCode('');
    setErrorScopes('');
    setBusy(true);
    const res = await fetch(url, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init.headers || {}) },
    }).catch(() => null);
    setBusy(false);
    if (!res) {
      setErrorCode('generic');
      return null;
    }
    const body = (await res.json().catch(() => ({}))) as {
      code?: string;
      scopes?: string[];
      error?: string;
    };
    if (!res.ok) {
      if (Array.isArray(body.scopes)) setErrorScopes(body.scopes.join(', '));
      setErrorCode(
        body.code ||
          (res.status === 403 ? 'forbidden' : res.status === 404 ? 'not_found' : 'generic'),
      );
      return null;
    }
    return body as Record<string, unknown>;
  }

  function reveal(value: unknown) {
    if (typeof value !== 'string' || !value) {
      setErrorCode('generic');
      return;
    }
    setCopied(false);
    setCopyFailed(false);
    setSecret(value);
    setCreateOpen(false);
    setConfirm(null);
  }

  async function createKey(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || scopes.length === 0) {
      setErrorCode(scopes.length === 0 ? 'scopes_required' : 'invalid');
      return;
    }
    const body = await call('/api/org/keys', {
      method: 'POST',
      body: JSON.stringify({ name: name.trim(), scopes }),
    });
    if (!body) return;
    setName('');
    setScopes(['read']);
    reveal(body.key);
    await load();
  }

  async function confirmAction() {
    if (!confirm) return;
    if (confirm.kind === 'revoke') {
      const body = await call('/api/org/keys?id=' + encodeURIComponent(confirm.id), {
        method: 'DELETE',
      });
      if (!body) return;
      setConfirm(null);
      await load();
      return;
    }
    if (confirm.kind === 'rotate') {
      const body = await call('/api/org/keys', {
        method: 'POST',
        body: JSON.stringify({ action: 'rotate', id: confirm.id }),
      });
      if (!body) return;
      reveal(body.key);
      await load();
      return;
    }
    const body = await call('/api/org/keys', {
      method: 'POST',
      body: JSON.stringify({ action: 'rotate', which: confirm.which }),
    });
    if (!body) return;
    reveal(confirm.which === 'public' ? body.publicApiKey : body.apiKey);
    await load();
  }

  async function copySecret() {
    if (!secret) return;
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
      setCopyFailed(false);
    } catch {
      setCopied(false);
      setCopyFailed(true);
    }
  }

  function toggleScope(scope: string) {
    setScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope],
    );
  }

  const choices = data?.availableScopes?.length ? data.availableScopes : [...KNOWN_SCOPES];
  const dialogOpen = createOpen || Boolean(secret) || Boolean(confirm);

  function creatorCell(opts: {
    creator: Creator | null;
    rotateRecommended: boolean;
    ask: boolean;
  }) {
    if (opts.rotateRecommended) {
      return (
        <p data-testid="rotate-recommended" className="text-sm text-amber-900 dark:text-amber-200">
          {opts.ask ? t('apiKeys.rotateRecommendedAsk') : t('apiKeys.rotateRecommended')}
        </p>
      );
    }
    if (!opts.creator) return <span>{t('apiKeys.unknownCreator')}</span>;
    const label = opts.creator.name || opts.creator.email;
    return (
      <span data-testid="api-key-creator">
        <span className="block">{label}</span>
        {opts.creator.name ? (
          <span className="block text-slate-600 dark:text-slate-300">{opts.creator.email}</span>
        ) : null}
      </span>
    );
  }

  return (
    <div data-testid="org-api-keys" className="mx-auto w-full max-w-5xl p-4 sm:p-6 lg:p-8">
      <p className="mb-4">
        <Link
          href="/settings"
          className="text-sm font-medium text-sky-700 dark:text-sky-300 hover:underline"
        >
          {t('apiKeys.back')}
        </Link>
      </p>
      <h1 id="org-api-keys-title" className="mb-2 text-2xl font-bold text-lx-ink sm:text-3xl">
        {t('apiKeys.title')}
      </h1>
      <p className="mb-6 text-sm text-slate-600 dark:text-slate-300">{t('apiKeys.intro')}</p>

      {!dialogOpen && errorCode && (
        <p
          role="alert"
          data-testid="api-keys-error"
          className="mb-4 text-sm text-red-700 dark:text-red-300"
        >
          {errorText(errorCode)}
        </p>
      )}

      {loading ? (
        <p role="status" className="text-sm text-slate-600 dark:text-slate-300">
          {t('apiKeys.loading')}
        </p>
      ) : !data ? null : (
        <>
          {data.canCreate ? (
            <div className="mb-4 flex justify-end">
              <button
                type="button"
                data-testid="create-key-button"
                onClick={() => {
                  setErrorCode('');
                  setCreateOpen(true);
                }}
                className="rounded-lg bg-sky-700 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800"
              >
                {t('apiKeys.create')}
              </button>
            </div>
          ) : null}
          <div className="overflow-x-auto rounded-xl border border-lx-line bg-white dark:bg-lx-surface shadow-sm">
            <table className="w-full text-left text-sm" data-testid="org-api-keys-table">
              <thead>
                <tr className="border-b border-lx-line text-slate-600 dark:text-slate-300">
                  <th scope="col" className="px-3 py-2 font-medium">
                    {t('apiKeys.name')}
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    {t('apiKeys.scopes')}
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    {t('apiKeys.created')}
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    {t('apiKeys.lastUsed')}
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    {t('apiKeys.creator')}
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    {t('apiKeys.actions')}
                  </th>
                </tr>
              </thead>
              <tbody>
                <LegacyRow
                  testId="legacy-key-secret"
                  name={t('apiKeys.legacy.secret')}
                  preview={data.legacy.secret.preview}
                  scopesLabel={choices.map(scopeLabel).join(', ')}
                  created={fmt(data.legacy.createdAt)}
                  lastUsed={t('apiKeys.notTracked')}
                  missingLabel={t('apiKeys.legacy.missing')}
                  creator={creatorCell({
                    creator: null,
                    rotateRecommended: true,
                    ask: !data.canRotateLegacy,
                  })}
                  canRotate={data.canRotateLegacy}
                  rotateLabel={t('apiKeys.rotate')}
                  rotateName={t('apiKeys.rotateOf', { name: t('apiKeys.legacy.secret') })}
                  onRotate={() =>
                    setConfirm({
                      kind: 'legacy',
                      which: 'secret',
                      name: t('apiKeys.legacy.secret'),
                      missing: !data.legacy.secret.preview,
                    })
                  }
                />
                <LegacyRow
                  testId="legacy-key-public"
                  name={t('apiKeys.legacy.public')}
                  preview={data.legacy.public.preview}
                  scopesLabel={scopeLabel('read')}
                  created={fmt(data.legacy.createdAt)}
                  lastUsed={t('apiKeys.notTracked')}
                  missingLabel={t('apiKeys.legacy.missing')}
                  creator={creatorCell({
                    creator: null,
                    rotateRecommended: true,
                    ask: !data.canRotateLegacy,
                  })}
                  canRotate={data.canRotateLegacy}
                  rotateLabel={t('apiKeys.rotate')}
                  rotateName={t('apiKeys.rotateOf', { name: t('apiKeys.legacy.public') })}
                  onRotate={() =>
                    setConfirm({
                      kind: 'legacy',
                      which: 'public',
                      name: t('apiKeys.legacy.public'),
                      missing: !data.legacy.public.preview,
                    })
                  }
                />
                {data.credentials.map((row) => (
                  <tr
                    key={row.id}
                    data-testid="api-key-row"
                    data-revoked={row.revokedAt ? 'true' : 'false'}
                    className="border-b border-lx-line align-top last:border-0"
                  >
                    <td className="px-3 py-3">
                      <span className="font-medium text-lx-ink">{row.name}</span>
                      {row.revokedAt ? (
                        <span
                          data-testid="revoked-badge"
                          className="ml-2 text-sm text-slate-600 dark:text-slate-300"
                        >
                          {t('apiKeys.revoked')}
                        </span>
                      ) : null}
                      {row.projectName ? (
                        <span className="mt-1 block text-slate-600 dark:text-slate-300">
                          {t('apiKeys.project', { name: row.projectName })}
                        </span>
                      ) : null}
                      {row.keyPreview ? (
                        <span className="mt-1 block font-mono text-slate-600 dark:text-slate-300">
                          {row.keyPreview}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-3 text-slate-700 dark:text-slate-200">
                      {row.scopes.map(scopeLabel).join(', ')}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-slate-700 dark:text-slate-200">
                      {fmt(row.createdAt)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-slate-700 dark:text-slate-200">
                      {fmt(row.lastUsedAt)}
                    </td>
                    <td className="px-3 py-3">
                      {creatorCell({
                        creator: row.creator,
                        rotateRecommended: row.rotateRecommended,
                        ask: !row.canRotate,
                      })}
                    </td>
                    <td className="px-3 py-3">
                      {row.revokedAt || (!row.canRotate && !row.canRevoke) ? null : (
                        <div className="flex flex-wrap gap-2">
                          {row.canRotate ? (
                            <button
                              type="button"
                              data-testid="rotate-key"
                              aria-label={t('apiKeys.rotateOf', { name: row.name })}
                              onClick={() =>
                                setConfirm({ kind: 'rotate', id: row.id, name: row.name })
                              }
                              className="rounded-lg border border-lx-line px-3 py-1.5 text-sm font-medium text-lx-ink hover:bg-slate-50 dark:hover:bg-lx-surface-hover"
                            >
                              {t('apiKeys.rotate')}
                            </button>
                          ) : null}
                          {row.canRevoke ? (
                            <button
                              type="button"
                              data-testid="revoke-key"
                              aria-label={t('apiKeys.revokeOf', { name: row.name })}
                              onClick={() =>
                                setConfirm({ kind: 'revoke', id: row.id, name: row.name })
                              }
                              className="rounded-lg border border-red-300 dark:border-red-800/60 px-3 py-1.5 text-sm font-medium text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/50"
                            >
                              {t('apiKeys.revoke')}
                            </button>
                          ) : null}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="presentation"
          onKeyDown={(e) => {
            if (e.key === 'Escape') setCreateOpen(false);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-key-title"
            data-testid="create-key-dialog"
            onSubmit={(e) => void createKey(e)}
            className="w-full max-w-md rounded-xl bg-white dark:bg-lx-surface p-6 shadow-lg"
          >
            <h2 id="create-key-title" className="text-lg font-semibold text-lx-ink">
              {t('apiKeys.dialog.title')}
            </h2>
            {errorCode && (
              <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">
                {errorText(errorCode)}
              </p>
            )}
            <label htmlFor="key-name" className="mt-4 block text-sm font-medium text-lx-ink">
              {t('apiKeys.dialog.name')}
            </label>
            <input
              id="key-name"
              data-testid="key-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              autoFocus
              autoComplete="off"
              className="mt-1 w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
            />
            <fieldset className="mt-4" aria-describedby="scope-hint">
              <legend className="text-sm font-medium text-lx-ink">
                {t('apiKeys.dialog.scopes')}
              </legend>
              <p id="scope-hint" className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                {t('apiKeys.dialog.scopesRequired')}
              </p>
              <div className="mt-2 space-y-2">
                {choices.map((scope) => (
                  <label
                    key={scope}
                    className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200"
                  >
                    <input
                      type="checkbox"
                      data-testid={'scope-' + scope.replace(/:/g, '-')}
                      checked={scopes.includes(scope)}
                      onChange={() => toggleScope(scope)}
                    />
                    {scopeLabel(scope)}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="mt-6 flex flex-wrap gap-2">
              <button
                type="submit"
                data-testid="create-key-submit"
                disabled={busy}
                className="rounded-lg bg-sky-700 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
              >
                {t('apiKeys.dialog.submit')}
              </button>
              <button
                type="button"
                data-testid="create-cancel"
                disabled={busy}
                onClick={() => setCreateOpen(false)}
                className="rounded-lg border border-lx-line px-4 py-2 text-sm text-lx-ink hover:bg-slate-50 dark:hover:bg-lx-surface-hover"
              >
                {t('apiKeys.dialog.cancel')}
              </button>
            </div>
          </form>
        </div>
      )}

      {secret && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="presentation"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="secret-title"
            data-testid="secret-dialog"
            className="w-full max-w-lg rounded-xl bg-white dark:bg-lx-surface p-6 shadow-lg"
          >
            <h2 id="secret-title" className="text-lg font-semibold text-lx-ink">
              {t('apiKeys.secret.title')}
            </h2>
            <p className="mt-2 text-sm text-slate-700 dark:text-slate-200">
              {t('apiKeys.secret.body')}
            </p>
            <label htmlFor="api-key-secret" className="mt-4 block text-sm font-medium text-lx-ink">
              {t('apiKeys.secret.label')}
            </label>
            <input
              id="api-key-secret"
              data-testid="api-key-secret"
              readOnly
              value={secret}
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
              autoComplete="off"
              spellCheck={false}
              className="mt-1 w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 font-mono text-sm"
            />
            {copyFailed && (
              <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">
                {t('apiKeys.error.copy_failed')}
              </p>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="secret-copy"
                onClick={() => void copySecret()}
                className="rounded-lg border border-lx-line px-4 py-2 text-sm font-medium text-lx-ink hover:bg-slate-50 dark:hover:bg-lx-surface-hover"
              >
                {copied ? t('apiKeys.secret.copied') : t('apiKeys.secret.copy')}
              </button>
              <button
                type="button"
                data-testid="secret-done"
                onClick={() => setSecret(null)}
                className="rounded-lg bg-sky-700 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800"
              >
                {t('apiKeys.secret.done')}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="presentation"
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !busy) setConfirm(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-key-title"
            data-testid="confirm-key-dialog"
            className="w-full max-w-md rounded-xl bg-white dark:bg-lx-surface p-6 shadow-lg"
          >
            <h2 id="confirm-key-title" className="text-lg font-semibold text-lx-ink">
              {confirm.kind === 'revoke'
                ? t('apiKeys.revokeDialog.title', { name: confirm.name })
                : t('apiKeys.rotateDialog.title', { name: confirm.name })}
            </h2>
            <p className="mt-2 text-sm text-slate-700 dark:text-slate-200">
              {confirm.kind === 'revoke'
                ? t('apiKeys.revokeDialog.body', { name: confirm.name })
                : confirm.kind === 'legacy' && confirm.missing
                  ? t('apiKeys.rotateDialog.legacyCreate')
                  : confirm.kind === 'legacy'
                    ? t('apiKeys.rotateDialog.legacyBody')
                    : t('apiKeys.rotateDialog.body')}
            </p>
            {errorCode && (
              <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">
                {errorText(errorCode)}
              </p>
            )}
            <div className="mt-6 flex flex-wrap gap-2">
              <button
                type="button"
                data-testid={confirm.kind === 'revoke' ? 'revoke-confirm' : 'rotate-confirm'}
                disabled={busy}
                onClick={() => void confirmAction()}
                className={
                  confirm.kind === 'revoke'
                    ? 'rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50'
                    : 'rounded-lg bg-sky-700 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-50'
                }
              >
                {confirm.kind === 'revoke'
                  ? t('apiKeys.revokeDialog.submit')
                  : t('apiKeys.rotateDialog.submit')}
              </button>
              <button
                type="button"
                data-testid="confirm-cancel"
                disabled={busy}
                autoFocus
                onClick={() => setConfirm(null)}
                className="rounded-lg border border-lx-line px-4 py-2 text-sm text-lx-ink hover:bg-slate-50 dark:hover:bg-lx-surface-hover"
              >
                {t('apiKeys.dialog.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function LegacyRow(props: {
  testId: string;
  name: string;
  preview: string | null;
  scopesLabel: string;
  created: string;
  lastUsed: string;
  missingLabel: string;
  creator: React.ReactNode;
  canRotate: boolean;
  rotateLabel: string;
  rotateName: string;
  onRotate: () => void;
}) {
  return (
    <tr data-testid={props.testId} className="border-b border-lx-line align-top">
      <td className="px-3 py-3">
        <span className="font-medium text-lx-ink">{props.name}</span>
        <span className="mt-1 block font-mono text-slate-600 dark:text-slate-300">
          {props.preview || props.missingLabel}
        </span>
      </td>
      <td className="px-3 py-3 text-slate-700 dark:text-slate-200">{props.scopesLabel}</td>
      <td className="whitespace-nowrap px-3 py-3 text-slate-700 dark:text-slate-200">
        {props.created}
      </td>
      <td className="whitespace-nowrap px-3 py-3 text-slate-700 dark:text-slate-200">
        {props.lastUsed}
      </td>
      <td className="px-3 py-3">{props.creator}</td>
      <td className="px-3 py-3">
        {props.canRotate ? (
          <button
            type="button"
            data-testid="rotate-legacy"
            aria-label={props.rotateName}
            onClick={props.onRotate}
            className="rounded-lg border border-lx-line px-3 py-1.5 text-sm font-medium text-lx-ink hover:bg-slate-50 dark:hover:bg-lx-surface-hover"
          >
            {props.rotateLabel}
          </button>
        ) : null}
      </td>
    </tr>
  );
}
