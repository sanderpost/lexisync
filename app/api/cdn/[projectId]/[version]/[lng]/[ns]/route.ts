import { NextResponse } from 'next/server';
import { getPublishedNamespace, buildWorkingNamespace } from '@/lib/catalog';
import prisma from '@/lib/prisma';
import { PLANS } from '@/lib/plans';
import { clientIp, rateLimit } from '@/lib/rate-limit';
import { recordCdnHit } from '@/lib/cdn-stats';
import { sumOrgCdnHitsMonth } from '@/lib/subscription';
import { getOrgEffectivePlan } from '@/lib/billing';

export const runtime = 'nodejs';

/**
 * Legacy CDN path — kept for backward compatibility.
 * Prefer: /cdn/{projectId}/{version}/{lng}/{ns}  (Blob-backed, no DB on published hits)
 *   or    https://cdn.lexisync.app/{projectId}/{version}/{lng}/{ns}.json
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

    const { planId } = await getOrgEffectivePlan(project.organizationId);
    const plan = PLANS[planId] ?? PLANS.free;
    const ip = clientIp(req);

    const ipLimit = rateLimit({
      key: `cdn:ip:${ip}`,
      limit: Math.min(2_000, plan.maxCdnReadsPerHour),
      windowMs: 60 * 60 * 1000,
    });
    const projLimit = rateLimit({
      key: `cdn:proj:${projectId}`,
      limit: plan.maxCdnReadsPerHour,
      windowMs: 60 * 60 * 1000,
    });
    if (!ipLimit.ok || !projLimit.ok) {
      return NextResponse.json(
        { error: 'CDN rate limit exceeded. Try again later or upgrade.' },
        {
          status: 429,
          headers: {
            'Retry-After': '3600',
            'Access-Control-Allow-Origin': '*',
          },
        },
      );
    }

    try {
      const monthHits = await sumOrgCdnHitsMonth(project.organizationId);
      if (monthHits >= plan.maxCdnReadsPerMonth) {
        return NextResponse.json(
          {
            error: `Monthly CDN quota exceeded (${plan.maxCdnReadsPerMonth.toLocaleString()} on ${plan.name}).`,
          },
          {
            status: 429,
            headers: { 'Access-Control-Allow-Origin': '*', 'Retry-After': '86400' },
          },
        );
      }
    } catch {
      /* ignore */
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
        'X-RateLimit-Remaining': String(Math.min(ipLimit.remaining, projLimit.remaining)),
        'X-CDN-Source': 'working-copy',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
