import { NextResponse } from 'next/server';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { listReleasePins, upsertReleasePin, type KeyRef } from '@/lib/source-releases';
import {
  decodeReleaseName,
  legacyReleaseErrorResponse,
  readJsonObject,
} from '@/lib/source-releases-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ projectId: string; name: string }> };

function parseIntParam(raw: string | null): number | undefined {
  if (raw === null || !raw.trim()) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

/** GET /api/projects/:projectId/releases/:name/pins — list & filter pins for a release. */
export async function GET(req: Request, ctx: Ctx) {
  const { projectId, name } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'read');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const url = new URL(req.url);
  const search = url.searchParams.get('search') ?? undefined;
  const languageCode = url.searchParams.get('languageCode') ?? undefined;
  const limit = parseIntParam(url.searchParams.get('limit'));
  const offset = parseIntParam(url.searchParams.get('offset'));

  try {
    const result = await listReleasePins(projectId, decodeReleaseName(name), {
      search,
      languageCode,
      limit,
      offset,
    });
    return NextResponse.json({ projectId, ...result });
  } catch (err) {
    return legacyReleaseErrorResponse(err);
  }
}

/** PUT /api/projects/:projectId/releases/:name/pins — upsert a hotfix pin on a frozen release. */
export async function PUT(req: Request, ctx: Ctx) {
  const { projectId, name } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'publish');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await readJsonObject(req);
  if (!body) {
    return NextResponse.json(
      { error: 'Body must be a JSON object', code: 'invalid_json' },
      { status: 400 },
    );
  }

  try {
    const pin = await upsertReleasePin(projectId, decodeReleaseName(name), {
      keyId: body.keyId,
      key: body.key as KeyRef | undefined,
      languageCode: body.languageCode,
      value: body.value,
      translationRevisionId: body.translationRevisionId,
    });
    return NextResponse.json({ projectId, pin });
  } catch (err) {
    return legacyReleaseErrorResponse(err);
  }
}
