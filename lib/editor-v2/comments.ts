/**
 * Editor v2 comments per key (ED-17): request parsing, the open-comment
 * counts the grid shows per language row, and the webhook payload. Pure.
 * A comment with languageCode null is about the key as a whole.
 */
export const COMMENT_MAX = 5000;
/** The Comments tab polls so other users' comments appear without a reload. */
export const COMMENT_POLL_MS = 30_000;

export type CommentDto = {
  id: string;
  keyId: string;
  languageCode: string | null;
  body: string;
  author: { id: string; name: string | null; email: string } | null;
  mine: boolean;
  /** Author, or an org owner/admin (ED-26). */
  canDelete: boolean;
  resolvedAt: string | null;
  editedAt: string | null;
  createdAt: string;
};

type Parsed<T> = T | { error: string };

function parseBody(raw: unknown): Parsed<string> {
  const body = typeof raw === 'string' ? raw.trim() : '';
  if (!body) return { error: 'body required' };
  if (body.length > COMMENT_MAX) return { error: `body longer than ${COMMENT_MAX} characters` };
  return body;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

export function parseCommentCreate(
  raw: unknown,
): Parsed<{ keyId: string; languageCode: string | null; body: string }> {
  const o = (raw ?? {}) as Record<string, unknown>;
  const keyId = str(o.keyId);
  if (!keyId) return { error: 'keyId required' };
  const body = parseBody(o.body);
  if (typeof body !== 'string') return body;
  return { keyId, languageCode: str(o.languageCode) || null, body };
}

export function parseCommentPatch(
  raw: unknown,
): Parsed<{ commentId: string; body?: string; resolved?: boolean }> {
  const o = (raw ?? {}) as Record<string, unknown>;
  const commentId = str(o.commentId);
  if (!commentId) return { error: 'commentId required' };
  const out: { commentId: string; body?: string; resolved?: boolean } = { commentId };
  if (o.body !== undefined) {
    const body = parseBody(o.body);
    if (typeof body !== 'string') return body;
    out.body = body;
  }
  if (o.resolved !== undefined) {
    if (typeof o.resolved !== 'boolean') return { error: 'resolved must be a boolean' };
    out.resolved = o.resolved;
  }
  if (out.body === undefined && out.resolved === undefined) {
    return { error: 'body or resolved required' };
  }
  return out;
}

/** Open comments per language ('' = about the whole key). */
export function openCommentCounts(
  rows: { languageCode: string | null; resolvedAt?: Date | string | null }[],
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    if (r.resolvedAt) continue;
    const k = r.languageCode ?? '';
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

/** Open comments a language row shows: its own plus the key-level ones. */
export function rowOpenComments(counts: Record<string, number> | undefined, lang: string) {
  return (counts?.[lang] ?? 0) + (counts?.[''] ?? 0);
}

export type CommentAction = 'created' | 'edited' | 'resolved' | 'reopened' | 'deleted';

/** Data of the 'comment' webhook event. */
export function commentWebhookData(
  action: CommentAction,
  c: { id: string; keyId: string; languageCode: string | null; body: string },
  key: { identifier: string; namespace: string },
  actor: { userId: string | null; email: string | null },
) {
  return {
    action,
    commentId: c.id,
    keyId: c.keyId,
    key: key.identifier,
    namespace: key.namespace,
    languageCode: c.languageCode,
    body: c.body,
    actorEmail: actor.email,
  };
}

/** Patch → what changes, and the webhook action (resolve wins over edit). */
export function commentChange(
  patch: { body?: string; resolved?: boolean },
  now: Date,
): { data: { body?: string; editedAt?: Date; resolvedAt?: Date | null }; action: CommentAction } {
  const data: { body?: string; editedAt?: Date; resolvedAt?: Date | null } = {};
  if (patch.body !== undefined) {
    data.body = patch.body;
    data.editedAt = now;
  }
  if (patch.resolved !== undefined) data.resolvedAt = patch.resolved ? now : null;
  const action: CommentAction =
    patch.resolved === true ? 'resolved' : patch.resolved === false ? 'reopened' : 'edited';
  return { data, action };
}
