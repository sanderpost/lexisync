import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { buildExportCatalog, renderExport } from '@/lib/export-catalog';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string }> };

function list(url: URL, name: string): string[] {
  return url.searchParams
    .getAll(name)
    .flatMap((value) => value.split(','))
    .map((value) => value.trim())
    .filter(Boolean);
}

/**
 * P2-04: download the project. `format` is a lib/formats id, or nested/flat JSON.
 * `onlyApproved=1` uses approvedRevisionId for target languages.
 * `zip=1` (or more than one file) returns a zip. The body is at most 20 MB.
 */
export async function GET(req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'read');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { referenceLng: true },
  });
  if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const url = new URL(req.url);
  const format = url.searchParams.get('format') || 'json-nested';
  const catalog = await buildExportCatalog({
    projectId,
    referenceLng: project.referenceLng || 'en',
    languages: list(url, 'language'),
    namespaces: list(url, 'namespace'),
    onlyApproved: url.searchParams.get('onlyApproved') === '1',
  });
  const rendered = renderExport({
    format,
    catalog,
    sourceLanguage: project.referenceLng || 'en',
    zip: url.searchParams.get('zip') === '1',
  });
  if (!rendered.ok) {
    return NextResponse.json({ error: rendered.error }, { status: rendered.status });
  }
  const body = Buffer.from(rendered.file.body);
  return new NextResponse(body, {
    headers: {
      'content-type': rendered.file.contentType,
      'content-disposition': `attachment; filename="${rendered.file.filename}"`,
      'content-length': String(body.length),
    },
  });
}
