import prisma from '@/lib/prisma';
import {
  authenticateRequest,
  apiOk,
  apiError,
  corsPreflight,
  requireProject,
  listProjectLanguages,
} from '@/lib/api';
import { buildWorkingNamespace, getPublishedNamespace } from '@/lib/catalog';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string }> };

export async function OPTIONS() {
  return corsPreflight();
}

/**
 * Full catalog download — primary endpoint for AI products and offline builds.
 * format=nested → { ns: { key: value } } per language
 * format=flat → { "ns:key": value }
 */
export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  const { searchParams } = new URL(req.url);
  const version = searchParams.get('version') || 'latest';
  const format = (searchParams.get('format') || 'nested') as 'nested' | 'flat';
  const languageFilter = searchParams.get('language')?.toLowerCase();
  const namespaceFilter = searchParams.get('namespace');

  const languages = languageFilter
    ? [languageFilter]
    : await listProjectLanguages(projectId);

  let namespaces = (
    await prisma.namespace.findMany({
      where: { projectId },
      select: { name: true },
      orderBy: { name: 'asc' },
    })
  ).map((n) => n.name);

  if (namespaceFilter) {
    namespaces = namespaces.filter((n) => n === namespaceFilter);
  }

  if (version !== 'latest') {
    const published = await prisma.publishedCatalog.findMany({
      where: {
        projectId,
        version,
        ...(languageFilter ? { languageCode: languageFilter } : {}),
        ...(namespaceFilter ? { namespace: namespaceFilter } : {}),
      },
    });
    if (!published.length) {
      return apiError('not_found', `No published data for version=${version}`, 404);
    }
    namespaces = [...new Set(published.map((p) => p.namespace as string))];
  }

  const catalog: Record<string, unknown> = {};

  for (const lang of languages) {
    if (format === 'flat') {
      const flat: Record<string, string> = {};
      for (const ns of namespaces) {
        const data =
          version === 'latest'
            ? await buildWorkingNamespace(projectId, ns, lang)
            : (await getPublishedNamespace(projectId, version, lang, ns)) || {};
        for (const [k, v] of Object.entries(data)) {
          flat[`${ns}:${k}`] = v;
        }
      }
      catalog[lang] = flat;
    } else {
      const nested: Record<string, Record<string, string>> = {};
      for (const ns of namespaces) {
        nested[ns] =
          version === 'latest'
            ? await buildWorkingNamespace(projectId, ns, lang)
            : (await getPublishedNamespace(projectId, version, lang, ns)) || {};
      }
      catalog[lang] = nested;
    }
  }

  return apiOk({
    projectId,
    projectName: project.name,
    referenceLng: project.referenceLng,
    version,
    format,
    languages: Object.keys(catalog),
    namespaces,
    catalog,
    downloadedAt: new Date().toISOString(),
  });
}