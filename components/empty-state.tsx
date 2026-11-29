'use client';

import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

export type EmptyStateVariant = 'no-data' | 'no-results' | 'filtered-empty';

export function EmptyState({
  variant = 'no-data',
  title,
  description,
  primaryAction,
  secondaryAction,
  dataTestId = 'empty-state',
}: {
  variant?: EmptyStateVariant;
  title?: string;
  description?: string;
  primaryAction?: ReactNode;
  secondaryAction?: ReactNode;
  dataTestId?: string;
}) {
  const { t } = useTranslation('dashboard');
  const defaultTitle =
    variant === 'no-data'
      ? t('empty.noDataTitle', { defaultValue: 'No data yet' })
      : variant === 'no-results'
        ? t('empty.noResultsTitle', { defaultValue: 'No results' })
        : t('empty.filteredEmptyTitle', { defaultValue: 'Nothing matches' });
  const defaultDesc =
    variant === 'no-data'
      ? t('empty.noDataDesc', { defaultValue: 'Get started by adding your first item.' })
      : variant === 'no-results'
        ? t('empty.noResultsDesc', { defaultValue: 'Try adjusting your search.' })
        : t('empty.filteredEmptyDesc', { defaultValue: 'Try clearing or changing your filters.' });

  return (
    <div
      data-testid={dataTestId}
      role="status"
      aria-live="polite"
      className="py-12 text-center"
    >
      <p className="text-lg font-semibold text-lx-ink">{title ?? defaultTitle}</p>
      <p className="mt-2 text-sm text-lx-ink-muted">{description ?? defaultDesc}</p>
      {(primaryAction || secondaryAction) && (
        <div className="mt-4 flex justify-center gap-2">
          {primaryAction}
          {secondaryAction}
        </div>
      )}
    </div>
  );
}
