import prisma from '@/lib/prisma';
import {
  publishWithManifest,
  rollbackToManifest,
  type ManifestPublishResult,
  manifestCdnUrls,
} from '@/lib/publish-manifest';

export type PublishActor = {
  userId?: string | null;
  userEmail?: string | null;
  userName?: string | null;
  source?: 'dashboard' | 'api' | 'cli';
};

/** Full-catalog publish via manifest + outbox (reproducible, retry-safe). */
export async function publishWithAudit(
  projectId: string,
  version: string,
  actor: PublishActor = {},
  languages?: string[],
  opts?: { idempotencyKey?: string; onlyApproved?: boolean; variants?: string[]; force?: boolean },
): Promise<ManifestPublishResult & { eventId?: string }> {
  return publishWithManifest(projectId, version, actor, languages, {
    idempotencyKey: opts?.idempotencyKey,
    source: actor.source,
    onlyApproved: opts?.onlyApproved,
    variants: opts?.variants,
    force: opts?.force,
  });
}

export async function rollbackPublish(
  manifestId: string,
  actor: PublishActor = {},
  targetVersion?: string,
) {
  return rollbackToManifest(manifestId, actor, targetVersion);
}

export async function listPublishEvents(projectId: string, limit = 50) {
  const rows = await prisma.publishEvent.findMany({
    where: { projectId },
    orderBy: { createdAt: 'desc' },
    take: Math.min(limit, 200),
  });
  return rows.map((r) => ({
    id: r.id,
    version: r.version,
    variantSlug: r.variantSlug,
    userId: r.userId,
    userEmail: r.userEmail,
    userName: r.userName,
    source: r.source,
    languages: r.languages,
    namespaces: r.namespaces,
    slices: r.slices,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function listManifests(projectId: string, limit = 30) {
  const rows = await prisma.publicationManifest.findMany({
    where: { projectId },
    orderBy: { createdAt: 'desc' },
    take: Math.min(limit, 100),
    select: {
      id: true,
      version: true,
      variantSlug: true,
      status: true,
      source: true,
      languages: true,
      namespaces: true,
      entryCount: true,
      restoredFromId: true,
      actorEmail: true,
      publishedAt: true,
      createdAt: true,
      error: true,
      idempotencyKey: true,
    },
  });
  // BUG-06: public tag + immutable CDN URLs per published manifest.
  const publishedIds = rows.filter((r) => r.status === 'published').map((r) => r.id);
  const entries = publishedIds.length
    ? await prisma.publicationManifestEntry.findMany({
        where: { manifestId: { in: publishedIds } },
        orderBy: { id: 'asc' },
        select: {
          manifestId: true,
          namespace: true,
          identifier: true,
          languageCode: true,
          value: true,
        },
      })
    : [];
  const versions = [...new Set(rows.filter((r) => r.status === 'published').map((r) => r.version))];
  const catalogs = versions.length
    ? await prisma.publishedCatalog.findMany({
        where: { projectId, version: { in: versions } },
        select: {
          version: true,
          variantSlug: true,
          languageCode: true,
          namespace: true,
          data: true,
          contentHash: true,
        },
      })
    : [];
  const byManifest = new Map<string, typeof entries>();
  for (const e of entries) {
    const list = byManifest.get(e.manifestId);
    if (list) list.push(e);
    else byManifest.set(e.manifestId, [e]);
  }
  return rows.map((r) => ({
    ...r,
    publishedAt: r.publishedAt?.toISOString() || null,
    createdAt: r.createdAt.toISOString(),
    cdnUrls:
      r.status === 'published'
        ? manifestCdnUrls(
            { projectId, version: r.version, variantSlug: r.variantSlug },
            byManifest.get(r.id) || [],
            catalogs,
          )
        : [],
  }));
}
