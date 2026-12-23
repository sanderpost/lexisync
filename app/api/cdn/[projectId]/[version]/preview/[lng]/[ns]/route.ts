import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getLimits, isUnlimited } from '@/lib/limits';
import { clientIp, rateLimit } from '@/lib/rate-limit';
import { recordCdnHit } from '@/lib/cdn-stats';
import { buildReleasePreviewNamespace, findPreviewRelease } from '@/lib/source-release-preview';

export const runtime = 'nodejs';

/**
 * SR-05: Source Release preview (working copy scoped to the release key manifest).
 * GET /api/cdn/:projectId/:version/preview/:lng/:ns
 * Served through /cdn/:projectId/:version/preview/:lng/:ns (edge proxy), like "latest".
 */
export async function GET(
  req: Request,
  ctx: { params: Promise<{ projectId: string; version: string; lng: string; ns: string }> },
) {
  try {
    let { projectId, version, lng, ns } = await ctx.params;
    ns = ns.replace(/\.json$/i, '');
    if (!projectId || !version || !lng || !ns) {
      return NextResponse.json({ error: 'Missing path segments' }, { status: 400 });
    }

    const project = await prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true },
    });
    if (!project) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    const release = await findPreviewRelease(projectId, version);
    if (!release) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    const limits = getLimits();
    const ip = clientIp(req);
    const hour = 60 * 60 * 1000;

    const ipLimit = isUnlimited(limits.cdnReadsPerIpPerHour)
      ? null
      : await rateLimit({
          key: `cdn:ip:${ip}`,
          limit: limits.cdnReadsPerIpPerHour,
          windowMs: hour,
        });
    const projLimit = isUnlimited(limits.cdnReadsPerHour)
      ? null
      : await rateLimit({
          key: `cdn:proj:${projectId}`,
          limit: limits.cdnReadsPerHour,
          windowMs: hour,
        });
    if ((ipLimit && !ipLimit.ok) || (projLimit && !projLimit.ok)) {
      return NextResponse.json(
        { error: 'CDN rate limit exceeded. Try again later.' },
        {
          status: 429,
          headers: {
            'Retry-After': '3600',
            'Access-Control-Allow-Origin': '*',
          },
        },
      );
    }

    const data = await buildReleasePreviewNamespace(projectId, release.id, ns, lng);

    try {
      await recordCdnHit(projectId, `preview:${version}`);
    } catch {
      /* ignore */
    }

    return NextResponse.json(data, {
      headers: {
        'Cache-Control': 'public, max-age=30, stale-while-revalidate=60',
        'Access-Control-Allow-Origin': '*',
        ...(ipLimit || projLimit
          ? {
              'X-RateLimit-Remaining': String(
                Math.min(
                  ipLimit?.remaining ?? Number.MAX_SAFE_INTEGER,
                  projLimit?.remaining ?? Number.MAX_SAFE_INTEGER,
                ),
              ),
            }
          : {}),
        'X-CDN-Source': 'working-copy-preview',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
