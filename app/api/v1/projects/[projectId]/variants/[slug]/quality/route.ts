import { authenticateRequest, apiOk, apiError, corsPreflight, requireProject } from '@/lib/api';
import { evaluateVariantQualityBySlug } from '@/lib/variant-quality';
import { decodeVariantSlug, variantErrorResponse } from '@/lib/variants-http';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string; slug: string }> };

export async function OPTIONS() {
  return corsPreflight();
}

/**
 * GET /api/v1/projects/:projectId/variants/:slug/quality — advisory variant
 * maintenance signals (VAR-06): stale overrides, missing overrides, draft count.
 * Query: ?languageCode= (or ?lng=)
 */
export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read');
  if ('error' in auth) return auth.error;
  const { projectId, slug } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  const sp = new URL(req.url).searchParams;
  const languageCode = (sp.get('languageCode') || sp.get('lng') || '').trim() || undefined;

  const decoded = decodeVariantSlug(slug);
  try {
    const report = await evaluateVariantQualityBySlug(projectId, decoded, { languageCode });
    return apiOk(report);
  } catch (err) {
    return variantErrorResponse(err);
  }
}
