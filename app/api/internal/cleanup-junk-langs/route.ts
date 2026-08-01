import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';

const JUNK_CODE = /[^a-zA-Z0-9-]/.test.bind(/[^a-zA-Z0-9-]/);
const isValid = (code: string) => /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})?$/.test(code.trim());

/**
 * POST /api/internal/cleanup-junk-langs
 * One-shot cleanup: delete ProjectLanguage rows whose `code` is not a valid
 * BCP-47-ish token ("…" / "" / whitespace / emoji / etc.). Also wipes
 * Translations referencing those codes so we don't recreate them next load.
 *
 * Returns counts so the operator can confirm what was removed.
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET || process.env.INTERNAL_JOB_SECRET;
  if (!secret)
    return NextResponse.json({ error: 'Internal secret not configured' }, { status: 503 });
  if (req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const all = await prisma.projectLanguage.findMany({
    select: { projectId: true, code: true, id: true },
  });
  const junk = all.filter((l) => !isValid(l.code));
  if (junk.length === 0) {
    return NextResponse.json({ removed: 0, languages: [], translations: 0 });
  }

  // Group by project for the deletes
  const byProject = new Map<string, string[]>();
  for (const l of junk) {
    const list = byProject.get(l.projectId) ?? [];
    list.push(l.code);
    byProject.set(l.projectId, list);
  }

  let languageRows = 0;
  let translationRows = 0;
  for (const [projectId, codes] of byProject) {
    const tx = await prisma.translation.deleteMany({
      where: { key: { namespace: { projectId } }, languageCode: { in: codes } },
    });
    translationRows += tx.count;
    const px = await prisma.projectLanguage.deleteMany({
      where: { projectId, code: { in: codes } },
    });
    languageRows += px.count;
  }

  return NextResponse.json({
    removed: languageRows,
    translations: translationRows,
    languages: junk.map((l) => ({ projectId: l.projectId, code: l.code })),
  });
}
