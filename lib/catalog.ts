import prisma from '@/lib/prisma';

export type ResourceMap = Record<string, string>;

/** Build flat key→value map for one namespace + language from the working copy (latest). */
export async function buildWorkingNamespace(
  projectId: string,
  namespace: string,
  languageCode: string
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
    out[row.key.identifier] = row.value;
  }
  return out;
}

/** Snapshot entire project working copy into a named published version. */
export async function publishProjectVersion(
  projectId: string,
  version: string,
  languages?: string[]
) {
  const [namespaces, projectLangs] = await Promise.all([
    prisma.namespace.findMany({
      where: { projectId },
      include: {
        keys: {
          include: { translations: true },
        },
      },
    }),
    prisma.projectLanguage.findMany({ where: { projectId } }),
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
  if (!langs.length) {
    langs.push('en');
  }

  let slices = 0;
  for (const ns of namespaces) {
    for (const lang of langs) {
      const data: ResourceMap = {};
      for (const key of ns.keys) {
        const hit = key.translations.find((t) => t.languageCode === lang);
        if (hit) data[key.identifier] = hit.value;
      }
      await prisma.publishedCatalog.upsert({
        where: {
          projectId_version_languageCode_namespace: {
            projectId,
            version,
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
        },
        update: {
          data,
          publishedAt: new Date(),
        },
      });
      slices += 1;
    }
  }

  return { version, languages: langs, namespaces: namespaces.map((n) => n.name), slices };
}

export async function getPublishedNamespace(
  projectId: string,
  version: string,
  languageCode: string,
  namespace: string
): Promise<ResourceMap | null> {
  const row = await prisma.publishedCatalog.findUnique({
    where: {
      projectId_version_languageCode_namespace: {
        projectId,
        version,
        languageCode,
        namespace,
      },
    },
  });
  if (!row) return null;
  return (row.data as ResourceMap) || {};
}