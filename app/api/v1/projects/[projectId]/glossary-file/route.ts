import { NextResponse } from 'next/server';
import { authenticateRequest, apiError, corsPreflight, requireProject } from '@/lib/api';
import { mayDo } from '@/lib/access';
import { FormatParseError } from '@/lib/formats/types';
import prisma from '@/lib/prisma';
import {
  exportFormat,
  isGlossaryError,
  readGlossaryPayload,
} from '@/lib/tm-glossary/glossary-request';
import { exchangeGlossary, exportProjectGlossary } from '@/lib/tm-glossary/glossary-service';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string }> };

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, x-api-key, Authorization',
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
  const format = exportFormat(req);
  if (!format) return apiError('bad_request', 'format must be csv or tbx', 400);
  const exported = await exportProjectGlossary(auth.org.id, projectId, format);
  if (!exported) return apiError('not_found', 'Project not found', 404);
  return new NextResponse(exported.body, {
    status: 200,
    headers: {
      'Content-Type': exported.contentType,
      'Content-Disposition': `attachment; filename="${exported.filename}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Access-Control-Allow-Origin': '*',
    },
  });
}

export async function POST(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read', 'read');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);
  const payload = await readGlossaryPayload(req);
  if (isGlossaryError(payload)) return apiError('bad_request', payload.error, payload.status);
  if (payload.mode === 'import' && !mayDo(auth.org, 'project.manage')) {
    return apiError('forbidden', 'Your API key may not do this.', 403);
  }
  const actor = await actorForCredential(auth.org.credentialId);
  try {
    const result = await exchangeGlossary({
      organizationId: auth.org.id,
      projectId,
      content: payload.content,
      format: payload.format,
      mode: payload.mode,
      conflict: payload.conflict,
      actor,
      via: 'api',
      credentialId: auth.org.credentialId,
    });
    if (!result) return apiError('not_found', 'Project not found', 404);
    return NextResponse.json(result, { headers: CORS });
  } catch (error) {
    if (error instanceof FormatParseError) return apiError('bad_request', error.message, 400);
    console.error('[api/v1/projects/glossary-file]', error);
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
