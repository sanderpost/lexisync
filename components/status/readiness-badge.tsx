'use client';

import { CheckCircle, Clock, XCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export function ReadinessBadge({
  status = 'ok',
  label,
}: {
  status?: 'ok' | 'warn' | 'error';
  label?: string;
}) {
  const { t } = useTranslation('dashboard');
  const tone =
    status === 'ok'
      ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
      : status === 'warn'
        ? 'bg-amber-50 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
        : 'bg-rose-50 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300';
  const Icon = status === 'ok' ? CheckCircle : status === 'warn' ? Clock : XCircle;
  const shortLabel = label ?? t('readiness.ready', { defaultValue: 'Ready' });
  const ariaLabel =
    status === 'ok'
      ? t('status.aria.ready', { defaultValue: 'Ready — all translations published' })
      : status === 'warn'
        ? t('status.aria.inProgress', { defaultValue: 'In progress — translations pending' })
        : t('status.aria.error', { defaultValue: 'Error — translation failed' });
  return (
    <span
      role="status"
      aria-label={ariaLabel}
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-1 text-xs font-medium ${tone}`}
      data-testid="readiness-badge"
    >
      <Icon size={12} aria-hidden="true" data-testid="readiness-badge-icon" />
      <span data-testid="readiness-badge-label">{shortLabel}</span>
    </span>
  );
}
