import { authenticateRequest, apiOk, apiError, corsPreflight, requireProject } from '@/lib/api';
import { createVariant, listVariants } from '@/lib/variants';
import { readJsonObject, variantErrorResponse, variantWriteLimit } from '@/lib/variants-http';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string }> };

export async function OPTIONS() {
  return corsPreflight();
}

/** GET /api/v1/projects/:projectId/variants — list variants (?includeArchived=true). */
export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  const includeArchived = new URL(req.url).searchParams.get('includeArchived') === 'true';
  const variants = await listVariants(projectId, { includeArchived });
  return apiOk({ projectId, variants });
}

/**
 * POST /api/v1/projects/:projectId/variants — create a variant.
 * Body: { slug, name, parentId?, parentSlug?, terminologyInstruction? }
 */
export async function POST(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write', 'project.manage');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);
  const limited = await variantWriteLimit(auth.org.id);
  if (limited) return limited;

  const body = await readJsonObject(req);
  if (!body) return apiError('invalid_json', 'Body must be a JSON object');
  if (typeof body.slug !== 'string') return apiError('validation_error', 'slug is required');
  if (typeof body.name !== 'string') return apiError('validation_error', 'name is required');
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

  try {
    const variant = await createVariant(projectId, {
      slug: body.slug,
      name: body.name,
      parentId: body.parentId as string | null | undefined,
      parentSlug: body.parentSlug as string | null | undefined,
      terminologyInstruction: body.terminologyInstruction as string | null | undefined,
    });
    return apiOk({ projectId, variant }, { status: 201 });
  } catch (err) {
    return variantErrorResponse(err);
  }
}
