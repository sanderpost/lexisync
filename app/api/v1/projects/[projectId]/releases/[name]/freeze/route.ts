import { authenticateRequest, apiOk, apiError, corsPreflight, requireProject } from '@/lib/api';
import { freezeRelease } from '@/lib/source-releases';
import {
  decodeReleaseName,
  releaseErrorResponse,
  releaseWriteLimit,
} from '@/lib/source-releases-http';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string; name: string }> };

export async function OPTIONS() {
  return corsPreflight();
}

/** POST /api/v1/projects/:projectId/releases/:name/freeze — freeze and pin values (idempotent). */
export async function POST(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write', 'publish');
  if ('error' in auth) return auth.error;
  const { projectId, name } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);
  const limited = await releaseWriteLimit(auth.org.id);
  if (limited) return limited;

  try {
    const result = await freezeRelease(projectId, decodeReleaseName(name));
    return apiOk({ projectId, ...result });
  } catch (err) {
    return releaseErrorResponse(err);
  }
}
