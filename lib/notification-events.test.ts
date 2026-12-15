import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  project: { findUnique: vi.fn() },
  membership: { findMany: vi.fn() },
  translateJob: { findUnique: vi.fn() },
  publicationManifest: { findUnique: vi.fn() },
}));
const notify = vi.hoisted(() => vi.fn());
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/notifications', () => ({ notify: (...a: unknown[]) => notify(...a) }));

import {
  extractMentions,
  notifyInvited,
  notifyJobFinished,
  notifyMentions,
  notifyPublishFailed,
  resolveMentions,
} from './notification-events';

beforeEach(() => {
  vi.clearAllMocks();
  notify.mockResolvedValue({ inApp: 1, emailed: 0 });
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
