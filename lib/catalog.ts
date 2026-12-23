import prisma from '@/lib/prisma';
import { isPublishable } from '@/lib/editor-v2/publish';
import { putCdnLanguages, putCdnSlice, type CdnSliceMeta } from '@/lib/cdn-storage';

export type ResourceMap = Record<string, string>;

/** Build flat key→value map for one namespace + language from the working copy (latest); drafts excluded (ED-P1). */
export async function buildWorkingNamespace(
  projectId: string,
  namespace: string,
  languageCode: string,
): Promise<ResourceMap> {
  const ns = await prisma.namespace.findFirst({
    where: { projectId, name: namespace },
  });
  if (!ns) return {};

  const rows = await prisma.translation.findMany({
    where: {
      languageCode,
      key: { namespaceId: ns.id },
    },
    include: { key: true },
  });

  const out: ResourceMap = {};
  for (const row of rows) {
    // ED-P1: the working-copy CDN ("latest") leaves drafts out as well.
    if (!isPublishable(row)) continue;
    out[row.key.identifier] = row.value;
  }
  return out;
}

export type PublishResult = {
  version: string;
  languages: string[];
  namespaces: string[];
  slices: number;
  blobOk: boolean;
  sampleUrls: { tag: string; hash: string; language: string; namespace: string }[];
  languagesUrl?: string;
  error?: string;
};

/** Snapshot entire project working copy into a named published version (+ Blob CDN). */
export async function publishProjectVersion(
  projectId: string,
  version: string,
  languages?: string[],
): Promise<PublishResult> {
  const [namespaces, projectLangs, project] = await Promise.all([
    prisma.namespace.findMany({
      where: { projectId },
      include: {
        keys: {
          include: { translations: true },
        },
      },
    }),
    prisma.projectLanguage.findMany({ where: { projectId } }),
    prisma.project.findUnique({ where: { id: projectId }, select: { referenceLng: true } }),
  ]);

  const langSet = new Set<string>();
  for (const pl of projectLangs) langSet.add(pl.code);
  for (const ns of namespaces) {
    for (const key of ns.keys) {
      for (const t of key.translations) {
        langSet.add(t.languageCode);
      }
    }
  }

  const langs = languages?.length ? languages : [...langSet];
  if (!langs.length) langs.push(project?.referenceLng || 'en');

  const nsNames = namespaces.map((n) => n.name);
  let slices = 0;
  let blobOk = true;
  let blobError: string | undefined;
  const sampleUrls: PublishResult['sampleUrls'] = [];
  const nameByCode = new Map(projectLangs.map((l) => [l.code, l.name || l.code]));

  for (const ns of namespaces) {
    for (const lang of langs) {
      const data: ResourceMap = {};
      for (const key of ns.keys) {
        const hit = key.translations.find((t) => t.languageCode === lang);
        // ED-P1: drafts are not published.
        if (hit && isPublishable(hit)) data[key.identifier] = hit.value;
      }

      let meta: CdnSliceMeta | null = null;
      try {
        meta = await putCdnSlice({
          projectId,
          version,
          languageCode: lang,
          namespace: ns.name,
          data,
        });
      } catch (e) {
        blobOk = false;
        blobError = e instanceof Error ? e.message : 'Blob upload failed';
        console.error('[publish blob]', blobError);
      }

      await prisma.publishedCatalog.upsert({
        where: {
          projectId_version_variantSlug_languageCode_namespace: {
            projectId,
            version,
            variantSlug: '',
            languageCode: lang,
            namespace: ns.name,
          },
        },
        create: {
          projectId,
          version,
          languageCode: lang,
          namespace: ns.name,
          data,
          blobUrl: meta?.tagUrl,
          blobHashUrl: meta?.hashUrl,
          contentHash: meta?.contentHash,
          bytes: meta?.bytes ?? Buffer.byteLength(JSON.stringify(data), 'utf8'),
        },
        update: {
          data,
          publishedAt: new Date(),
          blobUrl: meta?.tagUrl,
          blobHashUrl: meta?.hashUrl,
          contentHash: meta?.contentHash,
          bytes: meta?.bytes ?? Buffer.byteLength(JSON.stringify(data), 'utf8'),
        },
      });

      if (meta && sampleUrls.length < 6) {
        sampleUrls.push({
          tag: meta.tagUrl,
          hash: meta.hashUrl,
          language: lang,
          namespace: ns.name,
        });
      }
      slices += 1;
    }
  }

  // Languages manifest on Blob (immediate)
  let languagesUrl: string | undefined;
  try {
    const languages = langs.map((code) => ({
      code,
      name: nameByCode.get(code) || code,
      isSource: code === (project?.referenceLng || 'en'),
    }));
    const langPut = await putCdnLanguages({
      projectId,
      version,
      payload: {
        projectId,
        version,
        referenceLng: project?.referenceLng || 'en',
        languages,
        publishedAt: new Date().toISOString(),
      },
    });
    languagesUrl = langPut.url;
  } catch (e) {
    blobOk = false;
    blobError = e instanceof Error ? e.message : 'languages blob failed';
  }

  return {
    version,
    languages: langs,
    namespaces: nsNames,
    slices,
    blobOk,
    sampleUrls,
    languagesUrl,
    error: blobError,
  };
}

export async function getPublishedNamespace(
  projectId: string,
  version: string,
  languageCode: string,
  namespace: string,
  variantSlug = '',
): Promise<ResourceMap | null> {
  const row = await prisma.publishedCatalog.findUnique({
    where: {
      projectId_version_variantSlug_languageCode_namespace: {
        projectId,
        version,
        variantSlug: variantSlug || '',
        languageCode,
        namespace,
      },
    },
  });
  if (!row) return null;
  return (row.data as ResourceMap) || {};
}

export async function listPublishedVersions(projectId: string) {
  const rows = await prisma.publishedCatalog.groupBy({
    by: ['version'],
    where: { projectId },
    _count: { _all: true },
    _max: { publishedAt: true },
  });
  return rows
    .map((r) => ({
      version: r.version,
      slices: r._count._all,
      publishedAt: r._max.publishedAt,
    }))
    .sort((a, b) => (b.publishedAt?.getTime() || 0) - (a.publishedAt?.getTime() || 0));
}
