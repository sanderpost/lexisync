import { NextResponse } from 'next/server';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { freezeRelease } from '@/lib/source-releases';
import { decodeReleaseName, legacyReleaseErrorResponse } from '@/lib/source-releases-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ projectId: string; name: string }> };

/** POST /api/projects/:projectId/releases/:name/freeze — freeze and pin values (idempotent). */
export async function POST(_req: Request, ctx: Ctx) {
  const { projectId, name } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'publish');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const result = await freezeRelease(projectId, decodeReleaseName(name));
    return NextResponse.json({ projectId, ...result });
  } catch (err) {
    return legacyReleaseErrorResponse(err);
  }
}
