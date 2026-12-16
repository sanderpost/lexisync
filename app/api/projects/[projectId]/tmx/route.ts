import { NextResponse } from 'next/server';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { FormatParseError } from '@/lib/formats/types';
import { isImportError, readImportPayload } from '@/lib/tm-glossary/import-request';
import { exchangeTm, exportProjectTmx } from '@/lib/tm-glossary/tm-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ projectId: string }> };

const XML_HEADERS = {
  'Content-Type': 'application/xml; charset=utf-8',
  'Content-Disposition': 'attachment; filename="translation-memory.tmx"',
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
};

export async function GET(_req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'read');
  if (!('project' in auth) || !auth.organizationId) {
    const status = 'status' in auth ? (auth.status ?? 401) : 401;
    const error = 'error' in auth ? auth.error : 'Unauthorized';
    return NextResponse.json({ error }, { status });
  }
  const exported = await exportProjectTmx(auth.organizationId, projectId);
  if (!exported) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return new NextResponse(exported.xml, { status: 200, headers: XML_HEADERS });
}

export async function POST(req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'read');
  if (!('project' in auth) || !auth.organizationId || !auth.access || !auth.actor) {
    const status = 'status' in auth ? (auth.status ?? 401) : 401;
    const error = 'error' in auth ? auth.error : 'Unauthorized';
    return NextResponse.json({ error }, { status });
  }
  const payload = await readImportPayload(req);
  if (isImportError(payload)) {
    return NextResponse.json({ error: payload.error }, { status: payload.status });
  }
  if (payload.mode === 'import' && !auth.access.can('project.manage')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  try {
    const result = await exchangeTm({
      organizationId: auth.organizationId,
      projectId,
      content: payload.content,
      mode: payload.mode,
      conflict: payload.conflict,
      actor: { userId: auth.actor.userId, email: auth.actor.email },
      via: 'dashboard',
    });
    if (!result) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof FormatParseError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error('[api/projects/tmx]', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
