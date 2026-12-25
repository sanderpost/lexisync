'use client';

import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  ChevronRight,
  CheckCircle2,
  Circle,
  Copy,
  Globe,
  Layers,
  Rocket,
  Sparkles,
} from 'lucide-react';
import type { ProjectOverviewData } from '@/lib/project-overview';
import { buildCdnSliceTemplate, buildSdkSnippet } from '@/lib/project-overview-format';
import { PublishDialog } from '@/components/editor/publish-dialog';
import { ProjectTabHeader } from '@/components/editor/project-tabs';
import { useEditorLocale, useEditorT } from '@/components/editor/use-editor-t';

/** UX-02: clickable KPI card affordance (light + dark). */
const kpiLinkClass =
  'group relative block rounded-xl border border-lx-line bg-white p-4 transition-colors hover:border-lx-line-strong hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-lx-accent dark:bg-lx-surface dark:hover:bg-lx-surface-hover';
const kpiChevronClass =
  'absolute right-3 top-3 text-lx-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-lx-ink';

function formatTimestamp(iso: string | null, locale: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(d);
}

/**
 * UX-01: Project Overview landing tab (/projects/[projectId]).
 * Shows CDN & live status, headline KPIs, state-adaptive workflow/next actions,
 * active Source Releases (when present), and per-language progress with deep links.
 */
export function ProjectOverviewDashboard({
  initialData,
  canPublish = true,
}: {
  initialData: ProjectOverviewData;
  canPublish?: boolean;
}) {
  const t = useEditorT();
  const locale = useEditorLocale();
  const [data, setData] = useState<ProjectOverviewData>(initialData);
  const [publishOpen, setPublishOpen] = useState(false);
  const [copiedTarget, setCopiedTarget] = useState<'hero' | 'checklist' | null>(null);

  const projectId = data.projectId;
  const translationsHref = `/projects/${encodeURIComponent(projectId)}/translations`;
  const variantsHref = `/projects/${encodeURIComponent(projectId)}/variants`;
  const qualityHref = `/projects/${encodeURIComponent(projectId)}/quality`;
  const releasesHref = `/projects/${encodeURIComponent(projectId)}/releases`;
  const settingsLangHref = `/projects/${encodeURIComponent(projectId)}/settings?section=languages`;

  const isLive = data.publicationCount > 0;
  const hasUnpublished = isLive && data.readyToPublishCount > 0;

  const sdkSnippet = useMemo(
    () =>
      buildSdkSnippet({
        projectId: data.projectId,
        cdnBase: data.cdnBase,
        version: data.liveVersion,
        referenceLng: data.referenceLng,
        firstNamespace: data.firstNamespace,
      }),
    [data.projectId, data.cdnBase, data.liveVersion, data.referenceLng, data.firstNamespace],
  );

  const cdnSampleUrl = useMemo(
    () =>
      buildCdnSliceTemplate(
        data.cdnBase,
        data.projectId,
        data.liveVersion,
        data.referenceLng,
        data.firstNamespace,
      ),
    [data.cdnBase, data.projectId, data.liveVersion, data.referenceLng, data.firstNamespace],
  );

  const refreshOverview = useCallback(async () => {
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/overview`, {
        cache: 'no-store',
      });
      if (res.ok) {
        const next = (await res.json()) as ProjectOverviewData;
        setData(next);
      }
    } catch {
      // Keep current state if refresh fails transiently.
    }
  }, [projectId]);

  const copySnippet = useCallback(
    async (target: 'hero' | 'checklist') => {
      try {
        await navigator.clipboard.writeText(sdkSnippet);
        setCopiedTarget(target);
        window.setTimeout(() => setCopiedTarget((cur) => (cur === target ? null : cur)), 2000);
      } catch {
        // Ignore clipboard errors in restricted environments.
      }
    },
    [sdkSnippet],
  );

  // UX-02: incomplete = every target item that is not reviewed.
  const incompleteCount =
    data.targetStats.needsReview + data.targetStats.draft + data.targetStats.missing;
  const incompleteByLanguage = data.languages
    .map((l) => ({ code: l.code, count: l.needsReview + l.draft + l.missing }))
    .filter((l) => l.count > 0)
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
  const singleTargetLang = data.languages.length === 1 ? data.languages[0].code : null;
  const withLang = (href: string, lang: string | null) =>
    lang ? `${href}&lang=${encodeURIComponent(lang)}` : href;

  const previouslyPublished = !!data.lastPublishedAt;
  const readyKeyCount = previouslyPublished ? data.changedKeyCount : data.publishableKeyCount;
  const readySubline = !previouslyPublished
    ? t('overview.kpiLanguageCount', { count: data.totalLanguageCount })
    : data.changedLanguageCount > 0
      ? t('overview.kpiLanguagesChanged', { count: data.changedLanguageCount })
      : t('overview.kpiAllLive');

  const ofKeys = t('overview.kpiOfKeys', { count: data.totalKeys });
  const incompleteSubline =
    incompleteCount === 0
      ? t('overview.kpiAllKeysComplete', { count: data.totalKeys })
      : incompleteByLanguage.length === 1
        ? `${ofKeys} · ${t('overview.kpiIncompleteInLang', {
            count: incompleteByLanguage[0].count,
            lang: incompleteByLanguage[0].code,
          })}`
        : `${ofKeys} · ${incompleteByLanguage
            .slice(0, 2)
            .map((l) => `${l.code} (${l.count})`)
            .join(', ')}${
            incompleteByLanguage.length > 2 ? `, +${incompleteByLanguage.length - 2}` : ''
          }`;
  const incompleteHref = withLang(
    `${translationsHref}?status=incomplete`,
    incompleteByLanguage.length === 1 ? incompleteByLanguage[0].code : null,
  );

  const reviewedHref = withLang(
    `${translationsHref}?status=${
      data.targetStats.needsReview > 0
        ? 'needs_review'
        : data.targetStats.overallReviewedPct < 100
          ? 'incomplete'
          : 'reviewed'
    }`,
    singleTargetLang,
  );
  const reviewedSubline = `${t('overview.kpiKeyCount', { count: data.totalKeys })} · ${t(
    'overview.kpiTargetLanguageCount',
    { count: data.languages.length },
  )}`;

  // Needs-attention items for live projects (only non-zero items).
  const attentionItems = useMemo(() => {
    if (!isLive) return [];
    const items: Array<{
      id: string;
      label: string;
      count: number;
      href?: string;
      onAction?: () => void;
      actionLabel: string;
    }> = [];
    if (data.targetStats.needsReview > 0) {
      items.push({
        id: 'needs-review',
        label: t('overview.attentionNeedsReview', { count: data.targetStats.needsReview }),
        count: data.targetStats.needsReview,
        href: `${translationsHref}?status=needs_review`,
        actionLabel: t('overview.attentionReviewAction'),
      });
    }
    if (data.targetStats.draft > 0) {
      items.push({
        id: 'drafts',
        label: t('overview.attentionDrafts', { count: data.targetStats.draft }),
        count: data.targetStats.draft,
        href: `${translationsHref}?status=draft`,
        actionLabel: t('overview.attentionReviewAction'),
      });
    }
    if (data.targetStats.missing > 0) {
      items.push({
        id: 'missing',
        label: t('overview.attentionMissing', { count: data.targetStats.missing }),
        count: data.targetStats.missing,
        href: `${translationsHref}?status=missing`,
        actionLabel: t('overview.attentionTranslateAction'),
      });
    }
    if (data.activeVariantCount > 0 && data.staleVariantOverrideCount > 0) {
      items.push({
        id: 'stale-variants',
        label: t('overview.attentionStaleVariants', { count: data.staleVariantOverrideCount }),
        count: data.staleVariantOverrideCount,
        href: variantsHref,
        actionLabel: t('overview.attentionVariantsAction'),
      });
    }
    if (data.openQualityIssuesCount > 0) {
      items.push({
        id: 'quality',
        label: t('overview.attentionQuality', { count: data.openQualityIssuesCount }),
        count: data.openQualityIssuesCount,
        href: qualityHref,
        actionLabel: t('overview.attentionQualityAction'),
      });
    }
    if (data.unpublishedApprovedCount > 0) {
      items.push({
        id: 'unpublished',
        label: t('overview.attentionUnpublished', { count: data.unpublishedApprovedCount }),
        count: data.unpublishedApprovedCount,
        onAction: canPublish ? () => setPublishOpen(true) : undefined,
        actionLabel: t('publish'),
      });
    }
    return items;
  }, [
    isLive,
    data.targetStats.needsReview,
    data.targetStats.draft,
    data.targetStats.missing,
    data.activeVariantCount,
    data.staleVariantOverrideCount,
    data.openQualityIssuesCount,
    data.unpublishedApprovedCount,
    translationsHref,
    variantsHref,
    qualityHref,
    canPublish,
    t,
  ]);

  const checklistSteps = useMemo(() => {
    const step1Done = data.totalKeys > 0 && data.sourceFilledKeys > 0;
    const step2Done = data.languages.length > 0 && data.targetStats.filled > 0;
    const step3Done =
      data.languages.length > 0 &&
      data.targetStats.reviewed > 0 &&
      data.targetStats.draft === 0 &&
      data.targetStats.needsReview === 0;
    return [
      {
        id: 'keys',
        done: step1Done,
        title: t('overview.stepKeysTitle'),
        description: t('overview.stepKeysDesc'),
        href: translationsHref,
        cta: t('overview.stepKeysAction'),
        cliHint: 'npx lexisync sync',
      },
      {
        id: 'translate',
        done: step2Done,
        title: t('overview.stepTranslateTitle'),
        description: t('overview.stepTranslateDesc'),
        href: translationsHref,
        cta: t('overview.stepTranslateAction'),
      },
      {
        id: 'review',
        done: step3Done,
        title: t('overview.stepReviewTitle'),
        description: t('overview.stepReviewDesc'),
        href: `${translationsHref}?status=incomplete`,
        cta: t('overview.stepReviewAction'),
      },
      {
        id: 'publish',
        done: isLive,
        title: t('overview.stepPublishTitle'),
        description: t('overview.stepPublishDesc'),
        onAction: canPublish ? () => setPublishOpen(true) : undefined,
        cta: t('publish'),
      },
    ];
  }, [
    data.totalKeys,
    data.sourceFilledKeys,
    data.languages.length,
    data.targetStats.filled,
    data.targetStats.reviewed,
    data.targetStats.draft,
    data.targetStats.needsReview,
    isLive,
    translationsHref,
    canPublish,
    t,
  ]);

  const statusBadge = !isLive
    ? {
        label: t('overview.statusNotPublished'),
        className:
          'border-slate-200 bg-slate-100 text-slate-700 dark:border-lx-line dark:bg-lx-canvas dark:text-slate-300',
        dotClass: 'bg-slate-400',
      }
    : hasUnpublished
      ? {
          label: t('overview.statusLiveUnpublished'),
          className:
            'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300',
          dotClass: 'bg-amber-500',
        }
      : {
          label: t('overview.statusLive'),
          className:
            'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300',
          dotClass: 'bg-emerald-500',
        };

  return (
    <div data-testid="project-section-overview" className="flex min-h-0 flex-col">
      <ProjectTabHeader
        projectId={data.projectId}
        projectName={data.projectName}
        active="overview"
      />

      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
        {/* 1. CDN & Live Status Hero Card */}
        <section
          aria-labelledby="overview-cdn-heading"
          data-testid="overview-cdn-hero"
          className="rounded-xl border border-lx-line bg-white p-5 shadow-xs dark:bg-lx-surface"
        >
          <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <span
                  data-testid="overview-status-badge"
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusBadge.className}`}
                >
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 rounded-full ${statusBadge.dotClass}`}
                  />
                  {statusBadge.label}
                </span>
                {data.liveRevision && (
                  <span className="rounded-md border border-lx-line bg-slate-50 px-2 py-0.5 font-mono text-xs font-semibold text-lx-ink dark:bg-lx-canvas">
                    {data.liveRevision}
                  </span>
                )}
                {data.activeReleases.length > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-lx-line bg-slate-50 px-2 py-0.5 text-xs text-lx-ink-muted dark:bg-lx-canvas">
                    <Layers size={12} aria-hidden="true" />
                    {t('overview.activeReleasesCount', { count: data.activeReleases.length })}
                  </span>
                )}
              </div>

              <h1 id="overview-cdn-heading" className="text-lg font-semibold text-lx-ink">
                {data.projectName}
              </h1>

              <p className="text-xs text-lx-ink-muted">
                {isLive
                  ? t('overview.heroLiveMeta', {
                      revision: data.liveRevision ?? data.liveVersion,
                      date: formatTimestamp(data.lastPublishedAt, locale),
                    })
                  : t('overview.heroUnpublishedMeta')}
                {isLive && data.unpublishedApprovedCount > 0 && (
                  <span className="ml-1.5 font-medium text-amber-700 dark:text-amber-300">
                    · {t('overview.heroPendingChanges', { count: data.unpublishedApprovedCount })}
                  </span>
                )}
              </p>

              <p className="truncate font-mono text-[11px] text-lx-ink-muted" title={cdnSampleUrl}>
                {cdnSampleUrl}
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="overview-copy-snippet-btn"
                onClick={() => void copySnippet('hero')}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-lx-line bg-white px-3 text-xs font-medium text-lx-ink hover:bg-slate-50 dark:bg-lx-surface-subtle dark:hover:bg-lx-surface-hover"
              >
                {copiedTarget === 'hero' ? (
                  <Check size={14} aria-hidden="true" />
                ) : (
                  <Copy size={14} aria-hidden="true" />
                )}
                {copiedTarget === 'hero'
                  ? t('overview.copiedSnippet')
                  : t('overview.copySnippetAction')}
              </button>
              {canPublish && (
                <button
                  type="button"
                  data-testid="overview-publish-btn"
                  onClick={() => setPublishOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-lx-accent px-4 text-xs font-medium text-lx-accent-ink hover:opacity-95"
                >
                  <Rocket size={14} aria-hidden="true" />
                  {t('publish')}
                </button>
              )}
            </div>
          </div>
        </section>

        {/* 2. Headline KPIs */}
        <section
          aria-label={t('overview.kpisLabel')}
          data-testid="overview-kpis"
          className="grid grid-cols-2 gap-3 lg:grid-cols-4"
        >
          <div className="rounded-xl border border-lx-line bg-white p-4 dark:bg-lx-surface">
            <p className="text-xs font-medium text-lx-ink-muted">{t('overview.kpiLiveRevision')}</p>
            <p className="mt-1.5 font-mono text-2xl font-semibold text-lx-ink">
              {data.liveRevision ?? '—'}
            </p>
            <p className="mt-1 text-[11px] text-lx-ink-muted">
              {isLive
                ? t('overview.kpiEntriesCount', { count: data.lastPublishedEntryCount })
                : t('overview.kpiNotLiveYet')}
            </p>
          </div>

          <Link href={translationsHref} data-testid="overview-kpi-ready" className={kpiLinkClass}>
            <ChevronRight size={14} aria-hidden="true" className={kpiChevronClass} />
            <p className="pr-4 text-xs font-medium text-lx-ink-muted">
              {t('overview.kpiReadyToPublish')}
            </p>
            <p
              data-testid="overview-kpi-ready-value"
              className="mt-1.5 text-2xl font-semibold tabular-nums text-lx-ink"
            >
              {t('overview.kpiKeyCount', { count: readyKeyCount })}
            </p>
            <p
              data-testid="overview-kpi-ready-subline"
              className="mt-1 text-[11px] text-lx-ink-muted"
            >
              {readySubline}
            </p>
          </Link>

          <Link
            href={incompleteHref}
            data-testid="overview-kpi-incomplete"
            className={kpiLinkClass}
          >
            <ChevronRight size={14} aria-hidden="true" className={kpiChevronClass} />
            <p className="pr-4 text-xs font-medium text-lx-ink-muted">
              {t('overview.kpiIncomplete')}
            </p>
            <p
              data-testid="overview-kpi-incomplete-value"
              className="mt-1.5 text-2xl font-semibold tabular-nums text-lx-ink"
            >
              {incompleteCount}
            </p>
            <p
              data-testid="overview-kpi-incomplete-subline"
              className="mt-1 text-[11px] text-lx-ink-muted"
            >
              {incompleteSubline}
            </p>
          </Link>

          <Link href={reviewedHref} data-testid="overview-kpi-reviewed" className={kpiLinkClass}>
            <ChevronRight size={14} aria-hidden="true" className={kpiChevronClass} />
            <p className="pr-4 text-xs font-medium text-lx-ink-muted">
              {t('overview.kpiReviewedPct')}
            </p>
            <p className="mt-1.5 text-2xl font-semibold tabular-nums text-lx-ink">
              {data.targetStats.overallReviewedPct}%
            </p>
            <p
              data-testid="overview-kpi-reviewed-subline"
              className="mt-1 text-[11px] text-lx-ink-muted"
            >
              {reviewedSubline}
            </p>
          </Link>
        </section>

        {/* 3. State-adaptive Workflow / Next Actions */}
        <section
          aria-labelledby="overview-workflow-heading"
          data-testid="overview-workflow"
          className="rounded-xl border border-lx-line bg-white p-5 dark:bg-lx-surface"
        >
          {!isLive ? (
            <div data-testid="overview-checklist" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 id="overview-workflow-heading" className="text-sm font-semibold text-lx-ink">
                    {t('overview.checklistTitle')}
                  </h2>
                  <p className="mt-0.5 text-xs text-lx-ink-muted">
                    {t('overview.checklistSubtitle')}
                  </p>
                </div>
                <Link
                  href={translationsHref}
                  className="inline-flex items-center gap-1 text-xs font-medium text-lx-accent-text hover:underline"
                >
                  {t('overview.openEditorLink')}
                  <ArrowRight size={13} aria-hidden="true" />
                </Link>
              </div>

              <ol className="divide-y divide-lx-line rounded-lg border border-lx-line bg-slate-50 dark:bg-lx-canvas">
                {checklistSteps.map((step, idx) => (
                  <li
                    key={step.id}
                    data-testid={`overview-step-${step.id}`}
                    className="flex flex-col gap-2.5 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-start gap-3">
                      <span className="mt-0.5 shrink-0">
                        {step.done ? (
                          <CheckCircle2
                            size={18}
                            className="text-emerald-600 dark:text-emerald-400"
                            aria-hidden="true"
                          />
                        ) : (
                          <Circle size={18} className="text-lx-ink-muted" aria-hidden="true" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-lx-ink">
                          {idx + 1}. {step.title}
                        </p>
                        <p className="mt-0.5 text-xs text-lx-ink-muted">{step.description}</p>
                        {step.cliHint && (
                          <p className="mt-1 font-mono text-[11px] text-lx-ink-muted">
                            {t('overview.cliSyncHint', { cmd: step.cliHint })}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="shrink-0 pl-7 sm:pl-0">
                      {step.href ? (
                        <Link
                          href={step.href}
                          className="inline-flex items-center gap-1 rounded-md border border-lx-line bg-white px-2.5 py-1.5 text-xs font-medium text-lx-ink hover:bg-slate-50 dark:bg-lx-surface dark:hover:bg-lx-surface-hover"
                        >
                          {step.cta}
                          <ArrowRight size={12} aria-hidden="true" />
                        </Link>
                      ) : step.onAction ? (
                        <button
                          type="button"
                          onClick={step.onAction}
                          className="inline-flex items-center gap-1 rounded-md bg-lx-accent px-3 py-1.5 text-xs font-medium text-lx-accent-ink hover:opacity-95"
                        >
                          {step.cta}
                        </button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ol>

              {/* Prefilled SDK snippet for first publish */}
              <div className="rounded-lg border border-lx-line bg-slate-50 p-3.5 dark:bg-lx-canvas">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-lx-ink">
                    {t('overview.sdkQuickstartTitle')}
                  </span>
                  <button
                    type="button"
                    data-testid="overview-checklist-copy-sdk"
                    onClick={() => void copySnippet('checklist')}
                    className="inline-flex items-center gap-1 rounded border border-lx-line bg-white px-2 py-0.5 text-xs font-medium text-lx-ink hover:bg-slate-50 dark:bg-lx-surface dark:hover:bg-lx-surface-hover"
                  >
                    {copiedTarget === 'checklist' ? <Check size={12} /> : <Copy size={12} />}
                    {copiedTarget === 'checklist'
                      ? t('overview.copiedSnippet')
                      : t('overview.copySnippetAction')}
                  </button>
                </div>
                <pre className="mt-2 overflow-x-auto font-mono text-[11px] leading-relaxed text-lx-ink">
                  {sdkSnippet}
                </pre>
              </div>
            </div>
          ) : (
            <div data-testid="overview-attention" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="overview-workflow-heading" className="text-sm font-semibold text-lx-ink">
                  {t('overview.attentionTitle')}
                </h2>
                <Link
                  href={translationsHref}
                  className="inline-flex items-center gap-1 text-xs font-medium text-lx-accent-text hover:underline"
                >
                  {t('overview.openEditorLink')}
                  <ArrowRight size={13} aria-hidden="true" />
                </Link>
              </div>

              {attentionItems.length === 0 ? (
                <div
                  data-testid="overview-all-caught-up"
                  className="flex items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200"
                >
                  <Sparkles
                    size={16}
                    className="shrink-0 text-emerald-600 dark:text-emerald-400"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-semibold">{t('overview.allCaughtUpTitle')}</p>
                    <p className="mt-0.5 text-[11px] opacity-90">
                      {t('overview.allCaughtUpSubtitle')}
                    </p>
                  </div>
                </div>
              ) : (
                <ul className="divide-y divide-lx-line rounded-lg border border-lx-line bg-slate-50 dark:bg-lx-canvas">
                  {attentionItems.map((item) => (
                    <li
                      key={item.id}
                      data-testid={`overview-attention-${item.id}`}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <AlertCircle
                          size={15}
                          className="shrink-0 text-amber-600 dark:text-amber-400"
                          aria-hidden="true"
                        />
                        <span className="truncate text-xs font-medium text-lx-ink">
                          {item.label}
                        </span>
                      </div>
                      {item.href ? (
                        <Link
                          href={item.href}
                          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-lx-line bg-white px-2.5 py-1 text-xs font-medium text-lx-ink hover:bg-slate-50 dark:bg-lx-surface dark:hover:bg-lx-surface-hover"
                        >
                          {item.actionLabel}
                          <ArrowRight size={12} aria-hidden="true" />
                        </Link>
                      ) : item.onAction ? (
                        <button
                          type="button"
                          onClick={item.onAction}
                          className="inline-flex shrink-0 items-center gap-1 rounded-md bg-lx-accent px-2.5 py-1 text-xs font-medium text-lx-accent-ink hover:opacity-95"
                        >
                          {item.actionLabel}
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>

        {/* 4. Active Source Releases Summary (only shown when project has releases) */}
        {data.activeReleases.length > 0 && (
          <section
            aria-labelledby="overview-releases-heading"
            data-testid="overview-releases"
            className="rounded-xl border border-lx-line bg-white p-5 dark:bg-lx-surface"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 id="overview-releases-heading" className="text-sm font-semibold text-lx-ink">
                {t('overview.releasesTitle')}
              </h2>
              <Link
                href={releasesHref}
                className="inline-flex items-center gap-1 text-xs font-medium text-lx-accent-text hover:underline"
              >
                {t('overview.manageReleasesLink')}
                <ArrowRight size={13} aria-hidden="true" />
              </Link>
            </div>
            <ul className="mt-3 divide-y divide-lx-line rounded-lg border border-lx-line bg-slate-50 dark:bg-lx-canvas">
              {data.activeReleases.map((rel) => (
                <li
                  key={rel.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-lx-ink">{rel.name}</span>
                    <span className="rounded border border-lx-line bg-white px-1.5 py-0.5 text-[11px] text-lx-ink-muted dark:bg-lx-surface">
                      {rel.status === 'frozen'
                        ? t('overview.releaseFrozen')
                        : t('overview.releaseOpen')}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                        rel.isLive
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'bg-slate-200 text-slate-700 dark:bg-lx-surface-hover dark:text-slate-300'
                      }`}
                    >
                      {rel.isLive ? t('overview.releaseLive') : t('overview.releasePreview')}
                    </span>
                  </div>
                  <span className="text-lx-ink-muted">
                    {t('overview.releaseKeysCount', { count: rel.keyCount })}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* 5. Language Progress Section */}
        <section
          aria-labelledby="overview-languages-heading"
          data-testid="overview-language-progress"
          className="rounded-xl border border-lx-line bg-white p-5 dark:bg-lx-surface"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 id="overview-languages-heading" className="text-sm font-semibold text-lx-ink">
                {t('overview.languagesTitle')}
              </h2>
              <p className="mt-0.5 text-xs text-lx-ink-muted">
                {t('overview.languagesSubtitle', { source: data.referenceLng })}
              </p>
            </div>
            <Link
              href={settingsLangHref}
              className="inline-flex items-center gap-1 text-xs font-medium text-lx-accent-text hover:underline"
            >
              <Globe size={13} aria-hidden="true" />
              {t('overview.manageLanguagesLink')}
            </Link>
          </div>

          {data.languages.length === 0 ? (
            <div className="mt-4 rounded-lg border border-dashed border-lx-line bg-slate-50 p-5 text-center text-xs text-lx-ink-muted dark:bg-lx-canvas">
              <p>{t('overview.noTargetLanguages')}</p>
              <Link
                href={settingsLangHref}
                className="mt-2 inline-flex items-center gap-1 font-medium text-lx-accent-text hover:underline"
              >
                {t('overview.addTargetLanguageAction')}
                <ArrowRight size={12} aria-hidden="true" />
              </Link>
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-xs">
                <thead>
                  <tr className="border-b border-lx-line text-[11px] font-medium text-lx-ink-muted">
                    <th className="pb-2 pr-3">{t('overview.colLanguage')}</th>
                    <th className="w-2/5 pb-2 pr-4">{t('overview.colProgress')}</th>
                    <th className="pb-2 pr-3 text-right">{t('overview.colReviewed')}</th>
                    <th className="pb-2 pr-3 text-right">{t('overview.colDraft')}</th>
                    <th className="pb-2 text-right">{t('overview.colMissing')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-lx-line">
                  {data.languages.map((lang) => {
                    const total = Math.max(lang.totalKeys, 1);
                    const reviewedW = (lang.reviewed / total) * 100;
                    const needsReviewW = (lang.needsReview / total) * 100;
                    const draftW = (lang.draft / total) * 100;
                    const langParam = encodeURIComponent(lang.code);
                    return (
                      <tr key={lang.code} data-testid={`overview-lang-row-${lang.code}`}>
                        <td className="py-2.5 pr-3">
                          <Link
                            href={`${translationsHref}?lang=${langParam}`}
                            className="inline-flex items-center gap-2 font-medium text-lx-ink hover:text-lx-accent-text"
                          >
                            <span className="rounded border border-lx-line bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] dark:bg-lx-canvas">
                              {lang.code}
                            </span>
                            <span>{lang.name}</span>
                          </Link>
                        </td>
                        <td className="py-2.5 pr-4">
                          <div className="flex items-center gap-2">
                            <div
                              role="progressbar"
                              aria-valuenow={lang.reviewedPct}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-label={t('overview.langProgressAria', {
                                lang: lang.code,
                                pct: lang.reviewedPct,
                              })}
                              className="flex h-2 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-lx-canvas"
                            >
                              {reviewedW > 0 && (
                                <div
                                  className="h-full bg-emerald-500"
                                  style={{ width: `${reviewedW}%` }}
                                />
                              )}
                              {needsReviewW > 0 && (
                                <div
                                  className="h-full bg-sky-500"
                                  style={{ width: `${needsReviewW}%` }}
                                />
                              )}
                              {draftW > 0 && (
                                <div
                                  className="h-full bg-amber-400"
                                  style={{ width: `${draftW}%` }}
                                />
                              )}
                            </div>
                            <span className="w-9 shrink-0 text-right tabular-nums text-lx-ink-muted">
                              {lang.reviewedPct}%
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 text-right tabular-nums">
                          <Link
                            href={`${translationsHref}?lang=${langParam}&status=reviewed`}
                            data-testid={`overview-lang-${lang.code}-reviewed`}
                            className="font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                          >
                            {lang.reviewed}
                          </Link>
                        </td>
                        <td className="py-2.5 pr-3 text-right tabular-nums">
                          <Link
                            href={`${translationsHref}?lang=${langParam}&status=draft`}
                            data-testid={`overview-lang-${lang.code}-draft`}
                            className="font-medium text-amber-700 hover:underline dark:text-amber-400"
                          >
                            {lang.draft}
                          </Link>
                        </td>
                        <td className="py-2.5 text-right tabular-nums">
                          <Link
                            href={`${translationsHref}?lang=${langParam}&status=missing`}
                            data-testid={`overview-lang-${lang.code}-missing`}
                            className="font-medium text-slate-600 hover:underline dark:text-slate-300"
                          >
                            {lang.missing}
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <PublishDialog
        open={publishOpen}
        projectId={data.projectId}
        version={data.liveVersion}
        referenceLng={data.referenceLng}
        firstNamespace={data.firstNamespace}
        cdnBase={data.cdnBase}
        nextRevisionNumber={data.publicationCount + 1}
        counts={data.publishSummary}
        onClose={() => setPublishOpen(false)}
        onPublished={() => {
          void refreshOverview();
        }}
      />
    </div>
  );
}
