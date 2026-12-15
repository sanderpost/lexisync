import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  project: { findUnique: vi.fn() },
  translation: { count: vi.fn() },
  membership: { findMany: vi.fn() },
  translateJob: { findUnique: vi.fn() },
  publicationManifest: { findUnique: vi.fn() },
  user: { findUnique: vi.fn() },
}));
const notify = vi.hoisted(() => vi.fn());
const targets = vi.hoisted(() => vi.fn());
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/notifications', () => ({ notify: (...a: unknown[]) => notify(...a) }));
vi.mock('@/lib/notification-targets', () => ({
  notifyTargets: (...a: unknown[]) => targets(...a),
}));

import {
  extractMentions,
  notifyInvited,
  notifyJobFinished,
  notifyMentions,
  notifyPublishFailed,
  checkReviewQueue,
  notifyTaskAssigned,
  resetReviewQueueThrottle,
  resolveMentions,
} from './notification-events';

beforeEach(() => {
  vi.clearAllMocks();
  resetReviewQueueThrottle();
  db.project.findUnique.mockReset();
  db.membership.findMany.mockReset();
  db.translation.count.mockReset();
  notify.mockResolvedValue({ inApp: 1, emailed: 0 });
  targets.mockResolvedValue(undefined);
});

describe('mentions', () => {
  it('finds @names and @addresses, not the middle of an email address', () => {
    expect(
      extractMentions('Hi @Ann and @bob.smith, ping @cy@x.nl. mail me at me@x.nl @ann'),
    ).toEqual(['ann', 'bob.smith', 'cy@x.nl']);
    expect(extractMentions('no one here, 5 @ 3')).toEqual([]);
  });

  it('resolves a bare name only when exactly one member has it', () => {
    const members = [
      { userId: 'u1', email: 'ann@x.nl' },
      { userId: 'u2', email: 'Bob@x.nl' },
      { userId: 'u3', email: 'bob@y.nl' },
    ];
    expect(resolveMentions(['ann', 'bob', 'nobody'], members)).toEqual(['u1']);
    expect(resolveMentions(['bob@y.nl', 'bob@x.nl'], members)).toEqual(['u3', 'u2']);
  });
});

describe('notifyInvited', () => {
  it('is in-app only', async () => {
    await notifyInvited({
      userId: 'u1',
      organizationId: 'o1',
      orgName: 'Acme',
      inviter: 'o@x.nl',
      role: 'manager',
    });
    expect(notify).toHaveBeenCalledWith({
      type: 'invite',
      organizationId: 'o1',
      userIds: ['u1'],
      channels: ['in_app'],
      params: { org: 'Acme', inviter: 'o@x.nl', role: 'manager' },
    });
  });
});

describe('notifyMentions', () => {
  const opts = {
    projectId: 'p1',
    organizationId: 'o1',
    body: 'cc @ann @sander',
    authorUserId: 'u-sander',
    authorLabel: 'Sander',
    keyIdentifier: 'title',
    commentId: 'c1',
  };

  it('notifies mentioned members except the author, once per comment', async () => {
    db.project.findUnique.mockResolvedValue({ name: 'Web' });
    db.membership.findMany.mockResolvedValue([
      { userId: 'u-ann', user: { email: 'ann@x.nl' } },
      { userId: 'u-sander', user: { email: 'sander@x.nl' } },
    ]);
    await notifyMentions(opts);
    expect(notify).toHaveBeenCalledWith({
      type: 'mention',
      organizationId: 'o1',
      userIds: ['u-ann'],
      params: { actor: 'Sander', key: 'title', project: 'Web', commentId: 'c1' },
      url: '/projects/p1',
      dedupe: { param: 'commentId' },
    });
  });

  it('does no lookups without a mention, and never throws', async () => {
    await notifyMentions({ ...opts, body: 'plain' });
    expect(db.membership.findMany).not.toHaveBeenCalled();
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    db.project.findUnique.mockRejectedValue(new Error('db down'));
    db.membership.findMany.mockResolvedValue([]);
    await expect(notifyMentions(opts)).resolves.toBeUndefined();
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it('copes with a missing project and no author', async () => {
    db.project.findUnique.mockResolvedValue(null);
    db.membership.findMany.mockResolvedValue([{ userId: 'u-ann', user: { email: 'ann@x.nl' } }]);
    await notifyMentions({ ...opts, authorUserId: null });
    expect(notify.mock.calls[0][0].params.project).toBe('');
    expect(notify.mock.calls[0][0].userIds).toEqual(['u-ann']);
  });
});

describe('notifyJobFinished', () => {
  const job = {
    id: 'j1',
    createdById: 'u1',
    organizationId: 'o1',
    projectId: 'p1',
    itemCount: 4,
    doneCount: 3,
    status: 'partial',
    project: { name: 'Web' },
  };

  it('tells the starter once the job has ended', async () => {
    db.translateJob.findUnique.mockResolvedValue(job);
    await notifyJobFinished('j1');
    expect(notify).toHaveBeenCalledWith({
      type: 'job_done',
      organizationId: 'o1',
      userIds: ['u1'],
      params: { project: 'Web', done: 3, total: 4, jobId: 'j1' },
      url: '/projects/p1',
      dedupe: { param: 'jobId' },
    });
  });

  it('says nothing for unknown jobs, jobs without a starter or jobs still running', async () => {
    db.translateJob.findUnique.mockResolvedValueOnce(null);
    await notifyJobFinished('j1');
    db.translateJob.findUnique.mockResolvedValueOnce({ ...job, createdById: null });
    await notifyJobFinished('j1');
    db.translateJob.findUnique.mockResolvedValueOnce({ ...job, status: 'running' });
    await notifyJobFinished('j1');
    expect(notify).not.toHaveBeenCalled();
  });

  it('never throws', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    db.translateJob.findUnique.mockRejectedValue(new Error('db down'));
    await expect(notifyJobFinished('j1')).resolves.toBeUndefined();
    err.mockRestore();
  });
});

describe('notifyPublishFailed', () => {
  const manifest = {
    id: 'm1',
    version: 'v3',
    actorUserId: 'u-dev',
    projectId: 'p1',
    project: { name: 'Web', organizationId: 'o1' },
  };

  it('tells the actor and the owners and admins, once per manifest', async () => {
    db.publicationManifest.findUnique.mockResolvedValue(manifest);
    db.membership.findMany.mockResolvedValue([
      { userId: 'u-own', role: 'owner' },
      { userId: 'u-adm', role: 'admin' },
      { userId: 'u-dev', role: 'developer' },
      { userId: 'u-tr', role: 'translator' },
    ]);
    await notifyPublishFailed('m1');
    const call = notify.mock.calls[0][0];
    expect(call.type).toBe('publish_failed');
    expect([...call.userIds].sort()).toEqual(['u-adm', 'u-dev', 'u-own']);
    expect(call.params).toEqual({ project: 'Web', version: 'v3', manifestId: 'm1' });
    expect(call.dedupe).toEqual({ param: 'manifestId' });
  });

  it('skips an actor who is no longer a member, and unknown manifests', async () => {
    db.publicationManifest.findUnique.mockResolvedValueOnce(null);
    await notifyPublishFailed('m1');
    expect(notify).not.toHaveBeenCalled();
    db.publicationManifest.findUnique.mockResolvedValue({ ...manifest, actorUserId: 'gone' });
    db.membership.findMany.mockResolvedValue([{ userId: 'u-own', role: 'owner' }]);
    await notifyPublishFailed('m1');
    expect(notify.mock.calls[0][0].userIds).toEqual(['u-own']);
  });

  it('never throws', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    db.publicationManifest.findUnique.mockRejectedValue(new Error('db down'));
    await expect(notifyPublishFailed('m1')).resolves.toBeUndefined();
    err.mockRestore();
  });
});

describe('checkReviewQueue', () => {
  const NOW = new Date('2026-12-15T12:00:00Z');
  const project = (over: Record<string, unknown> = {}) => ({
    name: 'Web',
    organizationId: 'o1',
    referenceLng: 'en',
    reviewQueueThreshold: null,
    ...over,
  });
  const members = [
    { userId: 'u-own', role: 'owner', languages: [] },
    { userId: 'u-man', role: 'manager', languages: [] },
    { userId: 'u-rev', role: 'reviewer', languages: ['nl'] },
    { userId: 'u-dev', role: 'developer', languages: [] },
    { userId: 'u-tr', role: 'translator', languages: ['nl'] },
    { userId: 'u-view', role: 'viewer', languages: [] },
  ];

  it('counts unreviewed target translations and tells everyone who may review, once a day', async () => {
    db.project.findUnique.mockResolvedValue(project());
    db.translation.count.mockResolvedValue(25);
    db.membership.findMany.mockResolvedValue(members);
    await checkReviewQueue('p1', NOW);
    expect(db.translation.count).toHaveBeenCalledWith({
      where: {
        reviewStatus: 'unreviewed',
        value: { not: '' },
        languageCode: { not: 'en' },
        key: { namespace: { projectId: 'p1' } },
      },
    });
    const call = notify.mock.calls[0][0];
    expect(call.type).toBe('review_queue');
    expect(call.userIds).toEqual(['u-own', 'u-man', 'u-rev']);
    expect(call.params).toEqual({ project: 'Web', count: 25, threshold: 25, projectId: 'p1' });
    expect(call.url).toBe('/projects/p1');
    expect(call.dedupe).toEqual({
      param: 'projectId',
      since: new Date('2026-12-14T12:00:00Z'),
    });
  });

  it('uses the limit of the project and stays quiet below it', async () => {
    db.project.findUnique.mockResolvedValue(project({ reviewQueueThreshold: 5 }));
    db.membership.findMany.mockResolvedValue(members);
    db.translation.count.mockResolvedValue(4);
    await checkReviewQueue('p1', NOW);
    expect(notify).not.toHaveBeenCalled();
    db.translation.count.mockResolvedValue(5);
    await checkReviewQueue('p2', NOW);
    expect(notify.mock.calls[0][0].params).toMatchObject({ count: 5, threshold: 5 });
  });

  it('counts at most once per ten minutes per project', async () => {
    db.project.findUnique.mockResolvedValue(project());
    db.translation.count.mockResolvedValue(1);
    await checkReviewQueue('p1', NOW);
    await checkReviewQueue('p1', new Date(NOW.getTime() + 9 * 60 * 1000));
    expect(db.translation.count).toHaveBeenCalledTimes(1);
    await checkReviewQueue('p2', NOW);
    expect(db.translation.count).toHaveBeenCalledTimes(2);
    await checkReviewQueue('p1', new Date(NOW.getTime() + 10 * 60 * 1000));
    expect(db.translation.count).toHaveBeenCalledTimes(3);
  });

  it('ignores unknown projects, defaults the clock and never throws', async () => {
    db.project.findUnique.mockResolvedValue(null);
    await checkReviewQueue('gone');
    expect(db.translation.count).not.toHaveBeenCalled();
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    db.project.findUnique.mockRejectedValue(new Error('db down'));
    await expect(checkReviewQueue('p9')).resolves.toBeUndefined();
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it('is also checked when a translate job has ended, with or without a starter', async () => {
    db.translateJob.findUnique.mockResolvedValue({
      id: 'j1',
      createdById: null,
      organizationId: 'o1',
      projectId: 'p1',
      itemCount: 1,
      doneCount: 1,
      status: 'completed',
      project: { name: 'Web' },
    });
    db.project.findUnique.mockResolvedValue(project());
    db.translation.count.mockResolvedValue(0);
    await notifyJobFinished('j1');
    await vi.waitFor(() => expect(db.translation.count).toHaveBeenCalled());
    expect(notify).not.toHaveBeenCalled();
  });
});

describe('Slack/Teams targets (P2-07 part 5)', () => {
  it('finished jobs go to the targets even without a starter, once per job', async () => {
    db.translateJob.findUnique.mockResolvedValue({
      id: 'j1',
      createdById: null,
      organizationId: 'o1',
      projectId: 'p1',
      itemCount: 4,
      doneCount: 3,
      status: 'partial',
      project: { name: 'Web' },
    });
    db.project.findUnique.mockResolvedValue(null);
    await notifyJobFinished('j1');
    expect(targets).toHaveBeenCalledWith({
      type: 'job_done',
      organizationId: 'o1',
      params: { project: 'Web', done: 3, total: 4, jobId: 'j1' },
      url: '/projects/p1',
      dedupe: { param: 'jobId' },
    });
    expect(notify).not.toHaveBeenCalled();
  });

  it('failed publishes go to the targets, once per publication', async () => {
    db.publicationManifest.findUnique.mockResolvedValue({
      id: 'm1',
      version: 'v3',
      actorUserId: null,
      projectId: 'p1',
      project: { name: 'Web', organizationId: 'o1' },
    });
    db.membership.findMany.mockResolvedValue([{ userId: 'u-own', role: 'owner' }]);
    await notifyPublishFailed('m1');
    expect(targets).toHaveBeenCalledWith({
      type: 'publish_failed',
      organizationId: 'o1',
      params: { project: 'Web', version: 'v3', manifestId: 'm1' },
      url: '/projects/p1',
      dedupe: { param: 'manifestId' },
    });
  });

  it('the review queue goes to the targets with a 24 hour dedupe, even when nobody can review', async () => {
    const now = new Date('2026-12-15T12:00:00Z');
    db.project.findUnique.mockResolvedValue({
      name: 'Web',
      organizationId: 'o1',
      referenceLng: 'en',
      reviewQueueThreshold: 5,
    });
    db.translation.count.mockResolvedValue(9);
    db.membership.findMany.mockResolvedValue([{ userId: 'u-view', role: 'viewer', languages: [] }]);
    await checkReviewQueue('p1', now);
    expect(targets).toHaveBeenCalledWith({
      type: 'review_queue',
      organizationId: 'o1',
      params: { project: 'Web', count: 9, threshold: 5, projectId: 'p1' },
      url: '/projects/p1',
      dedupe: { param: 'projectId', since: new Date('2026-12-14T12:00:00Z') },
    });
  });

  it('nothing goes to the targets below the limit', async () => {
    db.project.findUnique.mockResolvedValue({
      name: 'Web',
      organizationId: 'o1',
      referenceLng: 'en',
      reviewQueueThreshold: 5,
    });
    db.translation.count.mockResolvedValue(4);
    await checkReviewQueue('p1');
    expect(targets).not.toHaveBeenCalled();
  });
});

describe('task assigned', () => {
  it('tells the assignee, names the actor, and does not post to Slack or Teams', async () => {
    db.user.findUnique.mockResolvedValue({ name: 'Ann', email: 'ann@x.nl' });
    await notifyTaskAssigned({
      organizationId: 'o1',
      projectId: 'p1',
      projectName: 'Web',
      taskId: 't1',
      assigneeId: 'u2',
      actorUserId: 'u1',
      type: 'review',
      languageCode: 'nl',
      deadline: new Date('2026-12-31T18:00:00.000Z'),
    });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'task_assigned',
        userIds: ['u2'],
        params: expect.objectContaining({
          actor: 'Ann',
          project: 'Web',
          taskType: 'review',
          deadline: '2026-12-31',
          taskId: 't1',
        }),
        url: '/projects/p1?task=t1',
        dedupe: { param: 'taskId' },
      }),
    );
    expect(targets).not.toHaveBeenCalled();
  });

  it('does not notify you when you assign the task to yourself', async () => {
    await notifyTaskAssigned({
      organizationId: 'o1',
      projectId: 'p1',
      projectName: 'Web',
      taskId: 't1',
      assigneeId: 'u1',
      actorUserId: 'u1',
      type: 'translate',
      languageCode: 'nl',
      deadline: new Date('2026-12-31T00:00:00.000Z'),
    });
    expect(notify).not.toHaveBeenCalled();
  });

  it('uses the email when the actor has no name, and stays quiet when the lookup fails', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    db.user.findUnique.mockResolvedValue({ name: '  ', email: 'ann@x.nl' });
    await notifyTaskAssigned({
      organizationId: 'o1',
      projectId: 'p1',
      projectName: 'Web',
      taskId: 't1',
      assigneeId: 'u2',
      actorUserId: 'u1',
      type: 'translate',
      languageCode: 'nl',
      deadline: new Date('2026-12-31T00:00:00.000Z'),
    });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ params: expect.objectContaining({ actor: 'ann@x.nl' }) }),
    );

    notify.mockClear();
    db.user.findUnique.mockResolvedValue(null);
    await notifyTaskAssigned({
      organizationId: 'o1',
      projectId: 'p1',
      projectName: 'Web',
      taskId: 't2',
      assigneeId: 'u2',
      actorUserId: 'u1',
      type: 'translate',
      languageCode: 'nl',
      deadline: new Date('2026-12-31T00:00:00.000Z'),
    });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ params: expect.objectContaining({ actor: '' }) }),
    );

    notify.mockClear();
    db.user.findUnique.mockResolvedValue({ name: null, email: '' });
    await notifyTaskAssigned({
      organizationId: 'o1',
      projectId: 'p1',
      projectName: 'Web',
      taskId: 't2b',
      assigneeId: 'u2',
      actorUserId: 'u1',
      type: 'translate',
      languageCode: 'nl',
      deadline: new Date('2026-12-31T00:00:00.000Z'),
    });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ params: expect.objectContaining({ actor: '' }) }),
    );

    notify.mockClear();
    await notifyTaskAssigned({
      organizationId: 'o1',
      projectId: 'p1',
      projectName: 'Web',
      taskId: 't3',
      assigneeId: 'u2',
      actorUserId: null,
      type: 'review',
      languageCode: 'de',
      deadline: new Date('2026-12-31T00:00:00.000Z'),
    });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ params: expect.objectContaining({ actor: '' }) }),
    );

    notify.mockRejectedValueOnce(new Error('db down'));
    await notifyTaskAssigned({
      organizationId: 'o1',
      projectId: 'p1',
      projectName: 'Web',
      taskId: 't4',
      assigneeId: 'u2',
      actorUserId: null,
      type: 'review',
      languageCode: 'de',
      deadline: new Date('2026-12-31T00:00:00.000Z'),
    });
    notify.mockRejectedValueOnce('nope');
    await notifyTaskAssigned({
      organizationId: 'o1',
      projectId: 'p1',
      projectName: 'Web',
      taskId: 't5',
      assigneeId: 'u2',
      actorUserId: null,
      type: 'review',
      languageCode: 'de',
      deadline: new Date('2026-12-31T00:00:00.000Z'),
    });
    expect(err).toHaveBeenCalledWith('[notify] task assigned failed', 'db down');
    expect(err).toHaveBeenCalledWith('[notify] task assigned failed', 'nope');
    err.mockRestore();
  });
});
