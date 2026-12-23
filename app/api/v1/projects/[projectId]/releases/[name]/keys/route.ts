import { authenticateRequest, apiOk, apiError, corsPreflight, requireProject } from '@/lib/api';
import { addKeysToRelease } from '@/lib/source-releases';
import {
  decodeReleaseName,
  parseKeySelectors,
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
 * POST /api/v1/projects/:projectId/releases/:name/keys — add keys to an open release.
 * Body: { keys: [keyId | { namespace, identifier }] }
 */
export async function POST(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write', 'publish');
  if ('error' in auth) return auth.error;
  const { projectId, name } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);
  const limited = await releaseWriteLimit(auth.org.id);
  if (limited) return limited;

  const body = await readJsonObject(req);
  if (!body) return apiError('invalid_json', 'Body must be a JSON object');
  const keys = parseKeySelectors(body.keys);
  if (!keys || !keys.length) {
    return apiError(
      'validation_error',
      'keys must be a non-empty array of key ids or { namespace, identifier }',
    );
  }

  try {
    const result = await addKeysToRelease(projectId, decodeReleaseName(name), keys);
    return apiOk({ projectId, ...result });
  } catch (err) {
    return releaseErrorResponse(err);
  }
}
