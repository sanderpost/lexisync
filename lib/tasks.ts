/**
 * P2-12: a task is a set of keys in one language, to translate or to review,
 * assigned to one member, with a deadline.
 *
 * These are the rules (what a request may contain, who may be the assignee,
 * when a key counts as done, who may see or close a task). Creating rows and
 * the routes come next.
 */
import { percent } from '@/lib/editor-v2/filter-url';
import { classifyRow, type StatusRow } from '@/lib/editor-v2/status-filter';
import { can, principalFrom } from '@/lib/permissions';

export const TASK_TYPES = ['translate', 'review'] as const;
export type TaskType = (typeof TASK_TYPES)[number];

export const TASK_STATUSES = ['open', 'closed'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** One request may name at most this many keys. */
export const TASK_KEY_LIMIT = 5000;

const LANGUAGE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

export type TaskDraft = {
  type: TaskType;
  languageCode: string;
  assigneeId: string;
  deadline: Date;
  keyIds: string[];
};

export function isTaskType(v: unknown): v is TaskType {
  return v === 'translate' || v === 'review';
}

export function isTaskStatus(v: unknown): v is TaskStatus {
  return v === 'open' || v === 'closed';
}

/** Reads a create-task body. Duplicate key ids are kept once, in order. */
export function parseTaskBody(
  body: unknown,
): { ok: true; draft: TaskDraft } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Body must be a JSON object.' };
  const b = body as Record<string, unknown>;
  if (!isTaskType(b.type)) return { ok: false, error: 'type must be translate or review.' };
  if (typeof b.languageCode !== 'string' || !LANGUAGE.test(b.languageCode.trim())) {
    return { ok: false, error: 'languageCode must be a language code.' };
  }
  if (typeof b.assigneeId !== 'string' || !b.assigneeId.trim() || b.assigneeId.length > 128) {
    return { ok: false, error: 'assigneeId is required.' };
  }
  if (typeof b.deadline !== 'string' || !b.deadline.trim()) {
    return { ok: false, error: 'deadline is required.' };
  }
  const deadline = new Date(b.deadline);
  if (Number.isNaN(deadline.getTime())) return { ok: false, error: 'deadline must be a date.' };
  if (!Array.isArray(b.keyIds) || b.keyIds.length === 0) {
    return { ok: false, error: 'keyIds must list at least one key.' };
  }
  if (b.keyIds.length > TASK_KEY_LIMIT) {
    return { ok: false, error: `keyIds may list at most ${TASK_KEY_LIMIT} keys.` };
  }
  const keyIds: string[] = [];
  for (const id of b.keyIds) {
    if (typeof id !== 'string' || !id.trim() || id.length > 128) {
      return { ok: false, error: 'keyIds must be key ids.' };
    }
    if (!keyIds.includes(id)) keyIds.push(id);
  }
  return {
    ok: true,
    draft: {
      type: b.type,
      languageCode: b.languageCode.trim(),
      assigneeId: b.assigneeId.trim(),
      deadline,
      keyIds,
    },
  };
}

/**
 * The project's stored code for this language. When the project has no language
 * list, only the reference language is accepted.
 */
export function resolveTaskLanguage(
  code: string,
  configured: readonly string[],
  referenceLng: string,
): string | null {
  const list = configured.length > 0 ? configured : [referenceLng];
  return list.find((c) => c.toLowerCase() === code.toLowerCase()) ?? null;
}

/** May this member do the work (translate or review) in this language? */
export function assigneeMayTake(
  role: string | null | undefined,
  languages: readonly string[] | null | undefined,
  type: TaskType,
  language: string,
): boolean {
  return can(
    principalFrom(role, languages),
    type === 'translate' ? 'translate' : 'review',
    language,
  );
}

/**
 * A translate key is done when it has a non-empty value (a draft counts).
 * A review key is done when the editor would call that row reviewed.
 */
export function isTaskKeyDone(
  type: TaskType,
  row: StatusRow | undefined,
  isSource: boolean,
): boolean {
  const status = classifyRow(row, isSource);
  return type === 'translate' ? status !== 'untranslated' : status === 'reviewed';
}

export function taskProgress(
  done: number,
  total: number,
): { done: number; total: number; percent: number } {
  const safeTotal = Math.max(0, total);
  const safeDone = Math.min(Math.max(0, done), safeTotal);
  return { done: safeDone, total: safeTotal, percent: percent(safeDone, safeTotal) };
}

/**
 * Someone who may manage tasks sees every task. Anyone else sees a task only
 * when it is assigned to them. A caller with no user id sees none, unless they
 * may manage tasks (the organization legacy key).
 */
export function taskVisible(manage: boolean, assigneeId: string, viewerId: string | null): boolean {
  if (manage) return true;
  return viewerId !== null && assigneeId === viewerId;
}

/** The assignee may close their own task. Someone who may manage tasks may close any task. */
export function mayCloseTask(
  manage: boolean,
  assigneeId: string,
  viewerId: string | null,
): boolean {
  return taskVisible(manage, assigneeId, viewerId);
}
