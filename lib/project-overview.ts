import prisma from '@/lib/prisma';
import { publicCdnBase } from '@/lib/cdn-paths';
import { classifyRow } from '@/lib/editor-v2/status-filter';

export type OverviewLanguageProgress = {
  code: string;
  name: string;
  totalKeys: number;
  reviewed: number;
  needsReview: number;
  draft: number;
  missing: number;
  reviewedPct: number;
};

export type OverviewReleaseSummary = {
  id: string;
  name: string;
  status: 'open' | 'frozen';
  frozenAt: string | null;
  keyCount: number;
  isLive: boolean;
  lastPublishedAt: string | null;
};

export type ProjectOverviewData = {
  projectId: string;
  projectName: string;
  referenceLng: string;
  totalKeys: number;
  sourceFilledKeys: number;
  /** Number of published Base manifests (revision counter v1, v2, ...). */
  publicationCount: number;
  /** Display revision string like "v12", or null when never published. */
  liveRevision: string | null;
  /** Version tag of latest publish (e.g. "production"). */
  liveVersion: string;
  lastPublishedAt: string | null;
  lastPublishedEntryCount: number;
  /** Count of active translations ready to publish (first publish: all publishable; after publish: changed since last publish). */
  readyToPublishCount: number;
  /** Count of approved active translations changed since last publish (or all approved when never published). */
  unpublishedApprovedCount: number;
  /** UX-02: keys with at least one non-draft, non-empty value (any language, source included). */
  publishableKeyCount: number;
  /** UX-02: keys with at least one unpublished active change since the last publish. */
  changedKeyCount: number;
  /** UX-02: languages (source included) with at least one unpublished active change since the last publish. */
  changedLanguageCount: number;
  /** UX-02: project languages including the source language. */
  totalLanguageCount: number;
  /** Total counts for the Publish dialog. */
  publishSummary: {
    publishableAll: number;
    publishableApproved: number;
    draft: number;
    unreviewed: number;
  };
  /** Aggregate target-language counts. */
  targetStats: {
    totalSlots: number;
    reviewed: number;
    needsReview: number;
    draft: number;
    missing: number;
    filled: number;
    overallReviewedPct: number;
  };
  languages: OverviewLanguageProgress[];
  activeReleases: OverviewReleaseSummary[];
  activeVariantCount: number;
  staleVariantOverrideCount: number;
  openQualityIssuesCount: number;
  cdnBase: string;
  firstNamespace: string;
};

export function buildCdnSliceTemplate(
  cdnBase: string,
  projectId: string,
  version: string,
  lng: string,
  ns: string,
): string {
  return `${cdnBase.replace(/\/$/, '')}/${projectId}/${version}/${lng}/${ns}.json`;
}

export function buildSdkSnippet(opts: {
  projectId: string;
  cdnBase: string;
  version?: string;
  referenceLng?: string;
  firstNamespace?: string;
}): string {
  const version = opts.version || 'production';
  const fallbackLng = opts.referenceLng || 'en';
  const ns = opts.firstNamespace || 'common';
  return [
    `import { createLexiSyncI18n } from 'lexisync-react';`,
    '',
    `export const i18n = createLexiSyncI18n({`,
    `  projectId: '${opts.projectId}',`,
    `  cdnUrl: '${opts.cdnBase.replace(/\/$/, '')}',`,
    `  version: '${version}',`,
    `  fallbackLng: '${fallbackLng}',`,
    `  ns: ['${ns}'],`,
    `});`,
  ].join('\n');
}

/**
 * UX-01: load all overview metrics for /projects/[projectId] in parallel.
 */
export async function loadProjectOverview(projectId: string): Promise<ProjectOverviewData> {
  const project = await prisma.project.findUniqueOrThrow({
    where: { id: projectId },
    select: { id: true, name: true, referenceLng: true },
  });
  const referenceLng = project.referenceLng || 'en';

  const [
    totalKeys,
    projectLanguages,
    translations,
    publicationCount,
    latestManifest,
    releases,
    activeVariantCount,
    staleVariantOverrideCount,
    openQualityIssuesCount,
    firstNsRow,
  ] = await Promise.all([
    prisma.key.count({ where: { namespace: { projectId } } }),
    prisma.projectLanguage.findMany({
      where: { projectId },
      select: { code: true, name: true },
      orderBy: { code: 'asc' },
    }),
    prisma.translation.findMany({
      where: { key: { namespace: { projectId } } },
      select: {
        keyId: true,
        languageCode: true,
        value: true,
        stale: true,
        origin: true,
        reviewStatus: true,
        contentStatus: true,
        updatedAt: true,
      },
    }),
    prisma.publicationManifest.count({
      where: { projectId, status: 'published', variantSlug: '' },
    }),
    prisma.publicationManifest.findFirst({
      where: { projectId, status: 'published', variantSlug: '' },
      orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
      select: {
        id: true,
        version: true,
        publishedAt: true,
        createdAt: true,
        entryCount: true,
      },
    }),
    prisma.sourceRelease.findMany({
      where: { projectId, status: { in: ['open', 'frozen'] } },
      orderBy: { createdAt: 'desc' },
      take: 8,
      select: {
        id: true,
        name: true,
        status: true,
        frozenAt: true,
        _count: { select: { keys: true } },
        manifests: {
          where: { status: 'published', variantSlug: '' },
          orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
          take: 1,
          select: { publishedAt: true, createdAt: true },
        },
      },
    }),
    prisma.variant.count({ where: { projectId, archivedAt: null } }),
    prisma.variantOverride.count({
      where: { variant: { projectId, archivedAt: null }, stale: true },
    }),
    prisma.qualityIssue.count({ where: { projectId, status: 'open' } }),
    prisma.namespace.findFirst({
      where: { projectId },
      orderBy: { name: 'asc' },
      select: { name: true },
    }),
  ]);

  const langNames = new Map<string, string>();
  for (const l of projectLanguages) {
    langNames.set(l.code, l.name || l.code);
  }

  type Bucket = {
    reviewed: number;
    needsReview: number;
    draft: number;
    filled: number;
  };
  const buckets = new Map<string, Bucket>();
  const ensure = (code: string): Bucket => {
    let b = buckets.get(code);
    if (!b) {
      b = { reviewed: 0, needsReview: 0, draft: 0, filled: 0 };
      buckets.set(code, b);
    }
    return b;
  };

  for (const l of projectLanguages) {
    if (l.code !== referenceLng) ensure(l.code);
  }

  const lastPublishedDate = latestManifest?.publishedAt ?? latestManifest?.createdAt ?? null;
  let sourceFilledKeys = 0;
  let publishableAll = 0;
  let publishableApproved = 0;
  let draftTotal = 0;
  let changedActiveSincePublish = 0;
  let changedApprovedSincePublish = 0;
  const publishableKeys = new Set<string>();
  const changedKeys = new Set<string>();
  const changedLanguages = new Set<string>();

  for (const row of translations) {
    const isSource = row.languageCode === referenceLng;
    const hasValue = !!row.value && row.value.trim().length > 0;
    const status = classifyRow(row, isSource);

    if (hasValue) {
      if (row.contentStatus === 'draft') {
        draftTotal += 1;
      } else {
        publishableAll += 1;
        publishableKeys.add(row.keyId);
        const isApproved =
          isSource || row.reviewStatus === 'approved' || row.origin === 'reference';
        if (isApproved) publishableApproved += 1;
        if (!lastPublishedDate || row.updatedAt > lastPublishedDate) {
          changedActiveSincePublish += 1;
          changedKeys.add(row.keyId);
          changedLanguages.add(row.languageCode);
          if (isApproved) changedApprovedSincePublish += 1;
        }
      }
    }

    if (isSource) {
      if (hasValue) sourceFilledKeys += 1;
      continue;
    }

    const b = ensure(row.languageCode);
    if (status === 'reviewed') {
      b.reviewed += 1;
      b.filled += 1;
    } else if (status === 'needs_review') {
      b.needsReview += 1;
      b.filled += 1;
    } else if (status === 'draft') {
      b.draft += 1;
      b.filled += 1;
    }
  }

  const languages: OverviewLanguageProgress[] = [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([code, b]) => {
      const missing = Math.max(0, totalKeys - b.filled);
      const reviewedPct = totalKeys > 0 ? Math.floor((b.reviewed / totalKeys) * 100) : 0;
      return {
        code,
        name: langNames.get(code) || code,
        totalKeys,
        reviewed: b.reviewed,
        needsReview: b.needsReview,
        draft: b.draft,
        missing,
        reviewedPct,
      };
    });

  const totalSlots = languages.length * totalKeys;
  const targetReviewed = languages.reduce((s, l) => s + l.reviewed, 0);
  const targetNeedsReview = languages.reduce((s, l) => s + l.needsReview, 0);
  const targetDraft = languages.reduce((s, l) => s + l.draft, 0);
  const targetMissing = languages.reduce((s, l) => s + l.missing, 0);
  const targetFilled = totalSlots - targetMissing;
  const overallReviewedPct = totalSlots > 0 ? Math.floor((targetReviewed / totalSlots) * 100) : 0;

  const activeReleases: OverviewReleaseSummary[] = releases.map((r) => {
    const m = r.manifests[0];
    const publishedAt = m?.publishedAt ?? m?.createdAt ?? null;
    return {
      id: r.id,
      name: r.name,
      status: r.status === 'frozen' ? 'frozen' : 'open',
      frozenAt: r.frozenAt ? r.frozenAt.toISOString() : null,
      keyCount: r._count.keys,
      isLive: !!m,
      lastPublishedAt: publishedAt ? publishedAt.toISOString() : null,
    };
  });

  return {
    projectId: project.id,
    projectName: project.name,
    referenceLng,
    totalKeys,
    sourceFilledKeys,
    publicationCount,
    liveRevision: publicationCount > 0 ? `v${publicationCount}` : null,
    liveVersion: latestManifest?.version || 'production',
    lastPublishedAt: lastPublishedDate ? lastPublishedDate.toISOString() : null,
    lastPublishedEntryCount: latestManifest?.entryCount ?? 0,
    readyToPublishCount: publicationCount > 0 ? changedActiveSincePublish : publishableAll,
    unpublishedApprovedCount:
      publicationCount > 0 ? changedApprovedSincePublish : publishableApproved,
    publishableKeyCount: publishableKeys.size,
    changedKeyCount: changedKeys.size,
    changedLanguageCount: changedLanguages.size,
    totalLanguageCount: new Set([...projectLanguages.map((l) => l.code), referenceLng]).size,
    publishSummary: {
      publishableAll,
      publishableApproved,
      draft: draftTotal,
      unreviewed: Math.max(0, publishableAll - publishableApproved),
    },
    targetStats: {
      totalSlots,
      reviewed: targetReviewed,
      needsReview: targetNeedsReview,
      draft: targetDraft,
      missing: targetMissing,
      filled: targetFilled,
      overallReviewedPct,
    },
    languages,
    activeReleases,
    activeVariantCount,
    staleVariantOverrideCount,
    openQualityIssuesCount,
    cdnBase: publicCdnBase(),
    firstNamespace: firstNsRow?.name || 'common',
  };
}
