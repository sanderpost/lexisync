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
 * Locize-style CDN:
 *   GET /api/cdn/:projectId/:version/:lng/:ns
 */
export async function GET(
  req: Request,
  ctx: { params: Promise<{ projectId: string; version: string; lng: string; ns: string }> }
) {
  try {
    const { projectId, version, lng, ns } = await ctx.params;
    if (!projectId || !version || !lng || !ns) {
      return NextResponse.json({ error: 'Missing path segments' }, { status: 400 });
    }

    const project = await prisma.project.findUnique({
      where: { id: projectId },
      select: {
        organizationId: true,
        organization: { select: { id: true } },
      },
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
        }
      );
    }

    try {
      const monthHits = await sumOrgCdnHitsMonth(project.organizationId);
      if (monthHits >= plan.maxCdnReadsPerMonth) {
        return NextResponse.json(
          {
            error: `Monthly CDN quota exceeded (${plan.maxCdnReadsPerMonth.toLocaleString()} on ${plan.name}). Upgrade or wait until next month.`,
          },
          {
            status: 429,
            headers: { 'Access-Control-Allow-Origin': '*', 'Retry-After': '86400' },
          }
        );
      }
    } catch {
      /* stats missing mid-deploy — don't block CDN */
    }

    let data: Record<string, string> | null;
    if (version === 'latest') {
      data = await buildWorkingNamespace(projectId, ns, lng);
    } else {
      data = await getPublishedNamespace(projectId, version, lng, ns);
      if (data === null) {
        return NextResponse.json({ error: 'Catalog version not found' }, { status: 404 });
      }
    }

    try {
      await recordCdnHit(projectId, version);
    } catch {
      /* ignore stats write failures */
    }

    return NextResponse.json(data, {
      headers: {
        'Cache-Control':
          version === 'latest'
            ? 'public, max-age=30, stale-while-revalidate=60'
            : 'public, max-age=31536000, immutable',
        'Access-Control-Allow-Origin': '*',
        'X-RateLimit-Remaining': String(Math.min(ipLimit.remaining, projLimit.remaining)),
      },
    });
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
