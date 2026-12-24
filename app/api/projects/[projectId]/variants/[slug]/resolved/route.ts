import { NextResponse } from 'next/server';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { resolveVariantTranslations } from '@/lib/variants';
import { decodeVariantSlug, legacyVariantErrorResponse } from '@/lib/variants-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ projectId: string; slug: string }> };

/** GET /api/projects/:projectId/variants/:slug/resolved — resolve effective translations. */
export async function GET(req: Request, ctx: Ctx) {
  const { projectId, slug } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'read');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const sp = new URL(req.url).searchParams;
  const languageCode = (sp.get('lng') || sp.get('languageCode') || '').trim() || undefined;
  const namespace = sp.get('namespace')?.trim() || undefined;
  const includeDrafts = sp.get('includeDrafts') === 'true';
  const includeInherited = sp.get('includeInherited') === 'true';

  const decoded = decodeVariantSlug(slug);
  try {
    const entries = await resolveVariantTranslations(projectId, decoded, {
      languageCode,
      namespace,
      includeDrafts,
      includeInherited,
    });
    return NextResponse.json({
      projectId,
      slug: decoded,
      includeDrafts,
      count: entries.length,
      entries,
    });
  } catch (err) {
    return legacyVariantErrorResponse(err);
  }
}
