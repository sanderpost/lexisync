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
import { canDeleteComment } from '@/lib/editor-v2/roles';
import { notifyMentions } from '@/lib/notification-events';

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

type Auth = Exclude<Awaited<ReturnType<typeof requireSessionProject>>, { error: string }>;

function dto(r: Row, userId: string | null, role: string | null): CommentDto {
  return {
    id: r.id,
    keyId: r.keyId,
    languageCode: r.languageCode,
    body: r.body,
    author: r.author,
    mine: !!userId && r.authorUserId === userId,
    canDelete: canDeleteComment({
      actorUserId: userId,
      actorRole: role,
      authorUserId: r.authorUserId,
    }),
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

/** Membership role in the project's organisation (owner | admin | member). */
async function actorRole(auth: Auth): Promise<string | null> {
  if (!auth.actor.userId || !auth.organizationId) return null;
  const m = await prisma.membership.findUnique({
    where: {
      userId_organizationId: {
        userId: auth.actor.userId,
        organizationId: auth.organizationId,
      },
    },
    select: { role: true },
  });
  return m?.role ?? null;
}

/**
 * Editor v2 (ED-17) comments per key.
 * GET ?keyId= → the thread (all languages, oldest first).
 */
export async function GET(req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'read');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const keyId = new URL(req.url).searchParams.get('keyId') || '';
  if (!keyId) return bad('keyId required');
  if (!(await keyInProject(projectId, keyId))) return bad('Key not found', 404);
  const [rows, role] = await Promise.all([
    prisma.keyComment.findMany({
      where: { projectId, keyId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: SELECT,
    }),
    actorRole(auth),
  ]);
  return NextResponse.json({ comments: rows.map((r) => dto(r, auth.actor.userId, role)) });
}

/** POST { keyId, languageCode?, body } → the new comment; webhook 'comment' (created). */
export async function POST(req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'comment');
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
  void notifyMentions({
    projectId,
    organizationId: auth.organizationId,
    body: row.body,
    authorUserId: auth.actor.userId,
    authorLabel: row.author?.name || row.author?.email || auth.actor.email || '',
    keyIdentifier: key.identifier,
    commentId: row.id,
  });
  const role = await actorRole(auth);
  return NextResponse.json({ comment: dto(row, auth.actor.userId, role) }, { status: 201 });
}

/**
 * PATCH { commentId, body?, resolved? } → edit (own comments only),
 * resolve or reopen (anyone in the project); webhook 'comment'.
 */
export async function PATCH(req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'comment');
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
  const role = await actorRole(auth);
  return NextResponse.json({ comment: dto(row, auth.actor.userId, role) });
}

/**
 * DELETE ?commentId= — hard-delete the comment (ED-26). Authors may delete
 * their own; org owner/admin may delete any. Fires webhook action 'deleted'
 * (body + actorEmail included). Images/orphans are unrelated.
 */
export async function DELETE(req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'comment');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const commentId = new URL(req.url).searchParams.get('commentId') || '';
  if (!commentId) return bad('commentId required');
  const existing = await prisma.keyComment.findFirst({
    where: { id: commentId, projectId },
    select: {
      id: true,
      keyId: true,
      languageCode: true,
      body: true,
      authorUserId: true,
      key: { select: { identifier: true, namespace: { select: { name: true } } } },
    },
  });
  if (!existing) return bad('Comment not found', 404);
  const role = await actorRole(auth);
  if (
    !canDeleteComment({
      actorUserId: auth.actor.userId,
      actorRole: role,
      authorUserId: existing.authorUserId,
    })
  ) {
    return bad('Not allowed to delete this comment', 403);
  }
  await prisma.keyComment.delete({ where: { id: existing.id } });
  void dispatchWebhooks(
    projectId,
    'comment',
    commentWebhookData(
      'deleted',
      existing,
      { identifier: existing.key.identifier, namespace: existing.key.namespace.name },
      auth.actor,
    ),
  );
  return NextResponse.json({ ok: true });
}
