export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { dispatchWebhooks } from '@/lib/webhooks';
import {
  commentChange,
  commentWebhookData,
  parseCommentCreate,
  parseCommentPatch,
  type CommentDto,
} from '@/lib/editor-v2/comments';

type Ctx = { params: Promise<{ projectId: string }> };

const SELECT = {
  id: true,
  keyId: true,
  languageCode: true,
  body: true,
  authorUserId: true,
  resolvedAt: true,
  editedAt: true,
  createdAt: true,
  author: { select: { id: true, name: true, email: true } },
} as const;

type Row = {
  id: string;
  keyId: string;
  languageCode: string | null;
  body: string;
  authorUserId: string | null;
  resolvedAt: Date | null;
  editedAt: Date | null;
  createdAt: Date;
  author: { id: string; name: string | null; email: string } | null;
};

function dto(r: Row, userId: string | null): CommentDto {
  return {
    id: r.id,
    keyId: r.keyId,
    languageCode: r.languageCode,
    body: r.body,
    author: r.author,
    mine: !!userId && r.authorUserId === userId,
    resolvedAt: r.resolvedAt?.toISOString() ?? null,
    editedAt: r.editedAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
  };
}

function bad(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

async function keyInProject(projectId: string, keyId: string) {
  return prisma.key.findFirst({
    where: { id: keyId, namespace: { projectId } },
    select: { id: true, identifier: true, namespace: { select: { name: true } } },
  });
}

/**
 * Editor v2 (ED-17) comments per key.
 * GET ?keyId= → the thread (all languages, oldest first).
 */
export async function GET(req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId);
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const keyId = new URL(req.url).searchParams.get('keyId') || '';
  if (!keyId) return bad('keyId required');
  if (!(await keyInProject(projectId, keyId))) return bad('Key not found', 404);
  const rows = await prisma.keyComment.findMany({
    where: { projectId, keyId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: SELECT,
  });
  return NextResponse.json({ comments: rows.map((r) => dto(r, auth.actor.userId)) });
}

/** POST { keyId, languageCode?, body } → the new comment; webhook 'comment' (created). */
export async function POST(req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId);
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const input = parseCommentCreate(await req.json().catch(() => null));
  if ('error' in input) return bad(input.error);
  const key = await keyInProject(projectId, input.keyId);
  if (!key) return bad('Key not found', 404);
  const row = await prisma.keyComment.create({
    data: {
      projectId,
      keyId: key.id,
      languageCode: input.languageCode,
      body: input.body,
      authorUserId: auth.actor.userId,
    },
    select: SELECT,
  });
  void dispatchWebhooks(
    projectId,
    'comment',
    commentWebhookData(
      'created',
      row,
      { identifier: key.identifier, namespace: key.namespace.name },
      auth.actor,
    ),
  );
  return NextResponse.json({ comment: dto(row, auth.actor.userId) }, { status: 201 });
}

/**
 * PATCH { commentId, body?, resolved? } → edit (own comments only),
 * resolve or reopen (anyone in the project); webhook 'comment'.
 */
export async function PATCH(req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId);
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const input = parseCommentPatch(await req.json().catch(() => null));
  if ('error' in input) return bad(input.error);
  const existing = await prisma.keyComment.findFirst({
    where: { id: input.commentId, projectId },
    select: {
      authorUserId: true,
      key: { select: { identifier: true, namespace: { select: { name: true } } } },
    },
  });
  if (!existing) return bad('Comment not found', 404);
  if (
    input.body !== undefined &&
    (!auth.actor.userId || existing.authorUserId !== auth.actor.userId)
  ) {
    return bad('Only the author can edit a comment', 403);
  }
  const { data, action } = commentChange(input, new Date());
  const row = await prisma.keyComment.update({
    where: { id: input.commentId },
    data,
    select: SELECT,
  });
  void dispatchWebhooks(
    projectId,
    'comment',
    commentWebhookData(
      action,
      row,
      { identifier: existing.key.identifier, namespace: existing.key.namespace.name },
      auth.actor,
    ),
  );
  return NextResponse.json({ comment: dto(row, auth.actor.userId) });
}
