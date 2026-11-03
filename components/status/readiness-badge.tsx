'use client';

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
      ? 'bg-emerald-50 text-emerald-800'
      : status === 'warn'
        ? 'bg-amber-50 text-amber-900'
        : 'bg-rose-50 text-rose-800';
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-1 text-xs font-medium ${tone}`}
      data-testid="readiness-badge"
    >
      {label ?? t('readiness.ready', { defaultValue: 'Ready' })}
    </span>
  );
}