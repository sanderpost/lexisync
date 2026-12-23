import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { createOrEnsureRelease, listReleases } from '@/lib/source-releases';
import {
  legacyReleaseErrorResponse,
  parseKeySelectors,
  readJsonObject,
} from '@/lib/source-releases-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ projectId: string }> };

/** GET /api/projects/:projectId/releases — list source releases for the dashboard Releases tab. */
export async function GET(_req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'read');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const [releases, languageRows, firstNamespace] = await Promise.all([
    listReleases(projectId),
    prisma.projectLanguage.findMany({
      where: { projectId },
      select: { code: true },
      orderBy: { code: 'asc' },
    }),
    prisma.namespace.findFirst({
      where: { projectId },
      select: { name: true },
      orderBy: { name: 'asc' },
    }),
  ]);

  return NextResponse.json({
    projectId,
    canPublish: auth.access.can('publish'),
    languages: languageRows.map((l) => l.code),
    defaultNamespace: firstNamespace?.name ?? 'common',
    releases,
  });
}

/** POST /api/projects/:projectId/releases — create (or idempotently return) a source release. */
export async function POST(req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'publish');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await readJsonObject(req);
  if (!body) {
    return NextResponse.json(
      { error: 'Body must be a JSON object', code: 'invalid_json' },
      { status: 400 },
    );
  }

  const keys = parseKeySelectors(body.keys);
  if (keys === null) {
    return NextResponse.json(
      {
        error: 'keys must be an array of key ids or { namespace, identifier } objects',
        code: 'validation_error',
      },
      { status: 400 },
    );
  }

  const basedOn =
    typeof body.basedOn === 'string' && body.basedOn.trim() ? body.basedOn.trim() : undefined;
  const freezePrevious = typeof body.freezePrevious === 'boolean' ? body.freezePrevious : undefined;

  try {
    const result = await createOrEnsureRelease({
      projectId,
      name: typeof body.name === 'string' ? body.name : '',
      basedOn,
      keys,
      freezePrevious,
      createdBy: 'dashboard',
    });
    return NextResponse.json({ projectId, ...result }, { status: result.created ? 201 : 200 });
  } catch (err) {
    return legacyReleaseErrorResponse(err);
  }
}
