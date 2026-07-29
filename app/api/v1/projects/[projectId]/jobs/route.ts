import {
  authenticateRequest,
  apiOk,
  apiError,
  corsPreflight,
  requireProject,
} from '@/lib/api';
import prisma from '@/lib/prisma';

export const runtime = 'nodejs';
export async function OPTIONS() {
  return corsPreflight();
}

type Ctx = { params: Promise<{ projectId: string }> };

/**
 * GET — list translate jobs for a project.
 *
 * Query params:
 *   status       Filter by TranslateJob.status (comma-separated)
 *   limit        Default 50, max 200
 *   cursor       Cursor-paginate by createdAt desc (jobId)
 */
export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  const { searchParams } = new URL(req.url);
  const statusParam = searchParams.get('status');
  const limit = Math.min(
    Math.max(parseInt(searchParams.get('limit') || '50', 10) || 50, 1),
    200,
  );
  const cursor = searchParams.get('cursor');

  const where: {
    projectId: string;
    status?: { in: string[] };
  } = { projectId };
  if (statusParam) {
    const list = statusParam
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (list.length > 0) where.status = { in: list };
  }

  const jobs = await prisma.translateJob.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: {
      id: true,
      type: true,
      trigger: true,
      status: true,
      targetLanguages: true,
      itemCount: true,
      doneCount: true,
      tmHitCount: true,
      providerCallCount: true,
      failedCount: true,
      quarantinedCount: true,
      costCentsActual: true,
      budgetRunCents: true,
      createdAt: true,
      startedAt: true,
      finishedAt: true,
      error: true,
    },
  });

  const hasMore = jobs.length > limit;
  const items = hasMore ? jobs.slice(0, limit) : jobs;
  const nextCursor = hasMore ? items[items.length - 1]?.id : null;

  return apiOk({
    items: items.map((j) => ({
      id: j.id,
      type: j.type,
      trigger: j.trigger,
      status: j.status,
      targetLanguages: j.targetLanguages,
      progress: {
        total: j.itemCount,
        done: j.doneCount,
        tmHits: j.tmHitCount,
        providerCalls: j.providerCallCount,
        failed: j.failedCount,
        quarantined: j.quarantinedCount,
      },
      costCentsActual: j.costCentsActual,
      budgetRunCents: j.budgetRunCents,
      createdAt: j.createdAt,
      startedAt: j.startedAt,
      finishedAt: j.finishedAt,
      error: j.error,
    })),
    nextCursor,
  });
}
