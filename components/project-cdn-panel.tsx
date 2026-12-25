'use client';

import { useCallback, useEffect, useState } from 'react';
import { useEditorLocale, useEditorT } from '@/components/editor/use-editor-t';
import { PublishHint } from './publish-notice';

export type Insights = {
  cdn: {
    days: number;
    totalHits: number;
    versions: { version: string; hits: number; days: { day: string; hits: number }[] }[];
  };
  audit: {
    id: string;
    version: string;
    userId?: string | null;
    userEmail: string | null;
    userName: string | null;
    source: string;
    languages: string[];
    namespaces: string[];
    slices: number;
    createdAt: string;
  }[];
};

/** CDN downloads (30 days) and the publish audit log for a project. */
export function useInsights(projectId: string) {
  const [insights, setInsights] = useState<Insights | null>(null);
  const loadInsights = useCallback(async () => {
    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/insights?days=30`);
    if (!res.ok) return;
    setInsights((await res.json()) as Insights);
  }, [projectId]);
  return { insights, loadInsights };
}

/** The CDN stats & audit section. */
export function CdnStatsSection({ insights }: { insights: Insights | null }) {
  const t = useEditorT();
  const locale = useEditorLocale();
  return (
    <div className="space-y-8">
      <section className="bg-white dark:bg-lx-surface border border-lx-line rounded-xl p-6">
        <h2 className="font-semibold text-lx-ink mb-1">{t('cdnPanel.downloadsTitle')}</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mb-4">
          {t('cdnPanel.downloadsIntroBefore')}{' '}
          <code className="text-xs bg-slate-100 dark:bg-lx-surface-subtle px-1 rounded">
            /cdn/…
          </code>{' '}
          {t('cdnPanel.downloadsIntroAfter')}
        </p>
        {!insights ? (
          <p className="text-slate-600 dark:text-slate-300 text-sm">{t('cdnPanel.loading')}</p>
        ) : (
          <>
            <p className="text-3xl font-bold text-lx-ink mb-4">
              {insights.cdn.totalHits.toLocaleString(locale)}{' '}
              <span className="text-base font-medium text-slate-500 dark:text-slate-400">
                {t('cdnPanel.hits')}
              </span>
            </p>
            {insights.cdn.versions.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {t('cdnPanel.noTraffic')}
              </p>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-left text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="pb-2 font-medium">{t('cdnPanel.colVersion')}</th>
                    <th className="pb-2 font-medium">{t('cdnPanel.colHits')}</th>
                    <th className="pb-2 font-medium">{t('cdnPanel.colByDay')}</th>
                  </tr>
                </thead>
                <tbody>
                  {insights.cdn.versions.map((v) => (
                    <tr key={v.version} className="border-t border-slate-100 dark:border-lx-line">
                      <td className="py-2 font-mono text-xs">{v.version}</td>
                      <td className="py-2 font-semibold">{v.hits.toLocaleString(locale)}</td>
                      <td className="py-2 text-xs text-slate-500 dark:text-slate-400">
                        {v.days
                          .slice(0, 7)
                          .map((d) => `${d.day}: ${d.hits}`)
                          .join(' · ')}
                        {v.days.length > 7 ? ' …' : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </section>

      <section className="bg-white dark:bg-lx-surface border border-lx-line rounded-xl p-6">
        <h2 className="font-semibold text-lx-ink mb-1">{t('cdnPanel.auditTitle')}</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mb-4">
          {t('cdnPanel.auditIntro')}
        </p>
        {!insights?.audit?.length ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">{t('cdnPanel.noAudit')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="pb-2 font-medium">{t('cdnPanel.colWhen')}</th>
                  <th className="pb-2 font-medium">{t('cdnPanel.colVersion')}</th>
                  <th className="pb-2 font-medium">{t('cdnPanel.colWho')}</th>
                  <th className="pb-2 font-medium">{t('cdnPanel.colSource')}</th>
                  <th className="pb-2 font-medium">{t('cdnPanel.colScope')}</th>
                </tr>
              </thead>
              <tbody>
                {insights.audit.map((e) => (
                  <tr
                    key={e.id}
                    className="border-t border-slate-100 dark:border-lx-line align-top"
                  >
                    <td className="py-2 text-xs text-lx-ink-muted whitespace-nowrap">
                      {new Date(e.createdAt).toLocaleString(locale)}
                    </td>
                    <td className="py-2 font-mono text-xs">{e.version}</td>
                    <td className="py-2">
                      <div className="font-medium">{e.userName || '—'}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {e.userEmail || e.userId || t('cdnPanel.apiKey')}
                      </div>
                    </td>
                    <td className="py-2 capitalize text-xs">{e.source}</td>
                    <td className="py-2 text-xs text-lx-ink-muted">
                      {e.languages?.join(', ')} · {e.namespaces?.join(', ')} ·{' '}
                      {t('cdnPanel.slices', { count: e.slices })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

/** Editor v2 route `/projects/:id/cdn`: the section with its own data. */
export function ProjectCdnPanel({ projectId }: { projectId: string }) {
  const { insights, loadInsights } = useInsights(projectId);
  useEffect(() => {
    void loadInsights();
  }, [loadInsights]);
  return (
    <div data-testid="cdn-panel" className="w-full">
      <PublishHint />
      <CdnStatsSection insights={insights} />
    </div>
  );
}
