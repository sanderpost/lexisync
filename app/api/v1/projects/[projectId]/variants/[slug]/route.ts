import { authenticateRequest, apiOk, apiError, corsPreflight, requireProject } from '@/lib/api';
import { archiveVariant, deleteVariant, getVariant, updateVariant } from '@/lib/variants';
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

/** GET /api/v1/projects/:projectId/variants/:slug — get a single variant. */
export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read');
  if ('error' in auth) return auth.error;
  const { projectId, slug } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  try {
    const variant = await getVariant(projectId, decodeVariantSlug(slug));
    return apiOk({ projectId, variant });
  } catch (err) {
    return variantErrorResponse(err);
  }
}

/**
 * PATCH /api/v1/projects/:projectId/variants/:slug — update a variant.
 * Body: { name?, parentId?, parentSlug?, terminologyInstruction?, archivedAt? }
 */
export async function PATCH(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write', 'project.manage');
  if ('error' in auth) return auth.error;
  const { projectId, slug } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);
  const limited = await variantWriteLimit(auth.org.id);
  if (limited) return limited;

  const body = await readJsonObject(req);
  if (!body) return apiError('invalid_json', 'Body must be a JSON object');
  if (body.name !== undefined && typeof body.name !== 'string') {
    return apiError('validation_error', 'name must be a string');
  }
  if (body.parentId !== undefined && body.parentId !== null && typeof body.parentId !== 'string') {
    return apiError('validation_error', 'parentId must be a string or null');
  }
  if (
    body.parentSlug !== undefined &&
    body.parentSlug !== null &&
    typeof body.parentSlug !== 'string'
  ) {
    return apiError('validation_error', 'parentSlug must be a string or null');
  }
  if (
    body.terminologyInstruction !== undefined &&
    body.terminologyInstruction !== null &&
    typeof body.terminologyInstruction !== 'string'
  ) {
    return apiError('validation_error', 'terminologyInstruction must be a string or null');
  }
  if (
    body.archivedAt !== undefined &&
    body.archivedAt !== null &&
    typeof body.archivedAt !== 'string'
  ) {
    return apiError('validation_error', 'archivedAt must be an ISO date string or null');
  }

  try {
    const variant = await updateVariant(projectId, decodeVariantSlug(slug), {
      name: body.name as string | undefined,
      parentId: body.parentId as string | null | undefined,
      parentSlug: body.parentSlug as string | null | undefined,
      terminologyInstruction: body.terminologyInstruction as string | null | undefined,
      archivedAt: body.archivedAt as string | null | undefined,
    });
    return apiOk({ projectId, variant });
  } catch (err) {
    return variantErrorResponse(err);
  }
}

/**
 * DELETE /api/v1/projects/:projectId/variants/:slug — delete a variant (or archive with ?archive=true).
 */
export async function DELETE(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write', 'project.manage');
  if ('error' in auth) return auth.error;
  const { projectId, slug } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);
  const limited = await variantWriteLimit(auth.org.id);
  if (limited) return limited;

  const decoded = decodeVariantSlug(slug);
  const archiveOnly = new URL(req.url).searchParams.get('archive') === 'true';

  try {
    if (archiveOnly) {
      const variant = await archiveVariant(projectId, decoded);
      return apiOk({ projectId, variant });
    }
    const result = await deleteVariant(projectId, decoded);
    return apiOk({ projectId, ...result });
  } catch (err) {
    return variantErrorResponse(err);
  }
}
