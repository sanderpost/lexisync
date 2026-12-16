import { NextResponse } from 'next/server';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { MAX_IMPORT_ROWS } from '@/lib/formats/detect';
import { applyImport } from '@/lib/import-batch';
import { isImportStatus, isImportStrategy, normalizeImportEntries } from '@/lib/import-plan';
import { readImportJson } from '@/lib/import-request';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string }> };

/**
 * P2-04: write one import batch. `strategy` is overwrite, fill_empty or skip.
 * `contentStatus` is draft or active. The response `batchId` is what undo uses.
 */
export async function POST(req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'keys.write');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const json = await readImportJson(req);
  if (!json.ok) return NextResponse.json({ error: json.error }, { status: json.status });
  const body = json.body as {
    entries?: unknown;
    language?: unknown;
    strategy?: unknown;
    contentStatus?: unknown;
    filename?: unknown;
    format?: unknown;
  };
  if (!isImportStrategy(body.strategy)) {
    return NextResponse.json(
      { error: 'strategy must be overwrite, fill_empty or skip' },
      { status: 400 },
    );
  }
  if (!isImportStatus(body.contentStatus)) {
    return NextResponse.json({ error: 'contentStatus must be draft or active' }, { status: 400 });
  }
  const language = typeof body.language === 'string' ? body.language : null;
  const parsed = normalizeImportEntries(body.entries, {
    fallbackLanguage: language,
    maxRows: MAX_IMPORT_ROWS,
  });
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const result = await applyImport({
      projectId,
      entries: parsed.entries,
      strategy: body.strategy,
      contentStatus: body.contentStatus,
      actor: { userId: auth.actor.userId, email: auth.actor.email },
      filename: typeof body.filename === 'string' ? body.filename.slice(0, 240) : null,
      format: typeof body.format === 'string' ? body.format.slice(0, 40) : null,
    });
    return NextResponse.json({ ...result, warnings: parsed.warnings });
  } catch {
    return NextResponse.json({ error: 'Import failed' }, { status: 500 });
  }
}
