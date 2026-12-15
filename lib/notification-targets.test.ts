import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  notificationTarget: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
  notificationTargetDelivery: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
    deleteMany: vi.fn(),
  },
}));
const audit = vi.hoisted(() => vi.fn());
const send = vi.hoisted(() => vi.fn());
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/audit-log', () => ({ writeAuditLog: (...a: unknown[]) => audit(...a) }));
vi.mock('@/lib/safe-webhook', async (orig) => ({
  ...(await orig<typeof import('@/lib/safe-webhook')>()),
  sendJson: (...a: unknown[]) => send(...a),
}));

import { decryptSecret, encryptSecret } from '@/lib/secrets-crypto';
import {
  DEFAULT_TARGET_EVENTS,
  MAX_TARGETS_PER_ORG,
  createTarget,
  deleteTarget,
  listTargets,
  notifyTargets,
  slackPayload,
  teamsPayload,
  testTarget,
  updateTarget,
} from './notification-targets';

const SLACK_URL = 'https://hooks.slack.com/services/T0/B0/SECRETTOKEN123';
const TEAMS_URL =
  'https://contoso.webhook.office.com/webhookb2/abc/IncomingWebhook/SECRETTEAMS/def';
const ACTOR: any = {
  userId: 'u1',
  email: 'a@x.nl',
  role: 'owner',
  via: 'dashboard',
  ip: '1.1.1.1',
  userAgent: 'ua',
};
const NOW = new Date('2026-12-15T12:00:00Z');

const row = (over: Record<string, unknown> = {}) => ({
  id: 't1',
  organizationId: 'o1',
  type: 'slack',
  name: 'Loc',
  urlEncrypted: encryptSecret(SLACK_URL),
  urlHost: 'hooks.slack.com',
  enabled: true,
  events: ['review_queue', 'publish_failed'],
  lng: 'en',
  createdAt: NOW,
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  delete process.env.NEXT_PUBLIC_APP_URL;
  db.notificationTarget.count.mockResolvedValue(0);
  db.notificationTarget.create.mockImplementation(async ({ data }: any) => row(data));
  db.notificationTargetDelivery.findFirst.mockResolvedValue(null);
  db.notificationTargetDelivery.create.mockResolvedValue({});
  db.notificationTargetDelivery.deleteMany.mockResolvedValue({ count: 0 });
  send.mockResolvedValue({ ok: true, status: 200 });
});

const allCalls = () =>
  JSON.stringify([audit.mock.calls, db.notificationTargetDelivery.create.mock.calls]);

describe('createTarget', () => {
  const base = {
    organizationId: 'o1',
    type: 'slack',
    name: '  Loc   team ',
    url: SLACK_URL,
    lng: 'nl' as const,
    actor: ACTOR,
  };

  it('stores the URL encrypted, shows only the host, and audits without the URL', async () => {
    const r: any = await createTarget(base);
    expect(r.ok).toBe(true);
    const data = db.notificationTarget.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      organizationId: 'o1',
      type: 'slack',
      name: 'Loc team',
      urlHost: 'hooks.slack.com',
      events: [...DEFAULT_TARGET_EVENTS],
      lng: 'nl',
      createdById: 'u1',
    });
    expect(data.urlEncrypted).not.toContain('SECRETTOKEN');
    expect(decryptSecret(data.urlEncrypted)).toBe(SLACK_URL);
    expect(JSON.stringify(r)).not.toContain('SECRETTOKEN');
    expect(r.target).toMatchObject({
      host: 'hooks.slack.com',
      name: 'Loc team',
      lastDelivery: null,
    });
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'org.notification_target.create',
        actorUserId: 'u1',
        meta: expect.objectContaining({ type: 'slack', host: 'hooks.slack.com', targetId: 't1' }),
      }),
    );
    expect(allCalls()).not.toContain('SECRETTOKEN');
  });

  it('accepts chosen events and a Teams URL', async () => {
    const r: any = await createTarget({
      ...base,
      type: 'teams',
      url: TEAMS_URL,
      events: ['job_done', 'job_done', 'review_queue'],
    });
    expect(r.ok).toBe(true);
    expect(db.notificationTarget.create.mock.calls[0][0].data.events).toEqual([
      'job_done',
      'review_queue',
    ]);
  });

  it('validates type, name, events and URL, and reports no detail of the URL', async () => {
    expect(await createTarget({ ...base, type: 'discord' })).toEqual({
      ok: false,
      error: 'invalid_type',
      status: 400,
    });
    for (const name of ['', '   ', 5, 'x'.repeat(61)]) {
      expect(await createTarget({ ...base, name })).toMatchObject({ error: 'invalid_name' });
    }
    for (const events of [[], ['invite'], ['mention'], 'review_queue', [1]]) {
      expect(await createTarget({ ...base, events })).toMatchObject({ error: 'invalid_events' });
    }
    expect(
      await createTarget({ ...base, url: 'http://hooks.slack.com/services/a/b' }),
    ).toMatchObject({ error: 'not_https' });
    expect(await createTarget({ ...base, url: 'https://169.254.169.254/latest' })).toMatchObject({
      error: 'host_not_allowed',
    });
    expect(await createTarget({ ...base, url: TEAMS_URL })).toMatchObject({
      error: 'host_not_allowed',
    });
    expect(await createTarget({ ...base, url: 7 })).toMatchObject({ error: 'invalid_url' });
    expect(db.notificationTarget.create).not.toHaveBeenCalled();
  });

  it('stops at the limit per organization', async () => {
    db.notificationTarget.count.mockResolvedValue(MAX_TARGETS_PER_ORG);
    expect(await createTarget(base)).toEqual({ ok: false, error: 'limit_reached', status: 409 });
  });
});

describe('listTargets', () => {
  it('lists without URLs, with the last delivery', async () => {
    db.notificationTarget.findMany.mockResolvedValue([]);
    expect(await listTargets('o1')).toEqual([]);
    db.notificationTarget.findMany.mockResolvedValue([
      row(),
      row({ id: 't2', type: 'teams', urlHost: 'x.webhook.office.com' }),
    ]);
    db.notificationTargetDelivery.findMany.mockResolvedValue([
      { targetId: 't2', ok: false, error: 'timeout', createdAt: NOW },
    ]);
    const r = await listTargets('o1');
    expect(r.map((t) => t.id)).toEqual(['t1', 't2']);
    expect(r[0].lastDelivery).toBeNull();
    expect(r[1].lastDelivery).toEqual({ ok: false, error: 'timeout', at: NOW.toISOString() });
    expect(JSON.stringify(r)).not.toMatch(/urlEncrypted|SECRET/);
  });
});

describe('updateTarget', () => {
  const base = { organizationId: 'o1', id: 't1', actor: ACTOR };
  beforeEach(() => {
    db.notificationTarget.findFirst.mockResolvedValue(row());
    db.notificationTarget.update.mockImplementation(async ({ data }: any) => row(data));
  });

  it('changes the allowed fields, replaces the URL write-only and audits what changed', async () => {
    const newUrl = 'https://hooks.slack.com/services/T9/B9/NEWSECRET';
    db.notificationTargetDelivery.findFirst.mockResolvedValue({
      ok: true,
      error: null,
      createdAt: NOW,
    });
    const r: any = await updateTarget({
      ...base,
      name: 'New',
      url: newUrl,
      enabled: false,
      events: ['job_done'],
    });
    expect(r.ok).toBe(true);
    const data = db.notificationTarget.update.mock.calls[0][0].data;
    expect(data).toMatchObject({
      name: 'New',
      enabled: false,
      events: ['job_done'],
      urlHost: 'hooks.slack.com',
    });
    expect(decryptSecret(data.urlEncrypted)).toBe(newUrl);
    expect(r.target.lastDelivery.ok).toBe(true);
    expect(audit.mock.calls[0][0].meta.changed).toEqual(['name', 'url', 'enabled', 'events']);
    expect(allCalls()).not.toContain('NEWSECRET');
    expect(JSON.stringify(r)).not.toContain('NEWSECRET');
  });

  it('does nothing and audits nothing when nothing is sent', async () => {
    const r: any = await updateTarget(base);
    expect(r.ok).toBe(true);
    expect(db.notificationTarget.update).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it('validates each field, checks the URL against the type of the target, and 404s other organizations', async () => {
    expect(await updateTarget({ ...base, name: '' })).toMatchObject({ error: 'invalid_name' });
    expect(await updateTarget({ ...base, url: TEAMS_URL })).toMatchObject({
      error: 'host_not_allowed',
    });
    expect(await updateTarget({ ...base, enabled: 'yes' })).toMatchObject({
      error: 'invalid_enabled',
    });
    expect(await updateTarget({ ...base, events: [] })).toMatchObject({ error: 'invalid_events' });
    db.notificationTarget.findFirst.mockResolvedValue(null);
    expect(await updateTarget(base)).toEqual({ ok: false, error: 'not_found', status: 404 });
    expect(db.notificationTarget.findFirst).toHaveBeenLastCalledWith({
      where: { id: 't1', organizationId: 'o1' },
    });
  });
});

describe('deleteTarget', () => {
  it('deletes within the organization and audits', async () => {
    db.notificationTarget.findFirst.mockResolvedValue({
      id: 't1',
      type: 'slack',
      urlHost: 'hooks.slack.com',
    });
    expect(await deleteTarget({ organizationId: 'o1', id: 't1', actor: ACTOR })).toEqual({
      ok: true,
    });
    expect(db.notificationTarget.delete).toHaveBeenCalledWith({ where: { id: 't1' } });
    expect(audit.mock.calls[0][0].action).toBe('org.notification_target.delete');
    db.notificationTarget.findFirst.mockResolvedValue(null);
    expect(await deleteTarget({ organizationId: 'o1', id: 'zz', actor: ACTOR })).toMatchObject({
      status: 404,
    });
  });
});

describe('message formats', () => {
  const m = {
    title: 'Review <queue> & more',
    body: 'Web: 3 of *4*',
    link: 'https://app.test/projects/p1',
    open: 'Open',
  };

  it('Slack: a bold title section, a button, a footer; special characters escaped', () => {
    const p = slackPayload(m);
    expect(p.text).toBe(m.title);
    expect(p.blocks[0]).toEqual({
      type: 'section',
      text: { type: 'mrkdwn', text: '*Review &lt;queue&gt; &amp; more*\nWeb: 3 of *4*' },
    });
    expect(p.blocks[1]).toEqual({
      type: 'actions',
      elements: [{ type: 'button', text: { type: 'plain_text', text: 'Open' }, url: m.link }],
    });
    expect(p.blocks.at(-1)).toMatchObject({ type: 'context' });
    expect(slackPayload({ ...m, link: null }).blocks.map((b) => b.type)).toEqual([
      'section',
      'context',
    ]);
  });

  it('Teams: an Adaptive Card with an open button, markdown escaped', () => {
    const p = teamsPayload(m);
    const card = p.attachments[0].content as any;
    expect(p.attachments[0].contentType).toBe('application/vnd.microsoft.card.adaptive');
    expect(card.type).toBe('AdaptiveCard');
    expect(card.body[0].text).toBe('Review \\<queue\\> & more');
    expect(card.body[1].text).toBe('Web: 3 of \\*4\\*');
    expect(card.actions).toEqual([{ type: 'Action.OpenUrl', title: 'Open', url: m.link }]);
    expect(
      (teamsPayload({ ...m, link: null }).attachments[0].content as any).actions,
    ).toBeUndefined();
  });
});

describe('notifyTargets', () => {
  const input = {
    organizationId: 'o1',
    type: 'review_queue' as const,
    params: { project: 'Web', count: 30, threshold: 25, projectId: 'p1' },
    url: '/projects/p1',
    baseUrl: 'https://app.test/',
    dedupe: { param: 'projectId', since: new Date('2026-12-14T12:00:00Z') },
  };

  it('sends a Slack message in the language of the target, with the link, and logs the outcome', async () => {
    db.notificationTarget.findMany.mockResolvedValue([row({ lng: 'nl' })]);
    await notifyTargets(input);
    expect(db.notificationTarget.findMany).toHaveBeenCalledWith({
      where: { organizationId: 'o1', enabled: true, events: { has: 'review_queue' } },
    });
    const [url, body] = send.mock.calls[0];
    expect(url.href).toBe(SLACK_URL);
    const payload = JSON.parse(body);
    expect(payload.blocks[0].text.text).toContain('*Reviewwachtrij in Web*');
    expect(payload.blocks[1].elements[0].url).toBe('https://app.test/projects/p1');
    expect(payload.blocks[1].elements[0].text.text).toBe('Openen in LexiSync');
    expect(db.notificationTargetDelivery.create).toHaveBeenCalledWith({
      data: {
        targetId: 't1',
        type: 'review_queue',
        dedupeKey: 'projectId:p1',
        ok: true,
        statusCode: 200,
        error: null,
      },
    });
    expect(db.notificationTargetDelivery.deleteMany).toHaveBeenCalled();
    expect(allCalls()).not.toContain('SECRETTOKEN');
  });

  it('sends the Teams format to Teams targets', async () => {
    db.notificationTarget.findMany.mockResolvedValue([
      row({
        type: 'teams',
        urlEncrypted: encryptSecret(TEAMS_URL),
        urlHost: 'contoso.webhook.office.com',
      }),
    ]);
    await notifyTargets({ ...input, baseUrl: undefined });
    const payload = JSON.parse(send.mock.calls[0][1]);
    expect(payload.type).toBe('message');
    expect(payload.attachments[0].content.actions).toBeUndefined();
  });

  it('prefers NEXT_PUBLIC_APP_URL for the link', async () => {
    process.env.NEXT_PUBLIC_APP_URL = 'https://env.test/';
    db.notificationTarget.findMany.mockResolvedValue([row()]);
    await notifyTargets(input);
    expect(JSON.parse(send.mock.calls[0][1]).blocks[1].elements[0].url).toBe(
      'https://env.test/projects/p1',
    );
  });

  it('skips an event that was already delivered to that target (within the period)', async () => {
    db.notificationTarget.findMany.mockResolvedValue([row()]);
    db.notificationTargetDelivery.findFirst.mockResolvedValue({ id: 'd1' });
    await notifyTargets(input);
    expect(send).not.toHaveBeenCalled();
    expect(db.notificationTargetDelivery.findFirst).toHaveBeenCalledWith({
      where: {
        targetId: 't1',
        type: 'review_queue',
        dedupeKey: 'projectId:p1',
        ok: true,
        createdAt: { gte: input.dedupe.since },
      },
      select: { id: true },
    });
    await notifyTargets({ ...input, dedupe: { param: 'projectId' } });
    expect(db.notificationTargetDelivery.findFirst.mock.calls.at(-1)![0].where).not.toHaveProperty(
      'createdAt',
    );
  });

  it('sends without a dedupe key when none is asked for', async () => {
    db.notificationTarget.findMany.mockResolvedValue([row()]);
    await notifyTargets({ ...input, dedupe: undefined, url: null });
    expect(db.notificationTargetDelivery.findFirst).not.toHaveBeenCalled();
    expect(db.notificationTargetDelivery.create.mock.calls[0][0].data.dedupeKey).toBeNull();
    expect(JSON.parse(send.mock.calls[0][1]).blocks.map((b: any) => b.type)).toEqual([
      'section',
      'context',
    ]);
  });

  it('only organization-level events go to targets', async () => {
    await notifyTargets({ ...input, type: 'mention' });
    await notifyTargets({ ...input, type: 'invite' });
    expect(db.notificationTarget.findMany).not.toHaveBeenCalled();
  });

  it('logs a failed delivery as a short code and keeps going with the other targets', async () => {
    db.notificationTarget.findMany.mockResolvedValue([row(), row({ id: 't2' })]);
    send
      .mockResolvedValueOnce({ ok: false, error: 'timeout' })
      .mockResolvedValueOnce({ ok: true, status: 200 });
    await notifyTargets(input);
    const logged = db.notificationTargetDelivery.create.mock.calls.map((c: any) => c[0].data);
    expect(logged).toHaveLength(2);
    expect(logged.find((d: any) => d.targetId === 't1')).toMatchObject({
      ok: false,
      error: 'timeout',
      statusCode: null,
    });
  });

  it('refuses a stored URL that no longer passes the check, or cannot be decrypted, without sending', async () => {
    db.notificationTarget.findMany.mockResolvedValue([
      row({ urlEncrypted: encryptSecret('https://169.254.169.254/latest/meta-data') }),
      row({ id: 't2', urlEncrypted: 'garbage' }),
    ]);
    await notifyTargets(input);
    expect(send).not.toHaveBeenCalled();
    const logged = db.notificationTargetDelivery.create.mock.calls.map((c: any) => c[0].data);
    expect(logged.map((d: any) => d.error).sort()).toEqual(['blocked_address', 'network']);
  });

  it('never throws, whatever fails, and never logs the URL', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    db.notificationTarget.findMany.mockRejectedValueOnce(new Error('db down'));
    await expect(notifyTargets(input)).resolves.toBeUndefined();
    db.notificationTarget.findMany.mockResolvedValue([row()]);
    db.notificationTargetDelivery.findFirst.mockRejectedValueOnce(new Error('db down'));
    await expect(notifyTargets(input)).resolves.toBeUndefined();
    db.notificationTargetDelivery.create.mockRejectedValue('x');
    await expect(notifyTargets({ ...input, dedupe: undefined })).resolves.toBeUndefined();
    expect(err).toHaveBeenCalled();
    expect(JSON.stringify(err.mock.calls)).not.toContain('SECRETTOKEN');
    err.mockRestore();
  });
});

describe('testTarget', () => {
  const base = { organizationId: 'o1', id: 't1', actor: ACTOR, baseUrl: 'https://app.test' };

  it('sends a test message, logs it and audits', async () => {
    db.notificationTarget.findFirst.mockResolvedValue(row());
    expect(await testTarget(base)).toEqual({ ok: true });
    const payload = JSON.parse(send.mock.calls[0][1]);
    expect(payload.text).toBe('LexiSync test message');
    expect(payload.blocks[1].elements[0].url).toBe('https://app.test/settings');
    expect(db.notificationTargetDelivery.create.mock.calls[0][0].data).toMatchObject({
      type: 'test',
      dedupeKey: null,
      ok: true,
    });
    expect(audit.mock.calls[0][0]).toMatchObject({
      action: 'org.notification_target.test',
      meta: expect.objectContaining({ ok: true }),
    });
  });

  it('reports a failure as a code, and an unknown target as 404', async () => {
    db.notificationTarget.findFirst.mockResolvedValue(row({ lng: 'nl' }));
    send.mockResolvedValue({ ok: false, error: 'http_error', status: 404 });
    expect(await testTarget({ ...base, baseUrl: undefined })).toEqual({
      ok: false,
      error: 'http_error',
      status: 200,
    });
    expect(JSON.parse(send.mock.calls[0][1]).text).toBe('LexiSync-testbericht');
    expect(JSON.parse(send.mock.calls[0][1]).blocks.map((b: any) => b.type)).toEqual([
      'section',
      'context',
    ]);
    db.notificationTarget.findFirst.mockResolvedValue(null);
    expect(await testTarget(base)).toEqual({ ok: false, error: 'not_found', status: 404 });
  });
});
