'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

type Target = {
  id: string;
  type: 'slack' | 'teams';
  name: string;
  host: string;
  enabled: boolean;
  events: string[];
  lastDelivery: { ok: boolean; error: string | null; at: string } | null;
};
type Listing = { targets: Target[]; events: string[]; defaultEvents: string[]; max: number };

const EVENT_KEYS: Record<string, string> = {
  review_queue: 'eventReviewQueue',
  job_done: 'eventJobDone',
  publish_failed: 'eventPublishFailed',
};
const ERROR_CODES = [
  'invalid_url',
  'not_https',
  'host_not_allowed',
  'invalid_name',
  'invalid_events',
  'invalid_type',
  'limit_reached',
  'rate_limited',
  'forbidden',
  'not_found',
];
const DELIVERY_CODES = [
  'blocked_address',
  'too_large',
  'timeout',
  'redirect',
  'http_error',
  'network',
];

/**
 * P2-07 part 5: Settings > Slack and Teams. Owners and admins connect incoming webhooks; the
 * webhook URL is write-only (it is sent once and never shown again). Everyone else sees nothing.
 */
export function NotificationTargetsPanel() {
  const { t, i18n } = useTranslation('auth');
  const [data, setData] = useState<Listing | null>(null);
  const [hidden, setHidden] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [type, setType] = useState<'slack' | 'teams'>('slack');
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [events, setEvents] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [testing, setTesting] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/org/notification-targets', {
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (res.status === 403 || res.status === 401) {
        setHidden(true);
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      setData((await res.json()) as Listing);
    } catch {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (hidden) return null;

  const errorText = (code: unknown) =>
    ERROR_CODES.includes(String(code))
      ? t('notifications.targets.errors.' + String(code))
      : t('notifications.targets.errors.generic');
  const reasonText = (code: string | null) =>
    code && DELIVERY_CODES.includes(code)
      ? t('notifications.targets.delivery.' + code)
      : t('notifications.targets.errors.generic');
  const when = (at: string) => new Date(at).toLocaleString(i18n?.language);
  const chosen = events ?? data?.defaultEvents ?? [];

  async function call(path: string, init?: RequestInit) {
    const res = await fetch('/api/org/notification-targets' + path, {
      credentials: 'same-origin',
      ...init,
      headers: { 'Content-Type': 'application/json' },
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { res, body };
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const { res, body } = await call('', {
        method: 'POST',
        body: JSON.stringify({ type, name, url, events: chosen }),
      });
      if (!res.ok) {
        setMessage({ kind: 'error', text: errorText(body.error) });
        return;
      }
      setName('');
      setUrl('');
      setEvents(null);
      setMessage({ kind: 'ok', text: t('notifications.targets.added') });
      await load();
    } catch {
      setMessage({ kind: 'error', text: errorText('generic') });
    } finally {
      setBusy(false);
    }
  }

  async function toggle(target: Target) {
    setMessage(null);
    const { res, body } = await call('/' + target.id, {
      method: 'PATCH',
      body: JSON.stringify({ enabled: !target.enabled }),
    }).catch(() => ({ res: null, body: {} as Record<string, unknown> }));
    if (!res || !res.ok) setMessage({ kind: 'error', text: errorText(body.error) });
    await load();
  }

  async function sendTest(target: Target) {
    setTesting(target.id);
    setMessage(null);
    try {
      const { res, body } = await call('/' + target.id + '/test', { method: 'POST' });
      if (res.ok && body.ok === true) {
        setMessage({ kind: 'ok', text: t('notifications.targets.testOk') });
      } else if (res.ok) {
        setMessage({
          kind: 'error',
          text: t('notifications.targets.testFailed', { reason: reasonText(String(body.error)) }),
        });
      } else {
        setMessage({ kind: 'error', text: errorText(body.error) });
      }
    } catch {
      setMessage({ kind: 'error', text: errorText('generic') });
    } finally {
      setTesting(null);
      await load();
    }
  }

  async function remove(target: Target) {
    setConfirming(null);
    setMessage(null);
    const { res, body } = await call('/' + target.id, { method: 'DELETE' }).catch(() => ({
      res: null,
      body: {} as Record<string, unknown>,
    }));
    setMessage(
      res && res.ok
        ? { kind: 'ok', text: t('notifications.targets.removed') }
        : { kind: 'error', text: errorText(body.error) },
    );
    await load();
  }

  const full = data ? data.targets.length >= data.max : false;
  const input =
    'mt-1 block w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm outline-none focus:border-lx-accent focus:ring-2 focus:ring-lx-accent-soft';

  return (
    <section
      data-testid="notification-targets"
      aria-labelledby="notification-targets-title"
      className="mt-6 rounded-xl border border-lx-line bg-white dark:bg-lx-surface p-4 shadow-sm sm:p-6"
    >
      <h2 id="notification-targets-title" className="mb-1 font-semibold text-lx-ink">
        {t('notifications.targets.title')}
      </h2>
      <p className="mb-4 text-sm text-slate-600 dark:text-slate-300">
        {t('notifications.targets.intro')}
      </p>

      {loadFailed && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">
          {t('notifications.targets.loadFailed')}
        </p>
      )}
      {!data && !loadFailed && (
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {t('notifications.targets.loading')}
        </p>
      )}

      {data && (
        <>
          {data.targets.length === 0 ? (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {t('notifications.targets.empty')}
            </p>
          ) : (
            <ul aria-label={t('notifications.targets.list')} className="space-y-3">
              {data.targets.map((target) => (
                <li
                  key={target.id}
                  data-testid={'target-' + target.id}
                  className="rounded-lg border border-lx-line p-3 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-medium text-lx-ink">{target.name}</span>{' '}
                      <span className="text-slate-600 dark:text-slate-300">
                        {t(
                          target.type === 'slack'
                            ? 'notifications.targets.typeSlack'
                            : 'notifications.targets.typeTeams',
                        )}
                        {' · '}
                        {t('notifications.targets.host', { host: target.host })}
                      </span>
                    </div>
                    <label className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                      <input
                        type="checkbox"
                        data-testid={'target-enabled-' + target.id}
                        checked={target.enabled}
                        onChange={() => void toggle(target)}
                      />
                      {t('notifications.targets.enabled')}
                    </label>
                  </div>
                  <p className="mt-1 text-slate-600 dark:text-slate-300">
                    {target.events
                      .map((ev) => t('notifications.targets.' + (EVENT_KEYS[ev] ?? 'eventJobDone')))
                      .join(', ')}
                  </p>
                  <p className="mt-1 text-slate-600 dark:text-slate-300">
                    {target.lastDelivery
                      ? target.lastDelivery.ok
                        ? t('notifications.targets.lastOk', { when: when(target.lastDelivery.at) })
                        : t('notifications.targets.lastFailed', {
                            reason: reasonText(target.lastDelivery.error),
                            when: when(target.lastDelivery.at),
                          })
                      : t('notifications.targets.lastNever')}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      data-testid={'target-test-' + target.id}
                      disabled={testing === target.id}
                      onClick={() => void sendTest(target)}
                      className="rounded-lg border border-lx-line px-3 py-1.5 text-sm text-lx-ink disabled:opacity-50"
                    >
                      {testing === target.id
                        ? t('notifications.targets.testing')
                        : t('notifications.targets.test')}
                    </button>
                    {confirming === target.id ? (
                      <>
                        <span role="alert" className="self-center text-red-800 dark:text-red-300">
                          {t('notifications.targets.removeConfirm', { name: target.name })}
                        </span>
                        <button
                          type="button"
                          data-testid={'target-remove-yes-' + target.id}
                          onClick={() => void remove(target)}
                          className="rounded-lg bg-red-700 px-3 py-1.5 text-sm font-semibold text-white"
                        >
                          {t('notifications.targets.removeYes')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirming(null)}
                          className="rounded-lg border border-lx-line px-3 py-1.5 text-sm text-lx-ink"
                        >
                          {t('notifications.targets.cancel')}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        data-testid={'target-remove-' + target.id}
                        onClick={() => setConfirming(target.id)}
                        className="rounded-lg border border-red-200 dark:border-red-800/60 px-3 py-1.5 text-sm text-red-800 dark:text-red-300"
                      >
                        {t('notifications.targets.remove')}
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          {message && (
            <p
              role={message.kind === 'error' ? 'alert' : 'status'}
              aria-live="polite"
              className={
                'mt-3 text-sm ' +
                (message.kind === 'error'
                  ? 'text-red-700 dark:text-red-300'
                  : 'text-emerald-700 dark:text-emerald-300')
              }
            >
              {message.text}
            </p>
          )}

          <form onSubmit={add} className="mt-5 space-y-3 border-t border-lx-line pt-4">
            <h3 className="text-sm font-semibold text-lx-ink">{t('notifications.targets.add')}</h3>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
              {t('notifications.targets.type')}
              <select
                data-testid="target-type"
                value={type}
                onChange={(e) => setType(e.target.value === 'teams' ? 'teams' : 'slack')}
                className={input}
              >
                <option value="slack">{t('notifications.targets.typeSlack')}</option>
                <option value="teams">{t('notifications.targets.typeTeams')}</option>
              </select>
            </label>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
              {t('notifications.targets.name')}
              <input
                data-testid="target-name"
                value={name}
                maxLength={60}
                placeholder={t('notifications.targets.namePlaceholder')}
                onChange={(e) => setName(e.target.value)}
                className={input}
              />
            </label>
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                {t('notifications.targets.url')}
                <input
                  data-testid="target-url"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={url}
                  aria-describedby="target-url-help"
                  onChange={(e) => setUrl(e.target.value)}
                  className={input}
                />
              </label>
              <p id="target-url-help" className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                {t(
                  type === 'slack'
                    ? 'notifications.targets.urlHelpSlack'
                    : 'notifications.targets.urlHelpTeams',
                )}{' '}
                {t('notifications.targets.urlSecret')}
              </p>
            </div>
            <fieldset>
              <legend className="text-sm font-medium text-slate-700 dark:text-slate-200">
                {t('notifications.targets.events')}
              </legend>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                {data.events.map((ev) => (
                  <label
                    key={ev}
                    className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200"
                  >
                    <input
                      type="checkbox"
                      data-testid={'target-event-' + ev}
                      checked={chosen.includes(ev)}
                      onChange={(e) =>
                        setEvents(
                          e.target.checked ? [...chosen, ev] : chosen.filter((x) => x !== ev),
                        )
                      }
                    />
                    {t('notifications.targets.' + (EVENT_KEYS[ev] ?? 'eventJobDone'))}
                  </label>
                ))}
              </div>
            </fieldset>
            <button
              type="submit"
              data-testid="target-submit"
              disabled={busy || full || !name.trim() || !url.trim() || chosen.length === 0}
              className="rounded-lg bg-lx-accent px-4 py-2 text-sm font-semibold text-lx-accent-ink disabled:opacity-40"
            >
              {busy ? t('notifications.targets.submitting') : t('notifications.targets.submit')}
            </button>
            {full && (
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {t('notifications.targets.errors.limit_reached')}
              </p>
            )}
          </form>
        </>
      )}
    </section>
  );
}
