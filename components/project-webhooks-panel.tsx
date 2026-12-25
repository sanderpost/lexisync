'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { WEBHOOK_EVENTS } from '@/lib/webhook-events';

const URL_ERROR_CODES = ['invalid_url', 'not_http', 'credentials', 'blocked_address'];

type Webhook = {
  id: string;
  url: string;
  events: string[];
  enabled: boolean;
  hasSecret: boolean;
  createdAt: string;
};

export function ProjectWebhooksPanel({ projectId }: { projectId: string }) {
  const { t } = useTranslation('auth');
  const [webhooks, setWebhooks] = useState<Webhook[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [whUrl, setWhUrl] = useState('');
  const [whEvents, setWhEvents] = useState<string[]>(['publish', 'issue']);
  const [lastSecret, setLastSecret] = useState<string | null>(null);

  const loadWebhooks = useCallback(async () => {
    const res = await fetch(`/api/quality?projectId=${encodeURIComponent(projectId)}&op=webhooks`);
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Webhooks failed');
    setWebhooks((await res.json()).webhooks || []);
  }, [projectId]);

  useEffect(() => {
    void loadWebhooks().catch((e) => setError(e instanceof Error ? e.message : 'Load failed'));
  }, [loadWebhooks]);

  async function createWebhook() {
    setBusy(true);
    setError(null);
    setLastSecret(null);
    try {
      const res = await fetch('/api/quality', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, op: 'webhook_create', url: whUrl, events: whEvents }),
      });
      const data = await res.json();
      if (!res.ok) {
        // URL validation errors come back as a code, shown in the user's language (EN/NL).
        const code = String(data.code || '');
        throw new Error(
          URL_ERROR_CODES.includes(code)
            ? t('projectWebhooks.errors.' + code)
            : data.error || 'Create failed',
        );
      }
      setLastSecret(data.secret || null);
      setWhUrl('');
      setMsg('Webhook created — copy the secret now');
      await loadWebhooks();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Create failed');
    } finally {
      setBusy(false);
    }
  }

  async function deleteWebhook(id: string) {
    if (!window.confirm('Delete this webhook?')) return;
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
      setError(e instanceof Error ? e.message : 'Delete failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby="webhooks-heading"
      className="rounded-xl border border-lx-line bg-white dark:bg-lx-surface p-4 sm:p-6 space-y-6"
    >
      <div>
        <h3 id="webhooks-heading" className="font-semibold text-lx-ink">
          Webhooks
        </h3>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Receive publish, review, issue, and job events. HMAC in X-LexiSync-Signature.
        </p>
      </div>
      {(msg || error) && (
        <p
          role={error ? 'alert' : 'status'}
          aria-live="polite"
          className={`text-sm ${error ? 'text-red-600 dark:text-red-300' : 'text-emerald-700 dark:text-emerald-300'}`}
        >
          {error || msg}
        </p>
      )}
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-100 dark:border-lx-line bg-slate-50 dark:bg-lx-surface-subtle p-3">
        <label className="min-w-[16rem] flex-1 text-xs text-slate-500 dark:text-slate-400">
          URL
          <input
            className="mt-1 block w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
            value={whUrl}
            onChange={(e) => setWhUrl(e.target.value)}
            placeholder="https://example.com/hooks/lexisync"
          />
        </label>
        <div className="text-xs text-slate-500 dark:text-slate-400">
          Events
          <div className="mt-1 flex flex-wrap gap-2">
            {WEBHOOK_EVENTS.map((ev) => (
              <label
                key={ev}
                className="inline-flex items-center gap-1 rounded border border-lx-line bg-white dark:bg-lx-surface px-2 py-1"
              >
                <input
                  type="checkbox"
                  checked={whEvents.includes(ev)}
                  onChange={() =>
                    setWhEvents((prev) =>
                      prev.includes(ev) ? prev.filter((x) => x !== ev) : [...prev, ev],
                    )
                  }
                />
                {ev}
              </label>
            ))}
          </div>
        </div>
        <button
          type="button"
          disabled={busy || !whUrl}
          onClick={() => void createWebhook()}
          className="rounded-lg bg-lx-accent hover:bg-lx-accent-hover px-3 py-2 text-sm font-medium text-lx-accent-ink disabled:opacity-40"
        >
          Add webhook
        </button>
      </div>
      {lastSecret && (
        <p className="rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 font-mono text-xs text-amber-950">
          secret (shown once): {lastSecret}
        </p>
      )}
      {!webhooks.length ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">No webhooks yet.</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-lx-line rounded-lg border border-lx-line">
          {webhooks.map((w) => (
            <li
              key={w.id}
              className="flex flex-wrap items-center justify-between gap-2 px-3 py-3 text-sm"
            >
              <div>
                <div className="break-all font-mono text-xs">{w.url}</div>
                <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {w.events.join(', ')} · {w.enabled ? 'enabled' : 'disabled'} ·{' '}
                  {w.hasSecret ? 'signed' : 'no secret'}
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void deleteWebhook(w.id)}
                className="rounded border border-red-200 dark:border-red-800/60 px-2 py-1 text-xs text-red-700 dark:text-red-300"
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
