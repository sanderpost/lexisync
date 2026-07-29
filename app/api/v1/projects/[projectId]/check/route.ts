import {
  authenticateRequest,
  apiOk,
  apiError,
  corsPreflight,
  requireProject,
} from '@/lib/api';
import { validateProject } from '@/lib/quality';
import { enqueueOutbox } from '@/lib/outbox';

export const runtime = 'nodejs';
export async function OPTIONS() {
  return corsPreflight();
}

type Ctx = { params: Promise<{ projectId: string }> };

/** POST — run quality checks. Body: { languages?, persist?, async? } */
export async function POST(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  let body: { languages?: string[]; persist?: boolean; async?: boolean; version?: string } = {};
  try {
    body = await req.json();
  } catch {
    /* empty body ok */
  }

  if (body.async) {
    const key = `quality.validate:${projectId}:${Date.now()}`;
    const ev = await enqueueOutbox({
      type: 'quality.validate',
      projectId,
      aggregateType: 'Project',
      aggregateId: projectId,
      payload: { projectId, languages: body.languages },
      idempotencyKey: key,
    });
    return apiOk({ queued: true, outboxId: ev.id });
  }

  const report = await validateProject(projectId, {
    languages: body.languages,
    version: body.version,
    persist: body.persist !== false,
  });

  return apiOk({
    ready: report.ready,
    checked: report.checked,
    referenceLng: report.referenceLng,
    byCode: report.byCode,
    byLanguage: report.byLanguage,
    blockingCount: report.blocking.length,
    blocking: report.blocking.slice(0, 100),
    issues: report.issues.slice(0, 500),
    config: report.config,
  });
}
