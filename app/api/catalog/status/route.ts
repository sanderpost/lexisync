import { NextResponse } from 'next/server';
import { loadDuplicateGroups } from '@/lib/duplicates';
import { findPluralGroups, pluralUnits } from '@/lib/editor-v2/plurals';
import type { Prisma } from '@/generated/prisma/client';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { resolveCaller } from '@/lib/authz';
import {
  EDITOR_FLAGS,
  EDITOR_STATUSES,
  flagKeyWhere,
  isOverLength,
  statusKeyWhere,
  type EditorFlag,
  type EditorStatus,
} from '@/lib/editor-v2/status-filter';

/**
 * GET /api/catalog/status?projectId&language[&namespace] — Editor v2 (ED-6)
 * sidebar counts and progress chips. Counts use the same where builders as
 * the /api/catalog filters, so a count always equals the filtered total.
 *
 * Response: { totalKeys, units, language, statuses, flags,
 *   progress: { [lang]: { translated, reviewed, toReview } } (translated and reviewed
 *   are out of `units`: a plural group is one unit; toReview is the key count
 *   of the "needs review" filter),
 *   publish: { published, draft } }
 *
 * `publish` (ED-P1) is project-wide, all languages: values a publish writes to
 * the CDN vs draft values it leaves out.
 */
export async function GET(req: Request) {
  try {
    const caller = await resolveCaller(req, 'read');
    if ('error' in caller) return caller.error;
    const { organizationId } = caller;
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
    const progress: Record<string, { translated: number; reviewed: number; toReview: number }> = {};
    for (const code of codes) {
      const untranslated = await count(statusKeyWhere('untranslated', code, ref));
      const reviewed = await count(statusKeyWhere('reviewed', code, ref));
      // Same where-clause as the "Needs review" / "Te reviewen" filter.
      const toReview = await count(statusKeyWhere('needs_review', code, ref));
      progress[code] = { translated: totalKeys - untranslated, reviewed, toReview };
    }

    // ED-14: a plural group is one progress unit, translated (reviewed) only
    // when every category the language needs has a translated (reviewed) form.
    const idRows = await prisma.key.findMany({
      where: base,
      select: { id: true, identifier: true, namespace: { select: { name: true } } },
    });
    const groups = findPluralGroups(
      idRows.map((k) => ({
        id: k.id,
        identifier: k.identifier,
        namespace: k.namespace.name,
        translations: {},
        meta: {},
      })),
    );
    let units = totalKeys;
    if (groups.size) {
      const memberIds = [...groups.values()].flatMap((g) =>
        Object.values(g.forms).map((k) => k!.id),
      );
      const idsWhere = async (w: Prisma.KeyWhereInput) =>
        new Set(
          (
            await prisma.key.findMany({
              where: { AND: [base, w, { id: { in: memberIds } }] },
              select: { id: true },
            })
          ).map((k) => k.id),
        );
      for (const code of codes) {
        const untranslated = await idsWhere(statusKeyWhere('untranslated', code, ref));
        const translated = new Set(memberIds.filter((id) => !untranslated.has(id)));
        const reviewed = await idsWhere(statusKeyWhere('reviewed', code, ref));
        const t = pluralUnits(groups.values(), code, translated);
        const r = pluralUnits(groups.values(), code, reviewed);
        progress[code] = {
          translated: progress[code].translated - t.doneMembers + t.doneGroups,
          reviewed: progress[code].reviewed - r.doneMembers + r.doneGroups,
          toReview: progress[code].toReview,
        };
        units = totalKeys - t.members + t.groups;
      }
    }

    const inProject: Prisma.TranslationWhereInput = { key: { namespace: { projectId } } };
    const draft = await prisma.translation.count({
      where: { ...inProject, contentStatus: 'draft' },
    });
    const published = await prisma.translation.count({
      where: { ...inProject, NOT: { contentStatus: 'draft' } },
    });
    const approved = await prisma.translation.count({
      where: {
        ...inProject,
        NOT: { contentStatus: 'draft' },
        OR: [{ languageCode: ref }, { reviewStatus: 'approved' }, { origin: 'reference' }],
      },
    });

    return NextResponse.json({
      totalKeys,
      language,
      statuses,
      flags,
      progress,
      units,
      publish: { published, draft, approved },
    });
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
