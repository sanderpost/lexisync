import { authenticateRequest, apiOk, apiError, corsPreflight, requireProject } from '@/lib/api';
import { createOrEnsureRelease, listReleases, type ReleaseCreatedBy } from '@/lib/source-releases';
import {
  parseKeySelectors,
  readJsonObject,
  releaseErrorResponse,
  releaseWriteLimit,
} from '@/lib/source-releases-http';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string }> };

const CREATED_BY = new Set(['dashboard', 'api', 'cli', 'mcp']);

export async function OPTIONS() {
  return corsPreflight();
}

/** GET /api/v1/projects/:projectId/releases — list source releases (newest first). */
export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  const releases = await listReleases(projectId);
  return apiOk({ projectId, releases });
}

/**
 * POST /api/v1/projects/:projectId/releases — register a source release (idempotent on name).
 * Body: { name, basedOn?, keys?, freezePrevious? = true, createdBy? }
 */
export async function POST(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write', 'publish');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);
  const limited = await releaseWriteLimit(auth.org.id);
  if (limited) return limited;

  const body = await readJsonObject(req);
  if (!body) return apiError('invalid_json', 'Body must be a JSON object');
  if (typeof body.name !== 'string') return apiError('validation_error', 'name is required');
  if (body.basedOn !== undefined && body.basedOn !== null && typeof body.basedOn !== 'string') {
    return apiError('validation_error', 'basedOn must be a release name');
  }
  if (body.freezePrevious !== undefined && typeof body.freezePrevious !== 'boolean') {
    return apiError('validation_error', 'freezePrevious must be a boolean');
  }
  const keys = parseKeySelectors(body.keys);
  if (keys === null) {
    return apiError(
      'validation_error',
      'keys must be an array of key ids or { namespace, identifier }',
    );
  }
  const createdBy =
    typeof body.createdBy === 'string' && CREATED_BY.has(body.createdBy)
      ? (body.createdBy as ReleaseCreatedBy)
      : 'api';

  try {
    const result = await createOrEnsureRelease({
      projectId,
      name: body.name,
      basedOn: (body.basedOn as string | null | undefined) ?? null,
      keys,
      freezePrevious: body.freezePrevious as boolean | undefined,
      createdBy,
    });
    return apiOk({ projectId, ...result }, { status: result.created ? 201 : 200 });
  } catch (err) {
    return releaseErrorResponse(err);
  }
}
