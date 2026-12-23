import prisma from '@/lib/prisma';
import { isPublishable } from '@/lib/editor-v2/publish';

export type ResourceMap = Record<string, string>;

export type ActiveVariantRef = {
  id: string;
  slug: string;
  parentId: string | null;
  parent: { id: string; slug: string; archivedAt: Date | null } | null;
};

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
 * VAR-03: look up a non-archived Variant by (projectId, slug).
 * Returns null when the variant does not exist or is archived (callers answer 404).
 */
export async function findActiveVariant(
  projectId: string,
  slug: string,
): Promise<ActiveVariantRef | null> {
  const variant = await prisma.variant.findUnique({
    where: { projectId_slug: { projectId, slug } },
    select: {
      id: true,
      slug: true,
      archivedAt: true,
      parentId: true,
      parent: {
        select: { id: true, slug: true, archivedAt: true },
      },
    },
  });
  if (!variant || variant.archivedAt !== null) return null;
  return {
    id: variant.id,
    slug: variant.slug,
    parentId: variant.parentId,
    parent: variant.parent,
  };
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

/**
 * VAR-03: overlay active VariantOverride rows (child -> parent -> Base) onto a set of
 * resolved Base rows for a single (namespace, languageCode).
 */
async function overlayVariantOverrides(
  rows: {
    keyId: string;
    value: string;
    contentStatus?: string | null;
    key: { identifier: string };
  }[],
  variant: ActiveVariantRef,
  languageCode: string,
): Promise<ResourceMap> {
  const out: ResourceMap = {};
  const idByKeyId = new Map<string, string>();
  for (const row of rows) {
    if (!isPublishable(row)) continue;
    out[row.key.identifier] = row.value;
    idByKeyId.set(row.keyId, row.key.identifier);
  }
  if (idByKeyId.size === 0) return out;

  const activeParent = variant.parent && variant.parent.archivedAt === null ? variant.parent : null;
  const variantIds = activeParent ? [variant.id, activeParent.id] : [variant.id];

  const overrides = await prisma.variantOverride.findMany({
    where: {
      variantId: { in: variantIds },
      keyId: { in: [...idByKeyId.keys()] },
      languageCode,
      contentStatus: 'active',
    },
    select: { variantId: true, keyId: true, value: true },
  });

  const childMap = new Map<string, string>();
  const parentMap = new Map<string, string>();
  for (const ov of overrides) {
    if (ov.variantId === variant.id) {
      childMap.set(ov.keyId, ov.value);
    } else if (activeParent && ov.variantId === activeParent.id) {
      parentMap.set(ov.keyId, ov.value);
    }
  }

  for (const [keyId, identifier] of idByKeyId) {
    if (childMap.has(keyId)) {
      out[identifier] = childMap.get(keyId)!;
    } else if (parentMap.has(keyId)) {
      out[identifier] = parentMap.get(keyId)!;
    }
  }

  return out;
}

/**
 * VAR-03: Source Release preview with active variant overrides (child -> parent -> Base).
 */
export async function buildReleaseVariantPreviewNamespace(
  projectId: string,
  releaseId: string,
  variant: ActiveVariantRef,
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

  return overlayVariantOverrides(rows, variant, languageCode);
}

/**
 * VAR-03: live working copy ("latest") with active variant overrides (child -> parent -> Base).
 */
export async function buildWorkingVariantNamespace(
  projectId: string,
  variant: ActiveVariantRef,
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
      key: { namespaceId: ns.id },
    },
    include: { key: true },
  });

  return overlayVariantOverrides(rows, variant, languageCode);
}

/** Same shape as GET /api/cdn/:projectId/latest/languages, with `version` = release name. */
export async function buildPreviewLanguages(
  projectId: string,
  version: string,
  variantSlug?: string,
) {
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
  return {
    projectId,
    version,
    ...(variantSlug ? { variantSlug } : {}),
    referenceLng: project.referenceLng,
    languages,
  };
}
