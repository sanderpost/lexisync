import { authenticateRequest, apiOk, apiError, corsPreflight, requireProject } from '@/lib/api';
import { upsertReleasePin, type KeyRef } from '@/lib/source-releases';
import {
  decodeReleaseName,
  readJsonObject,
  releaseErrorResponse,
  releaseWriteLimit,
} from '@/lib/source-releases-http';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string; name: string }> };

export async function OPTIONS() {
  return corsPreflight();
}

/**
 * PUT /api/v1/projects/:projectId/releases/:name/pins — hotfix pin on a frozen release.
 * Body: { keyId | key: { namespace, identifier }, languageCode, value, translationRevisionId? }
 */
export async function PUT(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write', 'publish');
  if ('error' in auth) return auth.error;
  const { projectId, name } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);
  const limited = await releaseWriteLimit(auth.org.id);
  if (limited) return limited;

  const body = await readJsonObject(req);
  if (!body) return apiError('invalid_json', 'Body must be a JSON object');

  try {
    const pin = await upsertReleasePin(projectId, decodeReleaseName(name), {
      keyId: body.keyId,
      key: body.key as KeyRef | undefined,
      languageCode: body.languageCode,
      value: body.value,
      translationRevisionId: body.translationRevisionId,
    });
    return apiOk({ projectId, pin });
  } catch (err) {
    return releaseErrorResponse(err);
  }
}
