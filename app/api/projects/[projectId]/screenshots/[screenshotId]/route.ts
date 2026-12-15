export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { readScreenshot } from '@/lib/screenshot-storage';

type Ctx = { params: Promise<{ projectId: string; screenshotId: string }> };

/** ED-18: the image, for signed-in project members only (never via the CDN). */
export async function GET(_req: Request, ctx: Ctx) {
  const { projectId, screenshotId } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'read');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const shot = await prisma.screenshot.findFirst({
    where: { id: screenshotId, projectId },
    select: { path: true, contentType: true },
  });
  const body = shot ? await readScreenshot(shot.path) : null;
  if (!shot || !body) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return new NextResponse(body as BodyInit, {
    status: 200,
    headers: {
      'Content-Type': shot.contentType,
      'Content-Length': String(body.length),
      // Content never changes for an id; private: shared caches must not keep it.
      'Cache-Control': 'private, max-age=86400, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
    },
  });
}
