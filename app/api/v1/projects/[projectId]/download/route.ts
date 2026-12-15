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
import { renderFormatDownload, type NestedCatalog } from '@/lib/formats/exchange';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string }> };

export async function OPTIONS() {
  return corsPreflight();
}

/**
 * Full catalog download — primary endpoint for AI products and offline builds.
 * format=nested → { ns: { key: value } } per language
 * format=flat → { "ns:key": value }
 * any lib/formats id → files[] (utf-8 or base64) plus warnings
 */
export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read', 'read');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  const { searchParams } = new URL(req.url);
  const version = searchParams.get('version') || 'latest';
  const format = searchParams.get('format') || 'nested';
  const languageFilter = searchParams.get('language')?.toLowerCase();
  const namespaceFilter = searchParams.get('namespace');

  const languages = languageFilter ? [languageFilter] : await listProjectLanguages(projectId);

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

  const nested: NestedCatalog = {};
  for (const lang of languages) {
    nested[lang] = {};
    for (const ns of namespaces) {
      nested[lang][ns] =
        version === 'latest'
          ? await buildWorkingNamespace(projectId, ns, lang)
          : (await getPublishedNamespace(projectId, version, lang, ns)) || {};
    }
  }

  const base = {
    projectId,
    projectName: project.name,
    referenceLng: project.referenceLng,
    version,
    format,
    languages: Object.keys(nested),
    namespaces,
    downloadedAt: new Date().toISOString(),
  };

  if (format === 'nested' || format === 'flat') {
    const catalog =
      format === 'flat'
        ? Object.fromEntries(
            Object.entries(nested).map(([lang, namespaces]) => {
              const flat: Record<string, string> = {};
              for (const [ns, keys] of Object.entries(namespaces)) {
                for (const [key, value] of Object.entries(keys)) flat[`${ns}:${key}`] = value;
              }
              return [lang, flat];
            }),
          )
        : nested;
    return apiOk({ ...base, catalog });
  }

  const rendered = renderFormatDownload(format, nested, { sourceLanguage: project.referenceLng });
  if ('error' in rendered) return apiError('bad_request', rendered.error, 400);
  return apiOk({ ...base, ...rendered });
}
