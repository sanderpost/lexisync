import prisma from '@/lib/prisma';
import { isPublishable } from '@/lib/editor-v2/publish';

export type ResourceMap = Record<string, string>;

/**
 * SR-05: look up a previewable Source Release by (projectId, name = CDN version).
 * Returns null when the project or release does not exist, or the release is archived
 * (callers answer 404 in all of those cases).
 */
export async function findPreviewRelease(projectId: string, version: string) {
  const release = await prisma.sourceRelease.findUnique({
    where: { projectId_name: { projectId, name: version } },
    select: { id: true, status: true },
  });
  if (!release || release.status === 'archived') return null;
  return release;
}

/**
 * SR-05: working-copy values for one namespace/language, restricted to the keys in the
 * release's key manifest (SourceReleaseKey). Mirrors buildWorkingNamespace: drafts are
 * left out, identifiers stay flat. Frozen releases also show live working-copy values
 * here (preview is not the pinned publish).
 */
export async function buildReleasePreviewNamespace(
  projectId: string,
  releaseId: string,
  namespace: string,
  languageCode: string,
): Promise<ResourceMap> {
  const ns = await prisma.namespace.findFirst({
    where: { projectId, name: namespace },
    select: { id: true },
  });
  if (!ns) return {};

  const rows = await prisma.translation.findMany({
    where: {
      languageCode,
      key: {
        namespaceId: ns.id,
        sourceReleaseKeys: { some: { releaseId } },
      },
    },
    include: { key: true },
  });

  const out: ResourceMap = {};
  for (const row of rows) {
    if (!isPublishable(row)) continue;
    out[row.key.identifier] = row.value;
  }
  return out;
}

/** Same shape as GET /api/cdn/:projectId/latest/languages, with `version` = release name. */
export async function buildPreviewLanguages(projectId: string, version: string) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: {
      id: true,
      referenceLng: true,
      languages: { orderBy: [{ isSource: 'desc' }, { code: 'asc' }] },
    },
  });
  if (!project) return null;

  let languages: { code: string; name: string; isSource?: boolean }[] = [];
  if (project.languages.length) {
    languages = project.languages.map((l) => ({
      code: l.code,
      name: l.name || l.code,
      isSource: l.isSource,
    }));
  } else {
    languages = [
      {
        code: project.referenceLng || 'en',
        name: project.referenceLng || 'en',
        isSource: true,
      },
    ];
  }
  return { projectId, version, referenceLng: project.referenceLng, languages };
}
