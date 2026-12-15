/**
 * P2-12: create, list, read and close tasks. Callers have already decided whether
 * the actor may manage tasks (`manage`) and which user the actor is (`viewerId`).
 * A caller with no user id sees and closes tasks only when `manage` is set.
 */
import prisma from '@/lib/prisma';
import { writeAuditLog } from '@/lib/audit-log';
import { notifyTaskAssigned } from '@/lib/notification-events';
import {
  assigneeMayTake,
  isTaskKeyDone,
  isTaskStatus,
  isTaskType,
  mayCloseTask,
  parseTaskBody,
  resolveTaskLanguage,
  taskProgress,
  taskVisible,
  type TaskStatus,
  type TaskType,
} from '@/lib/tasks';

export type TaskProgress = { done: number; total: number; percent: number };

export type TaskJson = {
  id: string;
  projectId: string;
  projectName: string;
  type: TaskType;
  languageCode: string;
  assigneeId: string;
  assigneeEmail: string;
  status: TaskStatus;
  deadline: string;
  createdById: string | null;
  closedAt: string | null;
  closedById: string | null;
  createdAt: string;
  progress: TaskProgress;
  /** Present on a single task, so the editor can filter to these keys. */
  keyIds?: string[];
};

export type TaskFailure = { ok: false; status: number; code: string; error: string };
export type TaskOk<T> = { ok: true; status: number; body: T };

const fail = (status: number, code: string, error: string): TaskFailure => ({
  ok: false,
  status,
  code,
  error,
});

type TaskRow = {
  id: string;
  projectId: string;
  type: string;
  languageCode: string;
  assigneeId: string;
  status: string;
  deadline: Date;
  createdById: string | null;
  closedAt: Date | null;
  closedById: string | null;
  createdAt: Date;
  project: { name: string; referenceLng: string };
  assignee: { email: string };
};

const include = {
  project: { select: { name: true, referenceLng: true } },
  assignee: { select: { email: true } },
} as const;

function toJson(task: TaskRow, progress: TaskProgress, keyIds?: string[]): TaskJson | null {
  if (!isTaskType(task.type) || !isTaskStatus(task.status)) return null;
  return {
    id: task.id,
    projectId: task.projectId,
    projectName: task.project.name,
    type: task.type,
    languageCode: task.languageCode,
    assigneeId: task.assigneeId,
    assigneeEmail: task.assignee.email,
    status: task.status,
    deadline: task.deadline.toISOString(),
    createdById: task.createdById,
    closedAt: task.closedAt ? task.closedAt.toISOString() : null,
    closedById: task.closedById,
    createdAt: task.createdAt.toISOString(),
    progress,
    ...(keyIds ? { keyIds } : {}),
  };
}

/** Done / total for each task, using the same row status as the editor. */
export async function progressFor(tasks: TaskRow[]): Promise<Map<string, TaskProgress>> {
  const map = new Map<string, TaskProgress>();
  const totals = new Map<string, { done: number; total: number }>();
  for (const task of tasks) {
    totals.set(task.id, { done: 0, total: 0 });
    map.set(task.id, taskProgress(0, 0));
  }
  if (tasks.length === 0) return map;
  const links = await prisma.taskKey.findMany({
    where: { taskId: { in: tasks.map((t) => t.id) } },
    select: {
      taskId: true,
      key: {
        select: {
          translations: {
            select: {
              languageCode: true,
              value: true,
              contentStatus: true,
              reviewStatus: true,
              origin: true,
              stale: true,
            },
          },
        },
      },
    },
  });
  if (!Array.isArray(links)) return map;
  const byId = new Map(tasks.map((t) => [t.id, t]));
  for (const link of links) {
    const task = byId.get(link.taskId);
    const slot = task ? totals.get(task.id) : undefined;
    if (!task || !slot || !isTaskType(task.type)) continue;
    slot.total += 1;
    const row = link.key?.translations?.find((tr) => tr.languageCode === task.languageCode);
    if (isTaskKeyDone(task.type, row, task.languageCode === task.project.referenceLng)) {
      slot.done += 1;
    }
  }
  for (const [id, slot] of totals) map.set(id, taskProgress(slot.done, slot.total));
  return map;
}

export async function createTask(input: {
  organizationId: string;
  projectId: string;
  actorUserId: string | null;
  body: unknown;
}): Promise<TaskOk<{ task: TaskJson }> | TaskFailure> {
  const parsed = parseTaskBody(input.body);
  if (!parsed.ok) return fail(400, 'validation_error', parsed.error);
  const project = await prisma.project.findFirst({
    where: { id: input.projectId, organizationId: input.organizationId },
    select: { id: true, name: true, referenceLng: true },
  });
  if (!project) return fail(404, 'not_found', 'Project not found.');
  const languages = await prisma.projectLanguage.findMany({
    where: { projectId: project.id },
    select: { code: true },
  });
  const languageCode = resolveTaskLanguage(
    parsed.draft.languageCode,
    Array.isArray(languages) ? languages.map((l) => l.code) : [],
    project.referenceLng,
  );
  if (!languageCode) {
    return fail(400, 'validation_error', 'This project does not have that language.');
  }
  const member = await prisma.membership.findUnique({
    where: {
      userId_organizationId: {
        userId: parsed.draft.assigneeId,
        organizationId: input.organizationId,
      },
    },
    select: { role: true, languages: true, user: { select: { email: true } } },
  });
  if (!member) {
    return fail(400, 'validation_error', 'Assignee is not a member of this organization.');
  }
  if (!assigneeMayTake(member.role, member.languages, parsed.draft.type, languageCode)) {
    return fail(400, 'validation_error', 'This member cannot do this work in that language.');
  }
  const keys = await prisma.key.findMany({
    where: { id: { in: parsed.draft.keyIds }, namespace: { projectId: project.id } },
    select: { id: true },
  });
  const found = new Set(Array.isArray(keys) ? keys.map((k) => k.id) : []);
  if (parsed.draft.keyIds.some((id) => !found.has(id))) {
    return fail(400, 'validation_error', 'Some keys are not in this project.');
  }
  const created = await prisma.task.create({
    data: {
      projectId: project.id,
      type: parsed.draft.type,
      languageCode,
      assigneeId: parsed.draft.assigneeId,
      deadline: parsed.draft.deadline,
      createdById: input.actorUserId,
      keys: { create: parsed.draft.keyIds.map((keyId) => ({ keyId })) },
    },
    include,
  });
  if (!created?.id) return fail(500, 'error', 'Could not create the task.');
  await writeAuditLog({
    action: 'task.create',
    actorUserId: input.actorUserId,
    targetUserId: parsed.draft.assigneeId,
    targetEmail: member.user?.email,
    meta: {
      taskId: created.id,
      projectId: project.id,
      type: parsed.draft.type,
      languageCode,
      keys: parsed.draft.keyIds.length,
    },
  });
  await notifyTaskAssigned({
    organizationId: input.organizationId,
    projectId: project.id,
    projectName: project.name,
    taskId: created.id,
    assigneeId: parsed.draft.assigneeId,
    actorUserId: input.actorUserId,
    type: parsed.draft.type,
    languageCode,
    deadline: parsed.draft.deadline,
  });
  const progress = await progressFor([created]);
  const task = toJson(created, progress.get(created.id) ?? taskProgress(0, 0), parsed.draft.keyIds);
  if (!task) return fail(500, 'error', 'Could not create the task.');
  return { ok: true, status: 201, body: { task } };
}

export async function listTasks(input: {
  organizationId: string;
  projectId?: string;
  manage: boolean;
  viewerId: string | null;
  status?: TaskStatus;
}): Promise<TaskJson[]> {
  if (!input.manage && !input.viewerId) return [];
  const tasks = await prisma.task.findMany({
    where: {
      project: { organizationId: input.organizationId },
      ...(input.projectId ? { projectId: input.projectId } : {}),
      ...(input.status ? { status: input.status } : {}),
      ...(!input.manage ? { assigneeId: input.viewerId! } : {}),
    },
    include,
    orderBy: [{ deadline: 'asc' }, { createdAt: 'asc' }],
    take: 200,
  });
  if (!Array.isArray(tasks)) return [];
  const progress = await progressFor(tasks);
  return tasks.flatMap((task) => {
    const json = toJson(task, progress.get(task.id) ?? taskProgress(0, 0));
    return json ? [json] : [];
  });
}

async function loadTask(organizationId: string, projectId: string, taskId: string) {
  return prisma.task.findFirst({
    where: { id: taskId, projectId, project: { organizationId } },
    include: { ...include, keys: { select: { keyId: true }, orderBy: { keyId: 'asc' } } },
  });
}

export async function getTask(input: {
  organizationId: string;
  projectId: string;
  taskId: string;
  manage: boolean;
  viewerId: string | null;
}): Promise<TaskOk<{ task: TaskJson }> | TaskFailure> {
  const task = await loadTask(input.organizationId, input.projectId, input.taskId);
  if (!task || !taskVisible(input.manage, task.assigneeId, input.viewerId)) {
    return fail(404, 'not_found', 'Task not found.');
  }
  const progress = await progressFor([task]);
  const json = toJson(
    task,
    progress.get(task.id) ?? taskProgress(0, 0),
    task.keys?.map((k) => k.keyId) ?? [],
  );
  if (!json) return fail(404, 'not_found', 'Task not found.');
  return { ok: true, status: 200, body: { task: json } };
}

export async function closeTask(input: {
  organizationId: string;
  projectId: string;
  taskId: string;
  manage: boolean;
  viewerId: string | null;
  /**
   * For an API key that is not managing tasks: may it do this work? The session
   * omits it (the signed-in assignee is the person). A key must pass it.
   */
  canDoWork?: (type: TaskType, language: string) => boolean;
}): Promise<TaskOk<{ task: TaskJson }> | TaskFailure> {
  const task = await loadTask(input.organizationId, input.projectId, input.taskId);
  if (!task || !mayCloseTask(input.manage, task.assigneeId, input.viewerId)) {
    // Missing and hidden look the same to someone who may not manage tasks,
    // so a guessed id does not reveal that a task exists. A manager gets 404.
    return input.manage
      ? fail(404, 'not_found', 'Task not found.')
      : fail(403, 'forbidden', 'Forbidden.');
  }
  if (
    !input.manage &&
    input.canDoWork &&
    isTaskType(task.type) &&
    !input.canDoWork(task.type, task.languageCode)
  ) {
    return fail(403, 'forbidden', 'Forbidden.');
  }
  if (task.status !== 'closed') {
    const closedAt = new Date();
    await prisma.task.update({
      where: { id: task.id },
      data: { status: 'closed', closedAt, closedById: input.viewerId },
    });
    task.status = 'closed';
    task.closedAt = closedAt;
    task.closedById = input.viewerId;
    await writeAuditLog({
      action: 'task.close',
      actorUserId: input.viewerId,
      targetUserId: task.assigneeId,
      meta: { taskId: task.id, projectId: input.projectId },
    });
  }
  const progress = await progressFor([task]);
  const json = toJson(
    task,
    progress.get(task.id) ?? taskProgress(0, 0),
    task.keys?.map((k) => k.keyId) ?? [],
  );
  if (!json) return fail(500, 'error', 'Could not close the task.');
  return { ok: true, status: 200, body: { task: json } };
}

/** The user behind an API credential, or null for the legacy key and the public key. */
export async function credentialUserId(credentialId: string | null | undefined) {
  if (!credentialId) return null;
  const cred = await prisma.apiCredential.findUnique({
    where: { id: credentialId },
    select: { createdById: true },
  });
  return cred?.createdById ?? null;
}

export function parseStatusFilter(raw: string | null): TaskStatus | undefined | null {
  if (!raw) return undefined;
  return isTaskStatus(raw) ? raw : null;
}
