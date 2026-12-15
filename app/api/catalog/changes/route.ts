export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { presence } from '@/lib/editor-v2/presence-store';
import {
  CHANGES_LIMIT,
  SETTLE_MS,
  decodeCursor,
  encodeCursor,
  parseEditing,
  type CellChange,
} from '@/lib/editor-v2/live';

/** Without a cursor the first poll looks back this far (covers the catalog load). */
const FIRST_LOOKBACK_MS = 60_000;

/**
 * Editor v2 (ED-19) live updates.
 * GET ?projectId&since=<cursor>&client=<tab id>&editing=<keyId:lang>
 * → { changes, cursor, more, presence }.
 * Changed translations of the project (value + row meta) after the cursor,
 * oldest first, at most 500 (`more` = poll again right away). Also records
 * this tab's presence (`editing`, or none) and returns who else edits where.
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const projectId = q.get('projectId') || '';
  if (!projectId) return NextResponse.json({ error: 'projectId required' }, { status: 400 });
  const auth = await requireSessionProject(projectId, 'read');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const now = Date.now();
  const userId = auth.actor.userId;

  const client = (q.get('client') || '').slice(0, 64);
  if (client && userId) {
    const editing = parseEditing(q.get('editing'));
    let name = auth.actor.email || '';
    if (editing) {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { name: true },
      });
      name = user?.name || name || '?';
    }
    await presence.set(projectId, client, editing ? { userId, name, ...editing } : null, now);
  }

  const cursor = decodeCursor(q.get('since')) ?? {
    at: new Date(now - FIRST_LOOKBACK_MS),
    id: '',
  };
  const until = new Date(now - SETTLE_MS);
  const rows = await prisma.translation.findMany({
    where: {
      key: { namespace: { projectId } },
      updatedAt: { lte: until },
      OR: [{ updatedAt: { gt: cursor.at } }, { updatedAt: cursor.at, id: { gt: cursor.id } }],
    },
    orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    take: CHANGES_LIMIT + 1,
    select: {
      id: true,
      keyId: true,
      languageCode: true,
      value: true,
      origin: true,
      stale: true,
      reviewStatus: true,
      contentStatus: true,
      currentRevisionId: true,
      basedOnSourceRevisionId: true,
      updatedAt: true,
    },
  });
  const more = rows.length > CHANGES_LIMIT;
  const page = more ? rows.slice(0, CHANGES_LIMIT) : rows;
  const last = page.at(-1);
  // Nothing (more) up to `until`: move the cursor there to keep the next query small.
  const next = last
    ? { at: last.updatedAt, id: last.id }
    : cursor.at < until
      ? { at: until, id: '' }
      : cursor;
  const changes: CellChange[] = page.map((t) => ({
    keyId: t.keyId,
    lang: t.languageCode,
    value: t.value,
    meta: {
      origin: t.origin,
      stale: t.stale,
      reviewStatus: t.reviewStatus,
      contentStatus: t.contentStatus,
      currentRevisionId: t.currentRevisionId,
      basedOnSourceRevisionId: t.basedOnSourceRevisionId,
    },
  }));
  return NextResponse.json({
    changes,
    cursor: encodeCursor(next),
    more,
    presence: await presence.list(projectId, now, userId),
  });
}
