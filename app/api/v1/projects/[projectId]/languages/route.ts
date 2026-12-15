import prisma from '@/lib/prisma';
import {
  authenticateRequest,
  apiOk,
  apiError,
  corsPreflight,
  requireProject,
  listProjectLanguages,
} from '@/lib/api';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string }> };

export async function OPTIONS() {
  return corsPreflight();
}

export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  const rows = await prisma.projectLanguage.findMany({
    where: { projectId },
    orderBy: [{ isSource: 'desc' }, { code: 'asc' }],
  });

  if (rows.length) {
    return apiOk({
      projectId,
      referenceLng: project.referenceLng,
      languages: rows.map((r) => ({
        code: r.code,
        name: r.name,
        isSource: r.isSource,
      })),
    });
  }

  // Infer + materialize source language for convenience
  const codes = await listProjectLanguages(projectId);
  return apiOk({
    projectId,
    referenceLng: project.referenceLng,
    languages: codes.map((code) => ({
      code,
      name: code,
      isSource: code === project.referenceLng,
      inferred: true,
    })),
  });
}

export async function POST(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write', 'project.manage');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  let body: { code?: string; name?: string; isSource?: boolean };
  try {
    body = await req.json();
  } catch {
    return apiError('invalid_json', 'Body must be JSON');
  }

  const code = body.code?.trim().toLowerCase();
  if (!code || !/^[a-z]{2,3}(-[a-z0-9]+)?$/i.test(code)) {
    return apiError(
      'validation_error',
      'code must be a BCP-47-like language tag (e.g. en, nl, en-US)',
    );
  }

  // Ensure source language exists
  await prisma.projectLanguage.upsert({
    where: { projectId_code: { projectId, code: project.referenceLng } },
    create: {
      projectId,
      code: project.referenceLng,
      name: project.referenceLng,
      isSource: true,
    },
    update: {},
  });

  const lang = await prisma.projectLanguage.upsert({
    where: { projectId_code: { projectId, code } },
    create: {
      projectId,
      code,
      name: body.name?.trim() || code,
      isSource: Boolean(body.isSource) || code === project.referenceLng,
    },
    update: {
      name: body.name?.trim() || undefined,
      isSource: body.isSource === undefined ? undefined : Boolean(body.isSource),
    },
  });

  if (lang.isSource && code !== project.referenceLng) {
    await prisma.project.update({
      where: { id: projectId },
      data: { referenceLng: code },
    });
  }

  return apiOk({ code: lang.code, name: lang.name, isSource: lang.isSource }, { status: 201 });
}
