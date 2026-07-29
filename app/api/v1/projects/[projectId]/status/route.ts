import {
  authenticateRequest,
  apiOk,
  apiError,
  corsPreflight,
  requireProject,
} from '@/lib/api';
import { languageStatusSummary } from '@/lib/quality';

export const runtime = 'nodejs';
export async function OPTIONS() {
  return corsPreflight();
}

type Ctx = { params: Promise<{ projectId: string }> };

/** GET — readiness summary per language */
export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  const summary = await languageStatusSummary(projectId);
  const { searchParams } = new URL(req.url);
  const only = searchParams.get('language')?.toLowerCase();
  if (only) {
    const row = summary.languages.find((l) => l.language === only);
    if (!row) return apiError('not_found', `Language ${only} not found`, 404);
    return apiOk({ referenceLng: summary.referenceLng, language: row, ready: row.ready });
  }
  return apiOk(summary);
}
