import { NextResponse } from 'next/server';
import { loadDuplicateGroups } from '@/lib/duplicates';
import type { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { requireOrgFromApiKey } from '@/lib/auth';
import {
  EDITOR_FLAGS,
  EDITOR_STATUSES,
  flagKeyWhere,
  isOverLength,
  statusKeyWhere,
  type EditorFlag,
  type EditorStatus,
} from '@/lib/editor-v2/status-filter';

async function resolveOrgId(req: Request) {
  const org = await requireOrgFromApiKey(req);
  if (org) return org.id;
  const session = await getSession();
  return session.organizationId || null;
}

/**
 * GET /api/catalog/status?projectId&language[&namespace] — Editor v2 (ED-6)
 * sidebar counts and progress chips. Counts use the same where builders as
 * the /api/catalog filters, so a count always equals the filtered total.
 *
 * Response: { totalKeys, language, statuses, flags, progress: { [lang]: { translated, reviewed } },
 *   publish: { published, draft } }
 *
 * `publish` (ED-P1) is project-wide, all languages: values a publish writes to
 * the CDN vs draft values it leaves out.
 */
export async function GET(req: Request) {
  try {
    const organizationId = await resolveOrgId(req);
    if (!organizationId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const params = new URL(req.url).searchParams;
    const projectId = params.get('projectId') || '';
    const language = params.get('language')?.trim() || '';
    const namespace = params.get('namespace')?.trim() || '';
    if (!projectId || !language) {
      return NextResponse.json({ error: 'projectId and language required' }, { status: 400 });
    }
    const project = await prisma.project.findFirst({
      where: { id: projectId, organizationId },
      select: { id: true, referenceLng: true, languages: { select: { code: true } } },
    });
    if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const ref = project.referenceLng || 'en';

    const base: Prisma.KeyWhereInput = {
      namespace: { projectId, ...(namespace ? { name: namespace } : {}) },
    };
    const count = (w: Prisma.KeyWhereInput) => prisma.key.count({ where: { AND: [base, w] } });

    const maxRows = await prisma.key.findMany({
      where: { ...base, maxLength: { not: null } },
      select: {
        id: true,
        maxLength: true,
        translations: { where: { languageCode: language }, select: { value: true } },
      },
    });
    const overIds = maxRows
      .filter((k) => isOverLength(k.translations[0]?.value, k.maxLength))
      .map((k) => k.id);

    const totalKeys = await prisma.key.count({ where: base });
    const statuses = {} as Record<EditorStatus, number>;
    for (const s of EDITOR_STATUSES) statuses[s] = await count(statusKeyWhere(s, language, ref));
    const flags = {} as Record<EditorFlag, number>;
    const dupIds = [...(await loadDuplicateGroups(projectId, ref)).keys()];
    for (const f of EDITOR_FLAGS) {
      flags[f] = await count(flagKeyWhere(f, language, overIds, dupIds));
    }

    const codes = [...new Set([ref, ...project.languages.map((l) => l.code)])];
    const progress: Record<string, { translated: number; reviewed: number }> = {};
    for (const code of codes) {
      const untranslated = await count(statusKeyWhere('untranslated', code, ref));
      const reviewed = await count(statusKeyWhere('reviewed', code, ref));
      progress[code] = { translated: totalKeys - untranslated, reviewed };
    }

    const inProject: Prisma.TranslationWhereInput = { key: { namespace: { projectId } } };
    const draft = await prisma.translation.count({
      where: { ...inProject, contentStatus: 'draft' },
    });
    const published = await prisma.translation.count({
      where: { ...inProject, NOT: { contentStatus: 'draft' } },
    });

    return NextResponse.json({
      totalKeys,
      language,
      statuses,
      flags,
      progress,
      publish: { published, draft },
    });
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
