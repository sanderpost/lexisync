import { authenticateRequest, apiOk, apiError, corsPreflight, requireProject } from '@/lib/api';
import { resolveVariantTranslations } from '@/lib/variants';
import { decodeVariantSlug, variantErrorResponse } from '@/lib/variants-http';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string; slug: string }> };

export async function OPTIONS() {
  return corsPreflight();
}

/**
 * GET /api/v1/projects/:projectId/variants/:slug/resolved — resolve effective translations.
 * Query: ?lng= (or ?languageCode=), ?namespace=, ?includeDrafts=true|false
 */
export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read');
  if ('error' in auth) return auth.error;
  const { projectId, slug } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  const sp = new URL(req.url).searchParams;
  const languageCode = (sp.get('lng') || sp.get('languageCode') || '').trim() || undefined;
  const namespace = sp.get('namespace')?.trim() || undefined;
  const includeDrafts = sp.get('includeDrafts') === 'true';

  const decoded = decodeVariantSlug(slug);
  try {
    const entries = await resolveVariantTranslations(projectId, decoded, {
      languageCode,
      namespace,
      includeDrafts,
    });
    return apiOk({
      projectId,
      slug: decoded,
      includeDrafts,
      count: entries.length,
      entries,
    });
  } catch (err) {
    return variantErrorResponse(err);
  }
}
