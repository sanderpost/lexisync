'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_TYPES,
  type NotificationChannel,
  type NotificationType,
  type PreferenceMatrix,
} from '@/lib/notification-types';

type Feedback = '' | 'saved' | 'saveFailed';

/**
 * P2-07: Settings > Notifications. One checkbox per event type and channel; a change is saved at
 * once and rolled back when saving fails.
 */
export function NotificationPreferencesPanel() {
  const { t } = useTranslation('auth');
  const [matrix, setMatrix] = useState<PreferenceMatrix | null>(null);
  const [smtp, setSmtp] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>('');

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/account/notification-preferences', {
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (!res.ok) throw new Error(String(res.status));
      const d = (await res.json()) as { preferences: PreferenceMatrix; smtp: boolean };
      setMatrix(d.preferences);
      setSmtp(d.smtp);
    } catch {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggle(type: NotificationType, channel: NotificationChannel, enabled: boolean) {
    setFeedback('');
    const set = (value: boolean) =>
      setMatrix((m) => (m ? { ...m, [type]: { ...m[type], [channel]: value } } : m));
    set(enabled);
    try {
      const res = await fetch('/api/account/notification-preferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ type, channel, enabled }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setFeedback('saved');
    } catch {
      set(!enabled);
      setFeedback('saveFailed');
    }
  }

  return (
    <section
      className="mb-6 rounded-xl border border-lx-line bg-white dark:bg-lx-surface p-4 shadow-sm sm:p-6"
      aria-labelledby="notification-prefs-title"
      data-testid="notification-prefs"
    >
      <h2 id="notification-prefs-title" className="mb-1 font-semibold text-lx-ink">
        {t('notifications.prefs.title')}
      </h2>
      <p className="mb-4 text-sm text-slate-700 dark:text-slate-200">
        {t('notifications.prefs.intro')}
      </p>
      {loadFailed && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">
          {t('notifications.prefs.loadFailed')}
        </p>
      )}
      {!loadFailed && !matrix && (
        <p role="status" className="text-sm text-slate-600 dark:text-slate-300">
          {t('notifications.prefs.loading')}
        </p>
      )}
      {matrix && (
        <>
          {!smtp && (
            <p
              className="mb-3 text-sm text-slate-700 dark:text-slate-200"
              data-testid="notification-prefs-smtp-off"
            >
              {t('notifications.prefs.smtpOff')}
            </p>
          )}
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-slate-700 dark:text-slate-200">
                <th scope="col" className="py-2 pr-4 font-medium">
                  {t('notifications.prefs.eventColumn')}
                </th>
                {NOTIFICATION_CHANNELS.map((channel) => (
                  <th key={channel} scope="col" className="px-3 py-2 text-center font-medium">
                    {t('notifications.channels.' + channel)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {NOTIFICATION_TYPES.map((type) => (
                <tr
                  key={type}
                  className="border-t border-slate-100 dark:border-lx-line"
                  data-testid="pref-row"
                >
                  <th
                    scope="row"
                    className="py-2 pr-4 text-left font-normal text-slate-900 dark:text-lx-ink"
                  >
                    {t('notifications.types.' + type)}
                  </th>
                  {NOTIFICATION_CHANNELS.map((channel) => (
                    <td key={channel} className="px-3 py-2 text-center">
                      <input
                        type="checkbox"
                        checked={matrix[type][channel]}
                        onChange={(e) => void toggle(type, channel, e.target.checked)}
                        aria-label={t('notifications.prefs.checkbox', {
                          type: t('notifications.types.' + type),
                          channel: t('notifications.channels.' + channel),
                        })}
                        className="h-4 w-4 rounded border-slate-400 text-sky-700 dark:text-sky-300 focus:ring-lx-accent"
                        data-testid={'pref-' + type + '-' + channel}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <p
        role="status"
        aria-live="polite"
        className={
          'mt-3 min-h-5 text-sm ' +
          (feedback === 'saveFailed'
            ? 'text-red-700 dark:text-red-300'
            : 'text-slate-700 dark:text-slate-200')
        }
        data-testid="notification-prefs-feedback"
      >
        {feedback ? t('notifications.prefs.' + feedback) : ''}
      </p>
    </section>
  );
}
