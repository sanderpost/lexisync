import { NextResponse } from 'next/server';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { MAX_IMPORT_ROWS } from '@/lib/formats/detect';
import { previewImport } from '@/lib/import-batch';
import { normalizeImportEntries } from '@/lib/import-plan';
import { readImportJson } from '@/lib/import-request';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string }> };

/** P2-04: compare an upload with the project. Writes nothing. */
export async function POST(req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'keys.write');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const json = await readImportJson(req);
  if (!json.ok) return NextResponse.json({ error: json.error }, { status: json.status });
  const body = json.body as { entries?: unknown; language?: unknown };
  const language = typeof body.language === 'string' ? body.language : null;
  const parsed = normalizeImportEntries(body.entries, {
    fallbackLanguage: language,
    maxRows: MAX_IMPORT_ROWS,
  });
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const preview = await previewImport(projectId, parsed.entries);
  return NextResponse.json({ ...preview, warnings: parsed.warnings });
}
