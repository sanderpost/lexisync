import { openCommentCounts } from '@/lib/editor-v2/comments';
import { NextResponse } from 'next/server';
import { loadDuplicateGroups } from '@/lib/duplicates';
import { SELECTION_MAX } from '@/lib/editor-v2/selection';
import type { Prisma } from '@/generated/prisma/client';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { credentialUserId, getTask } from '@/lib/task-store';
import { forbidden, keyMayDo, languageForbidden, resolveCaller } from '@/lib/authz';
import { keyMetadataOut, parseKeyMetadata } from '@/lib/key-metadata';
import { assistProvenance, parseAssistPick } from '@/lib/editor-v2/assist';
import {
  flagKeyWhere,
  isOverLength,
  parseEditorStatus,
  parseFlags,
  statusKeyWhere,
  type EditorFilterStatus,
} from '@/lib/editor-v2/status-filter';

/**
 * Catalog editor: list keys + translations for a project (working copy).
 *
 * Slice D — paginated. Slice A-before-D used to fetch every namespace+key+
 * translation on every load (catastrophic for >1k key projects). The page
 * contract is:
 *
 *   page: {
 *     limit, nextCursor, total,
 *     status: 'all' | 'empty' | 'stale' | 'unapproved',
 *     q, namespace, language,
 *   }
 *
 * Body still groups by namespace for the existing editor table — only the
 * **page** rows are included. Namespace list (with keyCount) and the language
 * list are cheap groupBy / findMany so the editor toolbar can keep its chips
 * and "showing X–Y of total" affordances.
 */

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const NS_SUMMARY_HARD_CAP = 200; // cheap; cheap groupBy would be ideal but list kept small.

type StatusFilter = 'all' | 'empty' | 'stale' | 'unapproved' | EditorFilterStatus;

/** ED-17: `openComments` only when the key has open comments ('' = key-level). */
function openCommentsOut(rows: { languageCode: string | null }[] | undefined) {
  const counts = openCommentCounts(rows ?? []);
  return Object.keys(counts).length ? { openComments: counts } : {};
}

function parseLimit(raw: string | null): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_LIMIT;
  return Math.min(MAX_LIMIT, Math.max(1, Math.floor(n)));
}

function parseStatus(raw: string | null): StatusFilter {
  if (raw === 'empty' || raw === 'stale' || raw === 'unapproved') return raw;
  // Editor v2 (ED-6) statuses.
  return parseEditorStatus(raw) ?? 'all';
}

/**
 * Match `qualityStatusSummaryFast`'s notion of "unapproved" so the editor's
 * filter agrees with the banner's count of unapproved rows. The fast
 * summary's condition is:
 *
 *   languageCode !== referenceLng
 *   && reviewStatus !== 'approved'
 *   && origin !== 'reference'
 *
 * We intentionally do NOT add `approvedRevisionId: null` or any other
 * structural proxy — the fast summary is the canonical "unapproved" the
 * product shows, and drifting this filter (e.g. OR-ing
 * `approvedRevisionId: null`) silently catches near-everything.
 *
 * `referenceLng` is supplied by the caller so we can encode the language
 * inequality directly in the where (the fast summary loops in JS).
 */
function unapprovedTranslationWhere(languageCode: string, referenceLng: string) {
  return {
    AND: [
      { languageCode },
      { languageCode: { not: referenceLng } },
      { reviewStatus: { not: 'approved' } },
      { origin: { not: 'reference' } },
    ],
  } satisfies Prisma.TranslationWhereInput;
}

/**
 * Empty means "no usable translation": either no row for that language, or
 * a row whose value is empty (Prisma can't trim in a where, so we accept
 * just `value: ''` — whitespace-only rows are vanishingly rare because
 * `writeTranslationValue` does not store them and the editor PATCH route
 * coerces `String(value)`). Keeps the match aligned with `quality.ts`'s
 * `!t.value || !t.value.trim()` bucket.
 *
 * Applied at the Key level: a key matches when it has no translation row
 * for the language, or it has one whose value is the empty string.
 */
function emptyKeyWhere(languageCode: string) {
  return {
    OR: [
      { translations: { none: { languageCode } } },
      { translations: { some: { languageCode, value: '' } } },
    ],
  } satisfies Prisma.KeyWhereInput;
}

function staleTranslationWhere(languageCode: string) {
  return {
    languageCode,
    stale: true,
  } satisfies Prisma.TranslationWhereInput;
}

/** Keys with a maxLength whose value for `lang` is longer (ED-6 over_length). */
async function overLengthKeyIds(projectId: string, lang: string): Promise<string[]> {
  const rows = await prisma.key.findMany({
    where: { namespace: { projectId }, maxLength: { not: null } },
    select: {
      id: true,
      maxLength: true,
      translations: { where: { languageCode: lang }, select: { value: true } },
    },
  });
  return rows.filter((k) => isOverLength(k.translations[0]?.value, k.maxLength)).map((k) => k.id);
}

export async function GET(req: Request) {
  try {
    const caller = await resolveCaller(req, 'read');
    if ('error' in caller) return caller.error;
    const { organizationId } = caller;

    const { searchParams } = new URL(req.url);
    const projectId = searchParams.get('projectId');
    if (!projectId) {
      return NextResponse.json({ error: 'projectId required' }, { status: 400 });
    }

    const q = searchParams.get('q')?.trim() || '';
    const namespace = searchParams.get('namespace')?.trim() || '';
    const status = parseStatus(searchParams.get('status'));
    const language = searchParams.get('language')?.trim() || '';
    const limit = parseLimit(searchParams.get('limit'));
    const cursor = searchParams.get('cursor')?.trim() || '';
    // Editor v2 (ED-6): flags (AND) and all languages' values on filtered pages.
    const flags = parseFlags(searchParams.get('flags'));
    const allLanguages = searchParams.get('include') === 'all';

    // Coarse-grained filters (empty / stale / unapproved) require a language
    // — the helper doesn't have a meaningful per-key answer without one.
    if ((status !== 'all' || flags.length > 0) && !language) {
      return NextResponse.json(
        { error: `status=${status} requires a language parameter` },
        { status: 400 },
      );
    }

    const project = await prisma.project.findFirst({
      where: { id: projectId, organizationId },
      include: {
        languages: {
          select: { code: true, name: true, isSource: true },
          orderBy: [{ isSource: 'desc' }, { code: 'asc' }],
        },
        namespaces: {
          select: { name: true, id: true },
          orderBy: { name: 'asc' },
        },
      },
    });
    if (!project) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    const referenceLng = project.referenceLng || 'en';

    // Sanitize language codes (BCP-47-ish) — same guard the pre-Slice-D code
    // applied when materialising ProjectLanguage rows below.
    const isRealCode = (code: unknown): code is string =>
      typeof code === 'string' && /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})?$/.test(code.trim());

    // Junk-lang upsert: previously this read every translation to discover
    // languages, which the new path does not do (page-limited). We now only
    // union in codes declared via ProjectLanguage rows + the reference +
    // codes referenced by the project's existing namespaces' keys (a cheap
    // per-key distinct). Cost is bounded by `take` so the first page stays
    // cheap; on subsequent pages we skip this entirely.
    const declaredCodes = new Set<string>([referenceLng].filter(isRealCode));
    for (const pl of project.languages) {
      if (isRealCode(pl.code)) declaredCodes.add(pl.code.trim());
    }
    if (!cursor) {
      // First page only — backfill inferred language rows.
      for (const code of declaredCodes) {
        if (!project.languages.some((l) => l.code === code)) {
          await prisma.projectLanguage.upsert({
            where: { projectId_code: { projectId, code } },
            create: {
              projectId,
              code,
              name: code,
              isSource: code === referenceLng,
            },
            update: {},
          });
        }
      }
    }

    const languages = await prisma.projectLanguage.findMany({
      where: { projectId },
      orderBy: [{ isSource: 'desc' }, { code: 'asc' }],
    });

    // P2-12: ?task= limits the page to that task's keys. A hidden task is not found.
    const taskParam = searchParams.get('task')?.trim() || '';
    let taskKeyIds: string[] | null = null;
    if (taskParam) {
      const session = caller.org ? null : await getSession();
      const viewerId = caller.org
        ? await credentialUserId(caller.org.credentialId)
        : session?.userId || null;
      const loaded = await getTask({
        organizationId,
        projectId,
        taskId: taskParam,
        manage: caller.access.can('tasks.manage'),
        viewerId,
      });
      if (!loaded.ok) {
        return NextResponse.json({ error: loaded.error }, { status: loaded.status });
      }
      taskKeyIds = loaded.body.task.keyIds ?? [];
    }

    // UX-04: ?release= filters to a source release's manifest (open) or pinned snapshot (frozen).
    const releaseParam = searchParams.get('release')?.trim() || '';
    let releaseMeta: { id: string; name: string; status: string } | null = null;
    let releaseKeyIds: string[] | null = null;
    let frozenPins: Map<
      string,
      Map<string, { value: string; translationRevisionId: string | null }>
    > | null = null;
    if (releaseParam) {
      const rel = await prisma.sourceRelease.findUnique({
        where: { projectId_name: { projectId, name: releaseParam } },
        select: { id: true, name: true, status: true },
      });
      if (!rel) {
        return NextResponse.json({ error: 'Release not found' }, { status: 404 });
      }
      releaseMeta = rel;
      const manifestKeys = await prisma.sourceReleaseKey.findMany({
        where: { releaseId: rel.id },
        select: { keyId: true },
      });
      const idSet = new Set(manifestKeys.map((r) => r.keyId));
      if (rel.status === 'frozen') {
        const pins = await prisma.sourceReleasePin.findMany({
          where: { releaseId: rel.id },
          select: { keyId: true, languageCode: true, value: true, translationRevisionId: true },
        });
        frozenPins = new Map();
        for (const p of pins) {
          idSet.add(p.keyId);
          let byLang = frozenPins.get(p.keyId);
          if (!byLang) {
            byLang = new Map();
            frozenPins.set(p.keyId, byLang);
          }
          byLang.set(p.languageCode, {
            value: p.value,
            translationRevisionId: p.translationRevisionId,
          });
        }
      }
      releaseKeyIds = [...idSet];
    }

    const restrictedKeyIds =
      taskKeyIds && releaseKeyIds
        ? taskKeyIds.filter((id) => releaseKeyIds!.includes(id))
        : (taskKeyIds ?? releaseKeyIds);

    // Namespace list (with keyCount) for the editor sidebar — cheap groupBy.
    const nsRows = await prisma.key.groupBy({
      by: ['namespaceId'],
      where: {
        namespace: { projectId },
        ...(restrictedKeyIds ? { id: { in: restrictedKeyIds } } : {}),
      },
      _count: { _all: true },
    });
    const nsById = new Map(project.namespaces.map((n) => [n.id, n.name]));
    const namespaces = nsRows
      .map((r) => ({
        name: nsById.get(r.namespaceId) ?? '?',
        keyCount: r._count._all,
      }))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, NS_SUMMARY_HARD_CAP);

    // ED-12: duplicate source groups, computed at most once per request.
    let groups: Map<string, string[]> | null = null;
    const dupGroups = async () => (groups ??= await loadDuplicateGroups(projectId, referenceLng));
    const withDups = searchParams.get('dups') === '1';

    // ─── Where clause for the page of keys ──────────────────────────────
    const keyWhere: Prisma.KeyWhereInput = {
      namespace: {
        projectId,
        ...(namespace ? { name: namespace } : {}),
      },
      ...(q ? { identifier: { contains: q } } : {}),
      ...(restrictedKeyIds ? { id: { in: restrictedKeyIds } } : {}),
    };

    // Coarse status filters attach via translations: { some: ... }.
    // 'empty' uses a Key-level OR so we also catch keys that have no
    // translation row for `language` at all (a dogfood common case).
    if (language) {
      if (status === 'empty') {
        keyWhere.OR = [...((keyWhere.OR ?? []) as Prisma.KeyWhereInput[]), emptyKeyWhere(language)];
      } else if (status === 'stale') {
        keyWhere.translations = { some: staleTranslationWhere(language) };
      } else if (status === 'unapproved') {
        keyWhere.translations = {
          some: unapprovedTranslationWhere(language, referenceLng),
        };
      }
      // 'all' leaves translations out — we still let the editor fetch the
      // translations it needs per page below.
      const and: Prisma.KeyWhereInput[] = [];
      const editorStatus = parseEditorStatus(status);
      if (editorStatus) and.push(statusKeyWhere(editorStatus, language, referenceLng));
      for (const flag of flags) {
        let ids: string[] = [];
        if (flag === 'over_length') ids = await overLengthKeyIds(projectId, language);
        const dupIds = flag === 'duplicate' ? [...(await dupGroups()).keys()] : [];
        and.push(flagKeyWhere(flag, language, ids, dupIds));
      }
      if (and.length) keyWhere.AND = and;
    }

    const total = await prisma.key.count({ where: keyWhere });

    // Editor v2 (ED-11): Cmd/Ctrl+A — every matching key with its filled
    // languages (no paging), so the client can select the visible pairs.
    if (searchParams.get('select') === 'pairs') {
      const rows = await prisma.key.findMany({
        where: keyWhere,
        orderBy: [{ identifier: 'asc' }, { id: 'asc' }],
        take: SELECTION_MAX + 1,
        select: {
          id: true,
          translations: { where: { value: { not: '' } }, select: { languageCode: true } },
        },
      });
      return NextResponse.json({
        total,
        truncated: rows.length > SELECTION_MAX,
        keys: rows.slice(0, SELECTION_MAX).map((k) => ({
          id: k.id,
          filled: k.translations.map((t) => t.languageCode),
        })),
      });
    }

    // Cursor pagination via key.id — stable, ordered by (identifier, id).
    const keyCursor = cursor ? { id: cursor } : undefined;
    const pageRows = await prisma.key.findMany({
      where: keyWhere,
      ...(keyCursor ? { cursor: keyCursor, skip: 1 } : {}),
      orderBy: [{ identifier: 'asc' }, { id: 'asc' }],
      take: limit + 1, // +1 sentinel to derive nextCursor
      select: {
        id: true,
        identifier: true,
        description: true,
        maxLength: true,
        tags: true,
        namespace: { select: { name: true } },
        // Editor v2 (ED-17): open comment counts per language row.
        comments: { where: { resolvedAt: null }, select: { languageCode: true } },
        // Only fetch translations if we have a language filter (status===all
        // falls through to an empty select so we don't repaint every cell
        // when the editor is just browsing the key list).
        ...(language && !allLanguages
          ? {
              translations: {
                where: { languageCode: language },
                select: {
                  languageCode: true,
                  value: true,
                  origin: true,
                  stale: true,
                  reviewStatus: true,
                  contentStatus: true,
                  currentRevisionId: true,
                  basedOnSourceRevisionId: true,
                },
              },
            }
          : {
              translations: {
                select: {
                  languageCode: true,
                  value: true,
                  origin: true,
                  stale: true,
                  reviewStatus: true,
                  contentStatus: true,
                  currentRevisionId: true,
                  basedOnSourceRevisionId: true,
                },
              },
            }),
      },
    });

    let nextCursor: string | null = null;
    let visible = pageRows;
    if (pageRows.length > limit) {
      const last = pageRows[limit - 1];
      visible = pageRows.slice(0, limit);
      nextCursor = last ? last.id : null;
    }

    // Group the page's keys by namespace so the editor table doesn't have to
    // re-shape on the client. We keep the existing `translations`/`meta` shape
    // the editor already understands.
    const grouped = new Map<string, typeof visible>();
    for (const k of visible) {
      const arr = grouped.get(k.namespace.name) ?? [];
      arr.push(k);
      grouped.set(k.namespace.name, arr);
    }
    const dupMap = withDups ? await dupGroups() : null;
    const groupedOut = [...grouped.entries()].map(([name, keys]) => ({
      name,
      keys: keys.map((k) => ({
        id: k.id,
        identifier: k.identifier,
        // Editor v2 key metadata (ED-7) — editor-only, never on the CDN.
        ...keyMetadataOut(k),
        ...(withDups ? { duplicates: dupMap!.get(k.id)?.length ?? 0 } : {}),
        ...openCommentsOut(k.comments),
        ...(frozenPins
          ? (() => {
              const pinsForKey = frozenPins!.get(k.id);
              const entries = pinsForKey ? [...pinsForKey.entries()] : [];
              return {
                translations: Object.fromEntries(entries.map(([lc, p]) => [lc, p.value])),
                meta: Object.fromEntries(
                  entries.map(([lc, p]) => [
                    lc,
                    {
                      origin: 'pin',
                      stale: false,
                      reviewStatus: 'approved',
                      contentStatus: 'active',
                      currentRevisionId: p.translationRevisionId,
                      basedOnSourceRevisionId: null,
                    },
                  ]),
                ),
              };
            })()
          : {
              translations: Object.fromEntries(
                k.translations.map((t) => [t.languageCode, t.value]),
              ),
              meta: Object.fromEntries(
                k.translations.map((t) => [
                  t.languageCode,
                  {
                    origin: t.origin,
                    stale: t.stale,
                    reviewStatus: t.reviewStatus,
                    contentStatus: t.contentStatus,
                    currentRevisionId: t.currentRevisionId,
                    basedOnSourceRevisionId: t.basedOnSourceRevisionId,
                  },
                ]),
              ),
            }),
      })),
    }));

    return NextResponse.json({
      project: {
        id: project.id,
        name: project.name,
        referenceLng,
      },
      ...(releaseMeta ? { release: releaseMeta } : {}),
      languages: languages.map((l) => ({
        code: l.code,
        name: l.name || l.code,
        isSource: l.isSource || l.code === referenceLng,
      })),
      // flat codes for older clients
      languageCodes: languages.map((l) => l.code),
      namespaces: groupedOut,
      namespaceSummary: namespaces,
      page: {
        limit,
        nextCursor,
        total,
        status,
        q: q || null,
        namespace: namespace || null,
        language: language || null,
      },
    });
  } catch (e) {
    console.error('[api/catalog GET]', e);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

/** Upsert one translation in the working copy (translate UI). */
export async function PATCH(req: Request) {
  try {
    const caller = await resolveCaller(req, 'translate');
    if ('error' in caller) return caller.error;
    const { organizationId, access } = caller;

    const body = await req.json();
    const { projectId, namespace, identifier, languageCode, value } = body;
    if (!projectId || !namespace || !identifier || !languageCode || value === undefined) {
      return NextResponse.json({ error: 'Missing fields' }, { status: 400 });
    }
    // Editor v2 (ED-3): optional draft status; absent keeps the old behaviour.
    const contentStatus = body.contentStatus as unknown;
    if (contentStatus !== undefined && contentStatus !== 'active' && contentStatus !== 'draft') {
      return NextResponse.json({ error: 'contentStatus must be active or draft' }, { status: 400 });
    }

    // P2-02: translators write in their languages only.
    if (!access.can('translate', String(languageCode)))
      return languageForbidden(String(languageCode));

    // Editor v2 (ED-8): optional optimistic-concurrency guard.
    const baseRevisionId = body.baseRevisionId as unknown;
    if (
      baseRevisionId !== undefined &&
      baseRevisionId !== null &&
      (typeof baseRevisionId !== 'string' || !baseRevisionId)
    ) {
      return NextResponse.json(
        { error: 'baseRevisionId must be a string or null' },
        { status: 400 },
      );
    }

    // Editor v2 (ED-9+): the save started from an Assist suggestion.
    let assist: ReturnType<typeof assistProvenance> | null = null;
    if (body.assist !== undefined && body.assist !== null) {
      const pick = parseAssistPick(body.assist);
      if (!pick) return NextResponse.json({ error: 'Invalid assist' }, { status: 400 });
      const suggested = (body.assist as { text?: unknown }).text;
      assist = assistProvenance(pick, typeof suggested !== 'string' || suggested !== String(value));
    }

    const project = await prisma.project.findFirst({
      where: { id: projectId, organizationId },
    });
    if (!project) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    // Ensure language is registered
    await prisma.projectLanguage.upsert({
      where: { projectId_code: { projectId, code: languageCode } },
      create: {
        projectId,
        code: languageCode,
        name: languageCode,
        isSource: languageCode === project.referenceLng,
      },
      update: {},
    });

    const session = await getSession();
    const { ensureKey, writeTranslationValue, RevisionConflictError, currentRevisionState } =
      await import('@/lib/revisions');
    // Only whoever may edit keys can make a new one by saving a translation.
    if (!access.can('keys.write')) {
      const known = await prisma.key.findFirst({
        where: { identifier, namespace: { projectId, name: namespace } },
        select: { id: true },
      });
      if (!known) return forbidden();
    }
    const { keyId } = await ensureKey(projectId, namespace, identifier);
    const conflict = (current: Awaited<ReturnType<typeof currentRevisionState>>) =>
      NextResponse.json({ error: 'conflict', current }, { status: 409 });
    let result: Awaited<ReturnType<typeof writeTranslationValue>>;
    try {
      result = await writeTranslationValue({
        projectId,
        keyId,
        languageCode,
        value: String(value),
        origin: assist?.origin ?? 'human',
        ...(assist ? { provenance: assist.provenance } : {}),
        referenceLng: project.referenceLng || 'en',
        actor: {
          userId: session.userId || null,
          email: session.email || null,
        },
        ...(contentStatus ? { contentStatus } : {}),
        ...(baseRevisionId !== undefined
          ? { baseRevisionId: baseRevisionId as string | null }
          : {}),
      });
    } catch (e) {
      if (e instanceof RevisionConflictError) return conflict(e.current);
      // A guarded first write that lost the race on the unique (key, language).
      if (baseRevisionId !== undefined && (e as { code?: string } | null)?.code === 'P2002') {
        return conflict(await currentRevisionState(prisma, keyId, languageCode));
      }
      throw e;
    }

    const translation = await prisma.translation.findUniqueOrThrow({
      where: { id: result.translationId },
    });

    return NextResponse.json({
      ...translation,
      revisionId: result.revisionId,
      changed: result.changed,
      staleMarked: result.staleMarked,
    });
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

/** Add a language to the project catalog. */
export async function POST(req: Request) {
  try {
    const caller = await resolveCaller(req, 'read');
    if ('error' in caller) return caller.error;
    const { organizationId, access, org: keyOrg } = caller;

    const body = await req.json();
    const projectId = body.projectId as string | undefined;
    const identifier = (body.identifier as string | undefined)?.trim();
    if (projectId && identifier) {
      const caller = await resolveCaller(req, 'keys.write');
      if ('error' in caller) return caller.error;
      const { organizationId } = caller;
      const project = await prisma.project.findFirst({ where: { id: projectId, organizationId } });
      if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 });
      const meta = parseKeyMetadata({
        description: body.description,
        maxLength: body.maxLength,
        tags: body.tags,
      });
      if (!meta.ok) return NextResponse.json({ error: meta.error }, { status: 400 });
      const namespaceName = (body.namespace as string | undefined)?.trim() || 'common';
      let ns = await prisma.namespace.findUnique({
        where: { projectId_name: { projectId, name: namespaceName } },
      });
      if (!ns) ns = await prisma.namespace.create({ data: { projectId, name: namespaceName } });
      const existingKey = await prisma.key.findUnique({
        where: { namespaceId_identifier: { namespaceId: ns.id, identifier } },
      });
      if (existingKey) return NextResponse.json({ error: 'Duplicate key' }, { status: 409 });
      const key = await prisma.key.create({
        data: {
          identifier,
          namespaceId: ns.id,
          ...(meta.value.description !== undefined ? { description: meta.value.description } : {}),
          ...(meta.value.maxLength !== undefined ? { maxLength: meta.value.maxLength } : {}),
          ...(meta.value.tags !== undefined ? { tags: meta.value.tags } : {}),
        },
      });
      const translations = body.translations as Record<string, string> | undefined;
      if (translations) {
        for (const [code, value] of Object.entries(translations)) {
          if (!value) continue;
          await prisma.translation.upsert({
            where: { keyId_languageCode: { keyId: key.id, languageCode: code } },
            create: { keyId: key.id, languageCode: code, value },
            update: { value },
          });
        }
      }
      return NextResponse.json(
        {
          id: key.id,
          identifier: key.identifier,
          namespace: namespaceName,
          ...keyMetadataOut(key),
        },
        { status: 201 },
      );
    }

    const codeRaw = (body.code as string | undefined)?.trim().toLowerCase();
    const name = (body.name as string | undefined)?.trim();

    if (!projectId || !codeRaw) {
      return NextResponse.json({ error: 'projectId and code required' }, { status: 400 });
    }
    // Adding a language: project managers (a key needs the source:write scope).
    if (!(keyOrg ? keyMayDo(keyOrg, 'keys.write') : access.can('project.manage'))) {
      return forbidden();
    }
    if (!/^[a-z]{2,3}(-[a-z0-9]+)?$/i.test(codeRaw)) {
      return NextResponse.json({ error: 'code must look like en, nl, en-US' }, { status: 400 });
    }

    const project = await prisma.project.findFirst({
      where: { id: projectId, organizationId },
    });
    if (!project) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    const existing = await prisma.projectLanguage.findUnique({
      where: { projectId_code: { projectId, code: codeRaw } },
    });
    if (!existing) {
      const { checkLanguageBudget } = await import('@/lib/write-limits');
      const budget = await checkLanguageBudget(projectId);
      if (budget) {
        return NextResponse.json(
          { error: budget.message, code: budget.code },
          { status: budget.status },
        );
      }
    }

    const lang = await prisma.projectLanguage.upsert({
      where: { projectId_code: { projectId, code: codeRaw } },
      create: {
        projectId,
        code: codeRaw,
        name: name || codeRaw,
        isSource: codeRaw === project.referenceLng,
      },
      update: { name: name || undefined },
    });

    return NextResponse.json(
      { code: lang.code, name: lang.name, isSource: lang.isSource },
      { status: 201 },
    );
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
