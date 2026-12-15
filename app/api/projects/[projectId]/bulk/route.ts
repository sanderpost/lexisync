export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
import { randomBytes } from 'crypto';
import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { forbidden } from '@/lib/authz';
import type { Action } from '@/lib/permissions';
import { bulkReview } from '@/lib/review';
import { writeTranslationValue } from '@/lib/revisions';
import { createTranslateJob } from '@/lib/i18n-intelligence/jobs';
import { parseBulkRequest, planApprove, withTag, type Pair } from '@/lib/editor-v2/selection';
import { EDITOR_JOB_SEGMENT } from '@/lib/editor-v2/limits';

/**
 * POST /api/projects/:projectId/bulk — Editor v2 bulk bar (ED-11).
 * Body {action, pairs: [{keyId, lang}], tag?}. Acts only on the given
 * (key × language) pairs of this project; source-language pairs are ignored.
 */
export async function POST(req: Request, ctx: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'read');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const parsed = parseBulkRequest(await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { action, tag } = parsed.value;
  // approve/reopen are reviews, tag edits keys, everything else writes translations (P2-02).
  const need: Action =
    action === 'approve' || action === 'reopen'
      ? 'review'
      : action === 'tag'
        ? 'keys.write'
        : 'translate';
  if (!auth.access.can(need)) return forbidden();
  try {
    const project = await prisma.project.findUniqueOrThrow({
      where: { id: projectId },
      select: { referenceLng: true },
    });
    const ref = project.referenceLng || 'en';
    // Only keys of this project; never the source language.
    const keyRows = await prisma.key.findMany({
      where: {
        id: { in: [...new Set(parsed.value.pairs.map((p) => p.keyId))] },
        namespace: { projectId },
      },
      select: {
        id: true,
        tags: true,
        maxLength: true,
        translations: {
          where: {
            languageCode: { in: [...new Set([ref, ...parsed.value.pairs.map((p) => p.lang)])] },
          },
          select: { languageCode: true, value: true, contentStatus: true },
        },
      },
    });
    const keys = new Map(keyRows.map((k) => [k.id, k]));
    const pairs: Pair[] = parsed.value.pairs.filter(
      (p) => keys.has(p.keyId) && p.lang !== ref && auth.access.can(need, p.lang),
    );
    const ignored = parsed.value.pairs.length - pairs.length;
    const value = (keyId: string, lang: string) =>
      keys.get(keyId)!.translations.find((t) => t.languageCode === lang);
    const asFilter = (ps: Pair[]) => ps.map((p) => ({ keyId: p.keyId, languageCode: p.lang }));
    const actor = auth.actor;

    if (action === 'approve') {
      const plan = planApprove(
        pairs.map((p) => ({
          ...p,
          value: value(p.keyId, p.lang)?.value ?? null,
          contentStatus: value(p.keyId, p.lang)?.contentStatus ?? null,
          source: value(p.keyId, ref)?.value ?? '',
          maxLength: keys.get(p.keyId)!.maxLength,
        })),
      );
      const r = plan.approve.length
        ? await bulkReview({
            projectId,
            action: 'approve',
            filter: { pairs: asFilter(plan.approve) },
            actor,
            limit: plan.approve.length,
            clearStale: true,
          })
        : { ok: 0, failed: 0 };
      return NextResponse.json({
        done: r.ok,
        failed: r.failed,
        skippedErrors: plan.skippedErrors,
        skipped: plan.skippedOther + ignored,
        pairs: plan.approve.map(({ keyId, lang }) => ({ keyId, lang })),
      });
    }

    if (action === 'reopen') {
      const withRow = pairs.filter((p) => value(p.keyId, p.lang));
      const r = withRow.length
        ? await bulkReview({
            projectId,
            action: 'reopen',
            filter: { pairs: asFilter(withRow) },
            actor,
            limit: withRow.length,
          })
        : { ok: 0, failed: 0 };
      return NextResponse.json({
        done: r.ok,
        failed: r.failed,
        skipped: pairs.length - withRow.length + ignored,
        pairs: withRow,
      });
    }

    if (action === 'copySource' || action === 'clear') {
      let done = 0;
      let skipped = ignored;
      const written: (Pair & { value: string })[] = [];
      for (const p of pairs) {
        const text = action === 'clear' ? '' : (value(p.keyId, ref)?.value ?? '');
        const current = value(p.keyId, p.lang)?.value ?? '';
        if ((action === 'copySource' && !text) || current === text) {
          skipped += 1;
          continue;
        }
        await writeTranslationValue({
          projectId,
          keyId: p.keyId,
          languageCode: p.lang,
          value: text,
          origin: 'human',
          referenceLng: ref,
          actor,
          provenance: { bulk: action },
        });
        done += 1;
        written.push({ ...p, value: text });
      }
      return NextResponse.json({ done, skipped, pairs: written });
    }

    if (action === 'tag') {
      let done = 0;
      const tagged: string[] = [];
      for (const k of new Set(pairs.map((p) => p.keyId))) {
        const next = withTag(keys.get(k)!.tags, tag!);
        if (!next) continue;
        await prisma.key.update({ where: { id: k }, data: { tags: next } });
        done += 1;
        tagged.push(k);
      }
      return NextResponse.json({ done, keyIds: tagged });
    }

    // action === 'ai': one job with exactly these pairs, written as Drafts.
    try {
      const job = await createTranslateJob({
        organizationId: auth.organizationId,
        projectId,
        type: 'bulk',
        trigger: 'dashboard',
        idempotencyKey: `editor:${projectId}:${Date.now()}:${randomBytes(4).toString('hex')}`,
        pairs: asFilter(pairs),
        writeAsDraft: true,
        segmentLimit: EDITOR_JOB_SEGMENT,
        createdById: auth.actor.userId,
      });
      return NextResponse.json({
        jobId: job.jobId,
        status: job.status,
        itemCount: job.itemCount,
        skipped: pairs.length - job.itemCount + ignored,
      });
    } catch (e) {
      if (e instanceof Error && e.message === 'ai_disabled_by_platform_admin') {
        return NextResponse.json({ error: e.message }, { status: 403 });
      }
      throw e;
    }
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
