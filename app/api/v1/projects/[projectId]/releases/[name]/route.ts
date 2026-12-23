import { authenticateRequest, apiOk, apiError, corsPreflight, requireProject } from '@/lib/api';
import { getReleaseDetail } from '@/lib/source-releases';
import { decodeReleaseName, releaseErrorResponse } from '@/lib/source-releases-http';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string; name: string }> };

export async function OPTIONS() {
  return corsPreflight();
}

/** GET /api/v1/projects/:projectId/releases/:name — release detail + recent manifests. */
export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read');
  if ('error' in auth) return auth.error;
  const { projectId, name } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  try {
    const release = await getReleaseDetail(projectId, decodeReleaseName(name));
    return apiOk({ projectId, release });
  } catch (err) {
    return releaseErrorResponse(err);
  }
}
