export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { languageForbidden } from '@/lib/authz';
import { loadDuplicateGroups } from '@/lib/duplicates';
import { writeTranslationValue } from '@/lib/revisions';
import { planPropagation } from '@/lib/editor-v2/duplicates';

type Ctx = { params: Promise<{ projectId: string }> };

async function groupFor(projectId: string, keyId: string) {
  const project = await prisma.project.findUniqueOrThrow({
    where: { id: projectId },
    select: { referenceLng: true },
  });
  const ref = project.referenceLng || 'en';
  const group = (await loadDuplicateGroups(projectId, ref)).get(keyId) ?? [];
  return { ref, others: group.filter((id) => id !== keyId) };
}

async function othersWithValues(ids: string[], lng: string) {
  return prisma.key.findMany({
    where: { id: { in: ids } },
    orderBy: [{ identifier: 'asc' }],
    select: {
      id: true,
      identifier: true,
      namespace: { select: { name: true } },
      translations: { where: { languageCode: lng }, select: { value: true } },
    },
  });
}

/**
 * GET /api/projects/:projectId/propagate?keyId&lng — ED-12: the other keys
 * with the same normalized source and their current value in lng.
 */
export async function GET(req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'read');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const sp = new URL(req.url).searchParams;
  const keyId = sp.get('keyId') || '';
  const lng = sp.get('lng')?.trim() || '';
  if (!keyId || !lng)
    return NextResponse.json({ error: 'keyId and lng required' }, { status: 400 });
  try {
    const { others } = await groupFor(projectId, keyId);
    const rows = others.length ? await othersWithValues(others, lng) : [];
    return NextResponse.json({
      keyId,
      lng,
      others: rows.map((k) => ({
        keyId: k.id,
        identifier: k.identifier,
        namespace: k.namespace.name,
        value: k.translations[0]?.value ?? '',
      })),
    });
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

/**
 * POST {fromKeyId, lng, keyIds, overwriteKeyIds?} — copy the current value
 * of fromKeyId in lng to keys of the same duplicate group (decision 4: a
 * copy, no link). One revision per key with provenance { propagatedFrom }.
 * Keys with an existing different translation are left untouched unless
 * listed in overwriteKeyIds.
 */
export async function POST(req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'translate');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = (await req.json().catch(() => null)) as {
    fromKeyId?: unknown;
    lng?: unknown;
    keyIds?: unknown;
    overwriteKeyIds?: unknown;
  } | null;
  const strings = (v: unknown) =>
    Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as string[]) : null;
  const fromKeyId = typeof body?.fromKeyId === 'string' ? body.fromKeyId : '';
  const lng = typeof body?.lng === 'string' ? body.lng.trim() : '';
  const keyIds = strings(body?.keyIds);
  const overwrite = body?.overwriteKeyIds === undefined ? [] : strings(body.overwriteKeyIds);
  if (!fromKeyId || !lng || !keyIds?.length || !overwrite) {
    return NextResponse.json({ error: 'fromKeyId, lng and keyIds required' }, { status: 400 });
  }
  if (!auth.access.can('translate', lng)) return languageForbidden(lng);
  try {
    const { ref, others } = await groupFor(projectId, fromKeyId);
    if (lng === ref) {
      return NextResponse.json({ error: 'lng is the source language' }, { status: 400 });
    }
    const from = await prisma.translation.findUnique({
      where: { keyId_languageCode: { keyId: fromKeyId, languageCode: lng } },
      select: { value: true },
    });
    const value = from?.value ?? '';
    if (!value.trim()) return NextResponse.json({ error: 'nothing_to_propagate' }, { status: 400 });
    // Only keys that really are in the same group (and so in this project).
    const inGroup = new Set(others);
    const rows = await othersWithValues(
      keyIds.filter((id) => inGroup.has(id)),
      lng,
    );
    const plan = planPropagation(
      value,
      rows.map((k) => ({ keyId: k.id, current: k.translations[0]?.value ?? null })),
      new Set(overwrite),
    );
    for (const keyId of plan.write) {
      await writeTranslationValue({
        projectId,
        keyId,
        languageCode: lng,
        value,
        origin: 'human',
        referenceLng: ref,
        actor: auth.actor,
        provenance: { propagatedFrom: fromKeyId },
      });
    }
    return NextResponse.json({
      value,
      written: plan.write,
      skippedDifferent: plan.skippedDifferent,
      unchanged: plan.unchanged,
      notInGroup: keyIds.filter((id) => !inGroup.has(id)),
    });
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
