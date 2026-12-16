import { NextResponse } from 'next/server';
import { authenticateRequest, apiError, corsPreflight, requireProject } from '@/lib/api';
import { mayDo } from '@/lib/access';
import { FormatParseError } from '@/lib/formats/types';
import prisma from '@/lib/prisma';
import { isImportError, readImportPayload } from '@/lib/tm-glossary/import-request';
import { exchangeTm, exportProjectTmx } from '@/lib/tm-glossary/tm-service';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string }> };

const XML_HEADERS = {
  'Content-Type': 'application/xml; charset=utf-8',
  'Content-Disposition': 'attachment; filename="translation-memory.tmx"',
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Access-Control-Allow-Origin': '*',
};

export async function OPTIONS() {
  return corsPreflight();
}

export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read', 'read');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);
  const exported = await exportProjectTmx(auth.org.id, projectId);
  if (!exported) return apiError('not_found', 'Project not found', 404);
  return new NextResponse(exported.xml, { status: 200, headers: XML_HEADERS });
}

export async function POST(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read', 'read');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);
  const payload = await readImportPayload(req);
  if (isImportError(payload)) return apiError('bad_request', payload.error, payload.status);
  if (payload.mode === 'import' && !mayDo(auth.org, 'project.manage')) {
    return apiError('forbidden', 'Your API key may not do this.', 403);
  }
  const actor = await actorForCredential(auth.org.credentialId);
  try {
    const result = await exchangeTm({
      organizationId: auth.org.id,
      projectId,
      content: payload.content,
      mode: payload.mode,
      conflict: payload.conflict,
      actor,
      via: 'api',
      credentialId: auth.org.credentialId,
    });
    if (!result) return apiError('not_found', 'Project not found', 404);
    return NextResponse.json(result, {
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, x-api-key, Authorization',
      },
    });
  } catch (error) {
    if (error instanceof FormatParseError) return apiError('bad_request', error.message, 400);
    console.error('[api/v1/projects/tmx]', error);
    return apiError('internal', 'Internal Server Error', 500);
  }
}

async function actorForCredential(credentialId: string | null): Promise<{
  userId: string | null;
  email: string | null;
}> {
  if (!credentialId) return { userId: null, email: null };
  const credential = await prisma.apiCredential.findUnique({
    where: { id: credentialId },
    select: { createdById: true },
  });
  const userId = credential?.createdById ?? null;
  if (!userId) return { userId: null, email: null };
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  return { userId, email: user?.email ?? null };
}
