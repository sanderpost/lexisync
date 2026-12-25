'use client';

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  DEFAULT_REVIEW_QUEUE_THRESHOLD,
  MAX_REVIEW_QUEUE_THRESHOLD,
} from '@/lib/notification-types';

type Feedback = '' | 'saved' | 'saveFailed' | 'invalid';

/**
 * P2-07: the review-queue limit of a project. Reviewers get a notification when that many
 * translations wait for review. Empty means the default.
 */
export function ReviewQueueThreshold({
  projectId,
  initial,
}: {
  projectId: string;
  initial: number | null;
}) {
  const { t } = useTranslation('auth');
  const [saved, setSaved] = useState<number | null>(initial);
  const [text, setText] = useState(initial === null ? '' : String(initial));
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>('');

  const trimmed = text.trim();
  const parsed = trimmed === '' ? null : /^\d+$/.test(trimmed) ? Number(trimmed) : NaN;
  const valid =
    parsed === null ||
    (Number.isInteger(parsed) && parsed >= 1 && parsed <= MAX_REVIEW_QUEUE_THRESHOLD);
  const dirty = valid ? parsed !== saved : true;

  async function save() {
    if (busy) return;
    if (!valid) {
      setFeedback('invalid');
      return;
    }
    setBusy(true);
    setFeedback('');
    try {
      const res = await fetch('/api/v1/projects/' + projectId, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ reviewQueueThreshold: parsed }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setSaved(parsed);
      setFeedback('saved');
    } catch {
      setFeedback('saveFailed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      data-testid="review-queue-threshold"
      aria-labelledby="review-queue-threshold-title"
      className="mt-6 rounded-xl border border-lx-line bg-white dark:bg-lx-surface p-4 sm:p-6"
    >
      <h2 id="review-queue-threshold-title" className="font-semibold text-lx-ink">
        {t('notifications.threshold.title')}
      </h2>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
        {t('notifications.threshold.hint', { default: DEFAULT_REVIEW_QUEUE_THRESHOLD })}
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="block text-sm font-medium text-slate-700 dark:text-slate-200">
            {t('notifications.threshold.label')}
          </span>
          <input
            type="text"
            inputMode="numeric"
            value={text}
            placeholder={String(DEFAULT_REVIEW_QUEUE_THRESHOLD)}
            aria-invalid={feedback === 'invalid'}
            onChange={(e) => {
              setText(e.target.value);
              setFeedback('');
            }}
            className="mt-1 block w-40 rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm outline-none focus:border-lx-accent focus:ring-2 focus:ring-lx-accent-soft"
          />
        </label>
        <button
          type="button"
          disabled={!dirty || busy}
          onClick={save}
          className="rounded-lg bg-lx-accent px-4 py-2 text-sm font-semibold text-lx-accent-ink disabled:opacity-40"
        >
          {busy ? t('notifications.threshold.saving') : t('notifications.threshold.save')}
        </button>
      </div>
      {feedback === 'saved' && (
        <p
          role="status"
          aria-live="polite"
          className="mt-3 text-sm text-emerald-700 dark:text-emerald-300"
        >
          {t('notifications.threshold.saved')}
        </p>
      )}
      {(feedback === 'saveFailed' || feedback === 'invalid') && (
        <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">
          {feedback === 'invalid'
            ? t('notifications.threshold.invalid', { max: MAX_REVIEW_QUEUE_THRESHOLD })
            : t('notifications.threshold.saveFailed')}
        </p>
      )}
    </section>
  );
}
