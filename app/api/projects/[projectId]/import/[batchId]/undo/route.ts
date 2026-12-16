import { NextResponse } from 'next/server';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { undoImport } from '@/lib/import-batch';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string; batchId: string }> };

/** P2-04: revert every value in one import batch to the revision it had before. */
export async function POST(req: Request, ctx: Ctx) {
  const { projectId, batchId } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'keys.write');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const result = await undoImport({
    projectId,
    batchId,
    actor: { userId: auth.actor.userId, email: auth.actor.email },
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true, restored: result.restored });
}
