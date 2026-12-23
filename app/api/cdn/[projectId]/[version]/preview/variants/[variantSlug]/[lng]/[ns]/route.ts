import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getLimits, isUnlimited } from '@/lib/limits';
import { clientIp, rateLimit } from '@/lib/rate-limit';
import { recordCdnHit } from '@/lib/cdn-stats';
import { isSafeCdnSegment } from '@/lib/cdn-paths';
import {
  buildReleaseVariantPreviewNamespace,
  findActiveVariant,
  findPreviewRelease,
} from '@/lib/source-release-preview';

export const runtime = 'nodejs';

function corsHeaders(extra: Record<string, string> = {}) {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS, HEAD',
    'Access-Control-Allow-Headers': 'Content-Type, If-None-Match',
    ...extra,
  };
}

/**
 * VAR-03: Source Release preview with active variant overrides (child -> parent -> Base).
 * GET /api/cdn/:projectId/:version/preview/variants/:variantSlug/:lng/:ns(.json)
 */
export async function GET(
  req: Request,
  ctx: {
    params: Promise<{
      projectId: string;
      version: string;
      variantSlug: string;
      lng: string;
      ns: string;
    }>;
  },
) {
  try {
    let { projectId, version, variantSlug, lng, ns } = await ctx.params;
    ns = ns.replace(/\.json$/i, '');
    if (![projectId, version, variantSlug, lng, ns].every(isSafeCdnSegment)) {
      return NextResponse.json(
        { error: 'Invalid path segment' },
        { status: 400, headers: corsHeaders() },
      );
    }

    const project = await prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true },
    });
    if (!project) {
      return NextResponse.json({ error: 'Not found' }, { status: 404, headers: corsHeaders() });
    }

    const [release, variant] = await Promise.all([
      findPreviewRelease(projectId, version),
      findActiveVariant(projectId, variantSlug),
    ]);
    if (!release || !variant) {
      return NextResponse.json({ error: 'Not found' }, { status: 404, headers: corsHeaders() });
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
          headers: corsHeaders({ 'Retry-After': '3600' }),
        },
      );
    }

    const data = await buildReleaseVariantPreviewNamespace(projectId, release.id, variant, ns, lng);

    try {
      await recordCdnHit(projectId, `preview:${version}`, variantSlug);
    } catch {
      /* ignore */
    }

    return NextResponse.json(data, {
      headers: corsHeaders({
        'Cache-Control': 'public, max-age=30, stale-while-revalidate=60',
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
        'X-CDN-Source': 'working-copy-preview-variant',
      }),
    });
  } catch {
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500, headers: corsHeaders() },
    );
  }
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders() });
}

export async function HEAD(
  req: Request,
  ctx: {
    params: Promise<{
      projectId: string;
      version: string;
      variantSlug: string;
      lng: string;
      ns: string;
    }>;
  },
) {
  const res = await GET(req, ctx);
  return new NextResponse(null, { status: res.status, headers: res.headers });
}
