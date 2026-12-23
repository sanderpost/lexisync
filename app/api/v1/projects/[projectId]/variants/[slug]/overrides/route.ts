import {
  authenticateRequest,
  apiOk,
  apiError,
  apiRoleGate,
  corsPreflight,
  requireProject,
} from '@/lib/api';
import {
  deleteVariantOverride,
  listVariantOverrides,
  upsertVariantOverride,
  type OverrideContentStatus,
  type OverrideOrigin,
  type OverrideReviewStatus,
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

/**
 * GET /api/v1/projects/:projectId/variants/:slug/overrides — list sparse overrides.
 * Query: ?lng= (or ?languageCode=), ?namespace=, ?staleOnly=true, ?search=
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
  const staleOnly = sp.get('staleOnly') === 'true';
  const search = sp.get('search')?.trim() || undefined;

  const decoded = decodeVariantSlug(slug);
  try {
    const overrides = await listVariantOverrides(projectId, decoded, {
      languageCode,
      namespace,
      staleOnly,
      search,
    });
    return apiOk({ projectId, slug: decoded, overrides });
  } catch (err) {
    return variantErrorResponse(err);
  }
}

/**
 * PUT /api/v1/projects/:projectId/variants/:slug/overrides — upsert a sparse override + append revision.
 * Body: { keyId?, namespace?, identifier?, languageCode, value, contentStatus?, reviewStatus?, origin? }
 */
export async function PUT(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write', 'translate');
  if ('error' in auth) return auth.error;
  const { projectId, slug } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);
  const limited = await variantWriteLimit(auth.org.id);
  if (limited) return limited;

  const body = await readJsonObject(req);
  if (!body) return apiError('invalid_json', 'Body must be a JSON object');
  if (typeof body.languageCode !== 'string' || !body.languageCode.trim()) {
    return apiError('validation_error', 'languageCode is required');
  }
  if (typeof body.value !== 'string') {
    return apiError('validation_error', 'value must be a string');
  }
  if (body.keyId !== undefined && typeof body.keyId !== 'string') {
    return apiError('validation_error', 'keyId must be a string');
  }
  if (body.namespace !== undefined && typeof body.namespace !== 'string') {
    return apiError('validation_error', 'namespace must be a string');
  }
  if (body.identifier !== undefined && typeof body.identifier !== 'string') {
    return apiError('validation_error', 'identifier must be a string');
  }
  if (!body.keyId && !(body.namespace && body.identifier)) {
    return apiError('validation_error', 'keyId (or namespace + identifier) is required');
  }

  const languageCode = body.languageCode.trim();
  const roleDenied = apiRoleGate(auth.org, 'translate', languageCode);
  if (roleDenied) return roleDenied;

  const decoded = decodeVariantSlug(slug);
  try {
    const result = await upsertVariantOverride(projectId, decoded, {
      keyId: body.keyId as string | undefined,
      namespace: body.namespace as string | undefined,
      identifier: body.identifier as string | undefined,
      languageCode,
      value: body.value,
      contentStatus: body.contentStatus as OverrideContentStatus | undefined,
      reviewStatus: body.reviewStatus as OverrideReviewStatus | undefined,
      origin: body.origin as OverrideOrigin | undefined,
      actorUserId: typeof body.actorUserId === 'string' ? body.actorUserId : null,
      actorEmail: typeof body.actorEmail === 'string' ? body.actorEmail : null,
    });
    return apiOk({ projectId, slug: decoded, ...result });
  } catch (err) {
    return variantErrorResponse(err);
  }
}

/**
 * DELETE /api/v1/projects/:projectId/variants/:slug/overrides — remove a sparse override.
 * Accepts query params (?keyId=&languageCode= or ?namespace=&identifier=&lng=) or JSON body.
 */
export async function DELETE(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write', 'translate');
  if ('error' in auth) return auth.error;
  const { projectId, slug } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);
  const limited = await variantWriteLimit(auth.org.id);
  if (limited) return limited;

  const sp = new URL(req.url).searchParams;
  let keyId = sp.get('keyId')?.trim() || undefined;
  let namespace = sp.get('namespace')?.trim() || undefined;
  let identifier = sp.get('identifier')?.trim() || undefined;
  let languageCode = (sp.get('languageCode') || sp.get('lng') || '').trim() || undefined;

  if (!languageCode || (!keyId && !(namespace && identifier))) {
    const body = await readJsonObject(req);
    if (body) {
      if (!keyId && typeof body.keyId === 'string') keyId = body.keyId.trim();
      if (!namespace && typeof body.namespace === 'string') namespace = body.namespace.trim();
      if (!identifier && typeof body.identifier === 'string') identifier = body.identifier.trim();
      if (!languageCode && typeof body.languageCode === 'string') {
        languageCode = body.languageCode.trim();
      }
      if (!languageCode && typeof body.lng === 'string') languageCode = body.lng.trim();
    }
  }

  if (!languageCode) {
    return apiError('validation_error', 'languageCode is required');
  }
  if (!keyId && !(namespace && identifier)) {
    return apiError('validation_error', 'keyId (or namespace + identifier) is required');
  }

  const roleDenied = apiRoleGate(auth.org, 'translate', languageCode);
  if (roleDenied) return roleDenied;

  const decoded = decodeVariantSlug(slug);
  try {
    const result = await deleteVariantOverride(projectId, decoded, {
      keyId,
      namespace,
      identifier,
      languageCode,
    });
    return apiOk({ projectId, slug: decoded, ...result });
  } catch (err) {
    return variantErrorResponse(err);
  }
}
