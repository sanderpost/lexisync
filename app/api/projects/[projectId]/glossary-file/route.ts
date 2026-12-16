import { NextResponse } from 'next/server';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { FormatParseError } from '@/lib/formats/types';
import {
  exportFormat,
  isGlossaryError,
  readGlossaryPayload,
} from '@/lib/tm-glossary/glossary-request';
import { exchangeGlossary, exportProjectGlossary } from '@/lib/tm-glossary/glossary-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ projectId: string }> };

function fileHeaders(contentType: string, filename: string) {
  return {
    'Content-Type': contentType,
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  };
}

export async function GET(req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'read');
  if (!('project' in auth) || !auth.organizationId) {
    const status = 'status' in auth ? (auth.status ?? 401) : 401;
    const error = 'error' in auth ? auth.error : 'Unauthorized';
    return NextResponse.json({ error }, { status });
  }
  const format = exportFormat(req);
  if (!format) return NextResponse.json({ error: 'format must be csv or tbx' }, { status: 400 });
  const exported = await exportProjectGlossary(auth.organizationId, projectId, format);
  if (!exported) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return new NextResponse(exported.body, {
    status: 200,
    headers: fileHeaders(exported.contentType, exported.filename),
  });
}

export async function POST(req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'read');
  if (!('project' in auth) || !auth.organizationId || !auth.access || !auth.actor) {
    const status = 'status' in auth ? (auth.status ?? 401) : 401;
    const error = 'error' in auth ? auth.error : 'Unauthorized';
    return NextResponse.json({ error }, { status });
  }
  const payload = await readGlossaryPayload(req);
  if (isGlossaryError(payload)) {
    return NextResponse.json({ error: payload.error }, { status: payload.status });
  }
  if (payload.mode === 'import' && !auth.access.can('project.manage')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  try {
    const result = await exchangeGlossary({
      organizationId: auth.organizationId,
      projectId,
      content: payload.content,
      format: payload.format,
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
    console.error('[api/projects/glossary-file]', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
