import { NextResponse } from 'next/server';
import { getPublishedNamespace, buildWorkingNamespace } from '@/lib/catalog';
import prisma from '@/lib/prisma';
import { getLimits, isUnlimited } from '@/lib/limits';
import { clientIp, rateLimit } from '@/lib/rate-limit';
import { recordCdnHit } from '@/lib/cdn-stats';

export const runtime = 'nodejs';

/**
 * Legacy CDN path — kept for backward compatibility.
 * Prefer: /cdn/{projectId}/{version}/{lng}/{ns}  (Blob-backed, no DB on published hits)
 *   or    {NEXT_PUBLIC_CDN_URL}/{projectId}/{version}/{lng}/{ns}.json
 *
 * Published versions: 308 → /cdn/...
 * latest: still served here from working copy (DB).
 */
export async function GET(
  req: Request,
  ctx: { params: Promise<{ projectId: string; version: string; lng: string; ns: string }> },
) {
  try {
    const { projectId, version, lng, ns } = await ctx.params;
    if (!projectId || !version || !lng || !ns) {
      return NextResponse.json({ error: 'Missing path segments' }, { status: 400 });
    }

    // Permanent-ish redirect to new CDN surface for published catalogs
    if (version !== 'latest') {
      const url = new URL(req.url);
      url.pathname = `/cdn/${encodeURIComponent(projectId)}/${encodeURIComponent(version)}/${encodeURIComponent(lng)}/${encodeURIComponent(ns)}`;
      return NextResponse.redirect(url, 308);
    }

    const project = await prisma.project.findUnique({
      where: { id: projectId },
      select: { organizationId: true },
    });
    if (!project) {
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

    const data = await buildWorkingNamespace(projectId, ns, lng);

    try {
      await recordCdnHit(projectId, 'latest');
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
        'X-CDN-Source': 'working-copy',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
