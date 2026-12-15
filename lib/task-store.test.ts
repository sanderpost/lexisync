import { beforeEach, describe, expect, it, vi } from 'vitest';

const notifyTaskAssigned = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@/lib/notification-events', () => ({ notifyTaskAssigned }));

const state: {
  languages: { code: string }[];
  member: { role: string; languages: string[]; user: { email: string } } | null;
  keys: { id: string }[];
  task: any;
  links: any[];
  updated: any;
} = {
  languages: [{ code: 'nl' }],
  member: { role: 'translator', languages: ['nl'], user: { email: 't@x.nl' } },
  keys: [{ id: 'k1' }, { id: 'k2' }],
  task: null,
  links: [],
  updated: null,
};

vi.mock('@/lib/prisma', () => ({
  default: {
    project: {
      findFirst: async () => ({ id: 'p1', name: 'App', referenceLng: 'en' }),
    },
    projectLanguage: { findMany: async () => state.languages },
    membership: { findUnique: async () => state.member },
    key: { findMany: async () => state.keys },
    task: {
      create: async ({ data }: { data: any }) => {
        state.task = {
          id: 't1',
          projectId: data.projectId,
          type: data.type,
          languageCode: data.languageCode,
          assigneeId: data.assigneeId,
          status: 'open',
          deadline: data.deadline,
          createdById: data.createdById,
          closedAt: null,
          closedById: null,
          createdAt: new Date('2026-12-01T00:00:00.000Z'),
          project: { name: 'App', referenceLng: 'en' },
          assignee: { email: 't@x.nl' },
          keys: data.keys.create.map((k: { keyId: string }) => ({ keyId: k.keyId })),
        };
        return state.task;
      },
      findMany: async ({ where }: { where: any }) => {
        if (!state.task) return [];
        if (where.assigneeId && where.assigneeId !== state.task.assigneeId) return [];
        if (where.status && where.status !== state.task.status) return [];
        return [state.task];
      },
      findFirst: async () => state.task,
      update: async ({ data }: { data: any }) => {
        state.updated = data;
        Object.assign(state.task, data);
        return state.task;
      },
    },
    taskKey: { findMany: async () => state.links },
    auditLog: { create: async () => ({ id: 'a1' }) },
    apiCredential: { findUnique: async () => ({ createdById: 'u-translator' }) },
  },
}));

const body = {
  type: 'translate',
  languageCode: 'nl',
  assigneeId: 'u-translator',
  deadline: '2026-12-31T18:00:00.000Z',
  keyIds: ['k1', 'k2'],
};

describe('task store (P2-12)', () => {
  beforeEach(() => {
    state.languages = [{ code: 'nl' }];
    state.member = { role: 'translator', languages: ['nl'], user: { email: 't@x.nl' } };
    state.keys = [{ id: 'k1' }, { id: 'k2' }];
    state.task = null;
    state.links = [];
    state.updated = null;
    notifyTaskAssigned.mockClear();
  });

  it('creates a task for a member who can do the work, and reports progress', async () => {
    const { createTask, listTasks } = await import('./task-store');
    state.links = [
      {
        taskId: 't1',
        key: { translations: [{ languageCode: 'nl', value: 'Hallo', contentStatus: 'active' }] },
      },
      { taskId: 't1', key: { translations: [] } },
    ];
    const created = await createTask({
      organizationId: 'o1',
      projectId: 'p1',
      actorUserId: 'u-manager',
      body,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.status).toBe(201);
    expect(created.body.task.progress).toEqual({ done: 1, total: 2, percent: 50 });
    expect(created.body.task.keyIds).toEqual(['k1', 'k2']);
    expect(created.body.task.languageCode).toBe('nl');
    expect(notifyTaskAssigned).toHaveBeenCalledWith(
      expect.objectContaining({
        taskId: 't1',
        assigneeId: 'u-translator',
        actorUserId: 'u-manager',
      }),
    );

    const mine = await listTasks({
      organizationId: 'o1',
      manage: false,
      viewerId: 'u-translator',
    });
    expect(mine.map((t) => t.id)).toEqual(['t1']);
    const hidden = await listTasks({
      organizationId: 'o1',
      manage: false,
      viewerId: 'u-other',
    });
    expect(hidden).toEqual([]);
    const none = await listTasks({ organizationId: 'o1', manage: false, viewerId: null });
    expect(none).toEqual([]);
    const all = await listTasks({ organizationId: 'o1', manage: true, viewerId: null });
    expect(all).toHaveLength(1);
  });

  it('refuses a language the project does not have, a viewer, and an unknown key', async () => {
    const { createTask } = await import('./task-store');
    state.languages = [{ code: 'de' }];
    expect(
      (await createTask({ organizationId: 'o1', projectId: 'p1', actorUserId: 'u', body })).ok,
    ).toBe(false);
    state.languages = [{ code: 'nl' }];
    state.member = { role: 'viewer', languages: [], user: { email: 'v@x.nl' } };
    const viewer = await createTask({
      organizationId: 'o1',
      projectId: 'p1',
      actorUserId: 'u',
      body,
    });
    expect(viewer.ok).toBe(false);
    if (!viewer.ok) expect(viewer.status).toBe(400);
    state.member = { role: 'translator', languages: ['nl'], user: { email: 't@x.nl' } };
    state.keys = [{ id: 'k1' }];
    const missing = await createTask({
      organizationId: 'o1',
      projectId: 'p1',
      actorUserId: 'u',
      body,
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error).toMatch(/not in this project/);
    state.member = null;
    expect(
      (await createTask({ organizationId: 'o1', projectId: 'p1', actorUserId: 'u', body })).ok,
    ).toBe(false);
  });

  it('lets the assignee close their task, and a manager close a missing one with 404', async () => {
    const { closeTask, createTask, getTask } = await import('./task-store');
    await createTask({ organizationId: 'o1', projectId: 'p1', actorUserId: 'u-manager', body });
    const other = await closeTask({
      organizationId: 'o1',
      projectId: 'p1',
      taskId: 't1',
      manage: false,
      viewerId: 'u-other',
    });
    expect(other.ok).toBe(false);
    if (!other.ok) expect(other.status).toBe(403);

    const own = await closeTask({
      organizationId: 'o1',
      projectId: 'p1',
      taskId: 't1',
      manage: false,
      viewerId: 'u-translator',
    });
    expect(own.ok).toBe(true);
    if (own.ok) expect(own.body.task.status).toBe('closed');
    expect(state.updated.status).toBe('closed');
    state.updated = null;
    const again = await closeTask({
      organizationId: 'o1',
      projectId: 'p1',
      taskId: 't1',
      manage: false,
      viewerId: 'u-translator',
    });
    expect(again.ok).toBe(true);
    expect(state.updated).toBeNull();

    const hidden = await getTask({
      organizationId: 'o1',
      projectId: 'p1',
      taskId: 't1',
      manage: false,
      viewerId: 'u-other',
    });
    expect(hidden.ok).toBe(false);
    if (!hidden.ok) expect(hidden.status).toBe(404);

    state.task = null;
    const missing = await closeTask({
      organizationId: 'o1',
      projectId: 'p1',
      taskId: 'nope',
      manage: true,
      viewerId: 'u-manager',
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.status).toBe(404);
    const guessed = await closeTask({
      organizationId: 'o1',
      projectId: 'p1',
      taskId: 'nope',
      manage: false,
      viewerId: 'u-translator',
    });
    expect(guessed.ok).toBe(false);
    if (!guessed.ok) expect(guessed.status).toBe(403);
  });

  it('a key that may not do the work cannot close, even when it is the assignee', async () => {
    const { closeTask, createTask } = await import('./task-store');
    await createTask({ organizationId: 'o1', projectId: 'p1', actorUserId: 'u-manager', body });
    const blocked = await closeTask({
      organizationId: 'o1',
      projectId: 'p1',
      taskId: 't1',
      manage: false,
      viewerId: 'u-translator',
      canDoWork: () => false,
    });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.status).toBe(403);
    expect(state.task.status).toBe('open');
  });
});
