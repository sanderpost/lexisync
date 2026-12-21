'use client';

import { useState } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * P2-05: per-language "review required". Off until someone turns it on, so
 * existing projects keep the review status they already have.
 */
export function LanguageReviewRequired({
  projectId,
  code,
  initial,
}: {
  projectId: string;
  code: string;
  initial: boolean;
}) {
  const { t } = useTranslation('auth');
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const titleId = `review-required-title-${code}`;
  const hintId = `review-required-hint-${code}`;

  async function toggle() {
    if (busy) return;
    const next = !on;
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch(`/api/projects/${projectId}/languages`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, reviewRequired: next }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setOn(next);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={titleId} data-testid={`review-required-${code}`}>
      <label className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-200">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={on}
          disabled={busy}
          aria-describedby={hintId}
          onChange={() => void toggle()}
        />
        <span>
          <span id={titleId}>{t('languages.reviewRequired')}</span>
          <span id={hintId} className="block text-xs text-slate-600 dark:text-slate-300">
            {t('languages.reviewRequiredHint')}
          </span>
        </span>
      </label>
      {failed && (
        <p role="alert" className="mt-1 text-xs text-rose-700 dark:text-rose-300">
          {t('languages.reviewRequiredFailed')}
        </p>
      )}
    </section>
  );
}
