import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getLimits, isUnlimited } from '@/lib/limits';
import { clientIp, rateLimit } from '@/lib/rate-limit';
import { recordCdnHit } from '@/lib/cdn-stats';
import { isSafeCdnSegment } from '@/lib/cdn-paths';
import { buildWorkingVariantNamespace, findActiveVariant } from '@/lib/source-release-preview';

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
 * VAR-03: GET /api/cdn/:projectId/:version/variants/:variantSlug/:lng/:ns(.json)
 * Serves a published variant bundle (or live working copy + variant overrides for "latest").
 * Unknown project, unknown variant, archived variant, or unpublished slice → 404.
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

    const variant = await findActiveVariant(projectId, variantSlug);
    if (!variant) {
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

    const rateHeader: Record<string, string> =
      ipLimit || projLimit
        ? {
            'X-RateLimit-Remaining': String(
              Math.min(
                ipLimit?.remaining ?? Number.MAX_SAFE_INTEGER,
                projLimit?.remaining ?? Number.MAX_SAFE_INTEGER,
              ),
            ),
          }
        : {};

    if (version === 'latest') {
      const data = await buildWorkingVariantNamespace(projectId, variant, ns, lng);
      try {
        await recordCdnHit(projectId, 'latest', variantSlug);
      } catch {
        /* ignore */
      }
      return NextResponse.json(data, {
        headers: corsHeaders({
          'Cache-Control': 'public, max-age=30, stale-while-revalidate=60',
          ...rateHeader,
          'X-CDN-Source': 'working-copy-variant',
        }),
      });
    }

    const row = await prisma.publishedCatalog.findUnique({
      where: {
        projectId_version_variantSlug_languageCode_namespace: {
          projectId,
          version,
          variantSlug,
          languageCode: lng,
          namespace: ns,
        },
      },
    });
    if (!row) {
      return NextResponse.json(
        { error: 'Catalog not found' },
        { status: 404, headers: corsHeaders() },
      );
    }

    try {
      await recordCdnHit(projectId, version, variantSlug);
    } catch {
      /* ignore */
    }

    const etag = row.contentHash ? `"${row.contentHash}"` : null;
    const incomingEtag = req.headers.get('if-none-match');
    if (etag && incomingEtag === etag) {
      return new NextResponse(null, {
        status: 304,
        headers: corsHeaders({
          'Cache-Control': 'public, max-age=0, must-revalidate',
          ETag: etag,
          ...rateHeader,
          'X-CDN-Source': 'variant-catalog',
        }),
      });
    }

    return NextResponse.json((row.data as Record<string, string>) || {}, {
      headers: corsHeaders({
        'Cache-Control': 'public, max-age=0, must-revalidate',
        ...(etag ? { ETag: etag } : {}),
        ...rateHeader,
        'X-CDN-Source': 'variant-catalog',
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
