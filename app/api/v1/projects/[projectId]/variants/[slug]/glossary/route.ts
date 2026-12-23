import { authenticateRequest, apiOk, apiError, corsPreflight, requireProject } from '@/lib/api';
import {
  deleteVariantGlossaryTerm,
  listVariantGlossaryTerms,
  upsertVariantGlossaryTerm,
  type GlossaryTermKind,
} from '@/lib/variants';
import {
  decodeVariantSlug,
  readJsonObject,
  variantErrorResponse,
  variantWriteLimit,
} from '@/lib/variants-http';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string; slug: string }> };

export async function OPTIONS() {
  return corsPreflight();
}

/** GET /api/v1/projects/:projectId/variants/:slug/glossary — list variant glossary terms. */
export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read');
  if ('error' in auth) return auth.error;
  const { projectId, slug } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  const decoded = decodeVariantSlug(slug);
  try {
    const terms = await listVariantGlossaryTerms(projectId, decoded);
    return apiOk({ projectId, slug: decoded, terms });
  } catch (err) {
    return variantErrorResponse(err);
  }
}

/**
 * POST /api/v1/projects/:projectId/variants/:slug/glossary — create or update a variant glossary term.
 * Body: { sourceTerm, languageCode?, targetTerm?, kind, caseSensitive?, notes?, enabled? }
 */
export async function POST(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write', 'project.manage');
  if ('error' in auth) return auth.error;
  const { projectId, slug } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);
  const limited = await variantWriteLimit(auth.org.id);
  if (limited) return limited;

  const body = await readJsonObject(req);
  if (!body) return apiError('invalid_json', 'Body must be a JSON object');
  if (typeof body.sourceTerm !== 'string') {
    return apiError('validation_error', 'sourceTerm is required');
  }
  if (typeof body.kind !== 'string') {
    return apiError('validation_error', 'kind is required');
  }
  if (
    body.languageCode !== undefined &&
    body.languageCode !== null &&
    typeof body.languageCode !== 'string'
  ) {
    return apiError('validation_error', 'languageCode must be a string or null');
  }
  if (
    body.targetTerm !== undefined &&
    body.targetTerm !== null &&
    typeof body.targetTerm !== 'string'
  ) {
    return apiError('validation_error', 'targetTerm must be a string or null');
  }
  if (body.caseSensitive !== undefined && typeof body.caseSensitive !== 'boolean') {
    return apiError('validation_error', 'caseSensitive must be a boolean');
  }
  if (body.enabled !== undefined && typeof body.enabled !== 'boolean') {
    return apiError('validation_error', 'enabled must be a boolean');
  }
  if (body.notes !== undefined && body.notes !== null && typeof body.notes !== 'string') {
    return apiError('validation_error', 'notes must be a string or null');
  }

  const decoded = decodeVariantSlug(slug);
  try {
    const result = await upsertVariantGlossaryTerm(projectId, decoded, {
      sourceTerm: body.sourceTerm,
      languageCode: body.languageCode as string | null | undefined,
      targetTerm: body.targetTerm as string | null | undefined,
      kind: body.kind as GlossaryTermKind,
      caseSensitive: body.caseSensitive as boolean | undefined,
      notes: body.notes as string | null | undefined,
      enabled: body.enabled as boolean | undefined,
    });
    return apiOk({ projectId, slug: decoded, ...result }, { status: result.created ? 201 : 200 });
  } catch (err) {
    return variantErrorResponse(err);
  }
}

/**
 * DELETE /api/v1/projects/:projectId/variants/:slug/glossary — delete a variant glossary term.
 * Accepts ?termId=<id> or JSON body { termId }.
 */
export async function DELETE(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write', 'project.manage');
  if ('error' in auth) return auth.error;
  const { projectId, slug } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);
  const limited = await variantWriteLimit(auth.org.id);
  if (limited) return limited;

  let termId = new URL(req.url).searchParams.get('termId')?.trim() || '';
  if (!termId) {
    const body = await readJsonObject(req);
    if (body && typeof body.termId === 'string') {
      termId = body.termId.trim();
    }
  }
  if (!termId) {
    return apiError('validation_error', 'termId is required (query param or JSON body)');
  }

  const decoded = decodeVariantSlug(slug);
  try {
    const result = await deleteVariantGlossaryTerm(projectId, decoded, termId);
    return apiOk({ projectId, slug: decoded, ...result });
  } catch (err) {
    return variantErrorResponse(err);
  }
}
