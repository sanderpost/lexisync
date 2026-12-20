import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  user: { findMany: vi.fn() },
  notificationPreference: { findMany: vi.fn(), upsert: vi.fn() },
  notification: {
    createMany: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    updateMany: vi.fn(),
  },
}));
vi.mock('@/lib/prisma', () => ({ default: db }));
const mail = vi.hoisted(() => ({ sendMail: vi.fn(), configured: true }));
vi.mock('@/lib/smtp', () => ({
  sendMail: mail.sendMail,
  isSmtpConfigured: () => mail.configured,
  isSmtpConfiguredAsync: async () => mail.configured,
}));

import {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_TYPES,
  isNotificationChannel,
  isNotificationType,
  listNotifications,
  markAllNotificationsRead,
  markNotificationsRead,
  loadPreferences,
  notificationMailText,
  notify,
  preferenceMatrix,
  renderNotification,
  setPreference,
} from './notifications';
import { flattenCopy } from '@/lib/editor-v2/test/locale-diff';
import { en } from '@/lib/auth-i18n/en';
import { nl } from '@/lib/auth-i18n/nl';

const PARAMS = {
  invite: { org: 'Acme', inviter: 'ann@x.nl', role: 'translator' },
  mention: { actor: 'Ann', key: 'common.hello', project: 'Web' },
  review_queue: { project: 'Web', count: 12, threshold: 10 },
  job_done: { project: 'Web', done: 8, total: 10 },
  publish_failed: { project: 'Web', version: 'v3' },
  task_assigned: {
    actor: 'Ann',
    project: 'Web',
    language: 'nl',
    taskType: 'translate',
    deadline: '2026-12-31',
  },
} as const;

beforeEach(() => {
  vi.clearAllMocks();
  mail.configured = true;
  delete process.env.NEXT_PUBLIC_APP_URL;
  db.user.findMany.mockResolvedValue([]);
  db.notificationPreference.findMany.mockResolvedValue([]);
  db.notification.createMany.mockResolvedValue({ count: 0 });
  mail.sendMail.mockResolvedValue(undefined);
});

describe('types and copy', () => {
  it('has copy for every type in English and Dutch, with the same placeholders', () => {
    const E = flattenCopy(en);
    const N = flattenCopy(nl);
    for (const type of NOTIFICATION_TYPES) {
      for (const part of ['title', 'body']) {
        const key = 'notifications.' + type + '.' + part;
        expect(E[key], key).toBeTruthy();
        expect(N[key], key).toBeTruthy();
        const ph = (s: string) => (s.match(/\{\{\w+\}\}/g) || []).sort().join();
        expect(ph(N[key]), key).toBe(ph(E[key]));
      }
      expect(E['notifications.types.' + type]).toBeTruthy();
      expect(N['notifications.types.' + type]).toBeTruthy();
    }
    for (const ch of NOTIFICATION_CHANNELS) {
      expect(E['notifications.channels.' + ch]).toBeTruthy();
      expect(N['notifications.channels.' + ch]).toBeTruthy();
    }
  });

  it('renders every type with no placeholder left, in both languages', () => {
    for (const type of NOTIFICATION_TYPES) {
      for (const lng of ['en', 'nl'] as const) {
        const { title, body } = renderNotification(type, PARAMS[type], lng);
        expect(title + body).not.toMatch(/\{\{|\}\}/);
        expect(body.length).toBeGreaterThan(10);
      }
    }
  });

  it('shows the role by its translated name and defaults to English', () => {
    expect(renderNotification('invite', PARAMS.invite, 'nl').body).toContain('vertaler');
    expect(renderNotification('invite', PARAMS.invite).body).toContain('translator');
    expect(renderNotification('task_assigned', PARAMS.task_assigned, 'nl').body).toContain(
      'vertaalwerk',
    );
    expect(
      renderNotification('task_assigned', { ...PARAMS.task_assigned, actor: '' }, 'nl').body,
    ).toContain('Iemand');
    expect(renderNotification('job_done', { project: 'P' }).body).toContain('of  items');
  });

  it('recognises types and channels', () => {
    expect(isNotificationType('mention')).toBe(true);
    expect(isNotificationType('nope')).toBe(false);
    expect(isNotificationType(5)).toBe(false);
    expect(isNotificationChannel('email')).toBe(true);
    expect(isNotificationChannel('sms')).toBe(false);
  });
});

describe('preferences', () => {
  it('are on by default, and only known types and channels are overridden', () => {
    const m = preferenceMatrix([
      { type: 'mention', channel: 'email', enabled: false },
      { type: 'bogus', channel: 'email', enabled: false },
      { type: 'mention', channel: 'sms', enabled: false },
    ]);
    expect(m.mention).toEqual({ in_app: true, email: false });
    expect(m.invite).toEqual({ in_app: true, email: true });
    expect(Object.keys(m)).toEqual([...NOTIFICATION_TYPES]);
  });

  it('are loaded and saved per user, type and channel', async () => {
    db.notificationPreference.findMany.mockResolvedValue([
      { type: 'job_done', channel: 'in_app', enabled: false },
    ]);
    expect((await loadPreferences('u1')).job_done.in_app).toBe(false);
    expect(db.notificationPreference.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'u1' } }),
    );
    await setPreference('u1', 'job_done', 'email', false);
    expect(db.notificationPreference.upsert).toHaveBeenCalledWith({
      where: { userId_type_channel: { userId: 'u1', type: 'job_done', channel: 'email' } },
      create: { userId: 'u1', type: 'job_done', channel: 'email', enabled: false },
      update: { enabled: false },
    });
  });
});

describe('notificationMailText', () => {
  it('has the link only when there is one, and the settings footer', () => {
    const withLink = notificationMailText(
      'publish_failed',
      PARAMS.publish_failed,
      'en',
      'https://x/p',
    );
    expect(withLink.subject).toBe('Publishing failed in Web');
    expect(withLink.text).toContain('https://x/p');
    expect(withLink.text).toContain('Settings > Notifications');
    const without = notificationMailText('publish_failed', PARAMS.publish_failed, 'nl', null);
    expect(without.text).not.toContain('http');
    expect(without.text).toContain('Meldingen');
  });
});

describe('notify', () => {
  const base = {
    type: 'mention' as const,
    organizationId: 'o1',
    userIds: ['u1', 'u2', 'u1'],
    params: PARAMS.mention,
    url: '/projects/p1',
    baseUrl: 'https://app.test/',
  };

  it('does nothing without recipients', async () => {
    expect(await notify({ ...base, userIds: [] })).toEqual({ inApp: 0, emailed: 0 });
    expect(db.user.findMany).not.toHaveBeenCalled();
  });

  it('creates one in-app row and one email per recipient (deduplicated), in their language', async () => {
    db.user.findMany.mockResolvedValue([
      { id: 'u1', email: 'a@x.nl', locale: 'nl' },
      { id: 'u2', email: 'b@x.nl', locale: 'fr' },
    ]);
    const r = await notify(base);
    expect(r).toEqual({ inApp: 2, emailed: 2 });
    expect(db.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { in: ['u1', 'u2'] }, disabledAt: null } }),
    );
    const rows = db.notification.createMany.mock.calls[0][0].data;
    expect(rows).toEqual([
      {
        userId: 'u1',
        organizationId: 'o1',
        type: 'mention',
        params: PARAMS.mention,
        url: '/projects/p1',
      },
      {
        userId: 'u2',
        organizationId: 'o1',
        type: 'mention',
        params: PARAMS.mention,
        url: '/projects/p1',
      },
    ]);
    const [first, second] = mail.sendMail.mock.calls.map((c) => c[0]);
    expect(first.to).toBe('a@x.nl');
    expect(first.subject).toBe('Ann heeft je genoemd');
    expect(first.text).toContain('https://app.test/projects/p1');
    expect(second.subject).toBe('Ann mentioned you');
  });

  it('sends only the asked channels', async () => {
    db.user.findMany.mockResolvedValue([{ id: 'u1', email: 'a@x.nl', locale: null }]);
    expect(await notify({ ...base, userIds: ['u1'], channels: ['in_app'] })).toEqual({
      inApp: 1,
      emailed: 0,
    });
    expect(mail.sendMail).not.toHaveBeenCalled();
    db.notification.createMany.mockClear();
    expect(await notify({ ...base, userIds: ['u1'], channels: ['email'] })).toEqual({
      inApp: 0,
      emailed: 1,
    });
    expect(db.notification.createMany).not.toHaveBeenCalled();
  });

  it('skips recipients that already have the same event (dedupe on a param)', async () => {
    db.user.findMany.mockResolvedValue([
      { id: 'u1', email: 'a@x.nl', locale: null },
      { id: 'u2', email: 'b@x.nl', locale: null },
    ]);
    db.notification.findMany.mockResolvedValue([{ userId: 'u1' }]);
    const r = await notify({
      ...base,
      userIds: ['u1', 'u2'],
      params: { ...PARAMS.mention, commentId: 'c1' },
      dedupe: { param: 'commentId', unreadOnly: true },
    });
    expect(r).toEqual({ inApp: 1, emailed: 1 });
    expect(db.notification.findMany).toHaveBeenCalledWith({
      where: {
        userId: { in: ['u1', 'u2'] },
        type: 'mention',
        readAt: null,
        params: { path: ['commentId'], equals: 'c1' },
      },
      select: { userId: true },
    });
    expect(db.notification.createMany.mock.calls.at(-1)![0].data.map((d: any) => d.userId)).toEqual(
      ['u2'],
    );
    await notify({
      ...base,
      params: { ...PARAMS.mention, commentId: 'c1' },
      dedupe: { param: 'commentId', since: new Date('2026-12-14T00:00:00Z') },
    });
    expect(db.notification.findMany.mock.calls.at(-1)![0].where.createdAt).toEqual({
      gte: new Date('2026-12-14T00:00:00Z'),
    });
    db.notification.findMany.mockResolvedValue([]);
    await notify({
      ...base,
      params: { ...PARAMS.mention, commentId: 'c1' },
      dedupe: { param: 'commentId' },
    });
    expect(db.notification.findMany.mock.calls.at(-1)![0].where).not.toHaveProperty('readAt');
  });

  it('respects the preferences per channel', async () => {
    db.user.findMany.mockResolvedValue([
      { id: 'u1', email: 'a@x.nl', locale: null },
      { id: 'u2', email: 'b@x.nl', locale: null },
    ]);
    db.notificationPreference.findMany.mockResolvedValue([
      { userId: 'u1', type: 'mention', channel: 'email', enabled: false },
      { userId: 'u2', type: 'mention', channel: 'in_app', enabled: false },
    ]);
    expect(await notify(base)).toEqual({ inApp: 1, emailed: 1 });
    expect(
      db.notification.createMany.mock.calls[0][0].data.map((r: { userId: string }) => r.userId),
    ).toEqual(['u1']);
    expect(mail.sendMail.mock.calls.map((c) => c[0].to)).toEqual(['b@x.nl']);
  });

  it('skips email without SMTP, writes no row when everything is off, and uses NEXT_PUBLIC_APP_URL', async () => {
    mail.configured = false;
    db.user.findMany.mockResolvedValue([{ id: 'u1', email: 'a@x.nl', locale: 'en' }]);
    expect(await notify({ ...base, userIds: ['u1'] })).toEqual({ inApp: 1, emailed: 0 });
    expect(mail.sendMail).not.toHaveBeenCalled();

    vi.clearAllMocks();
    mail.configured = true;
    process.env.NEXT_PUBLIC_APP_URL = 'https://env.test';
    db.user.findMany.mockResolvedValue([{ id: 'u1', email: 'a@x.nl', locale: 'en' }]);
    db.notificationPreference.findMany.mockResolvedValue([
      { userId: 'u1', type: 'mention', channel: 'in_app', enabled: false },
    ]);
    expect(await notify({ ...base, userIds: ['u1'] })).toEqual({ inApp: 0, emailed: 1 });
    expect(db.notification.createMany).not.toHaveBeenCalled();
    expect(mail.sendMail.mock.calls[0][0].text).toContain('https://env.test/projects/p1');
  });

  it('has no link in the email without a url or a base URL', async () => {
    db.user.findMany.mockResolvedValue([{ id: 'u1', email: 'a@x.nl', locale: 'en' }]);
    await notify({ ...base, userIds: ['u1'], url: undefined });
    await notify({ ...base, userIds: ['u1'], baseUrl: undefined });
    for (const c of mail.sendMail.mock.calls) expect(c[0].text).not.toContain('http');
    expect(db.notification.createMany.mock.calls[0][0].data[0].url).toBeNull();
  });

  it('never throws: a failed email does not stop the others, a failed database does not escape', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    db.user.findMany.mockResolvedValue([
      { id: 'u1', email: 'a@x.nl', locale: 'en' },
      { id: 'u2', email: 'b@x.nl', locale: 'en' },
    ]);
    mail.sendMail.mockRejectedValueOnce(new Error('smtp down')).mockResolvedValue(undefined);
    expect(await notify(base)).toEqual({ inApp: 2, emailed: 1 });
    mail.sendMail.mockRejectedValueOnce('boom');
    await notify(base);
    db.user.findMany.mockRejectedValue(new Error('db down'));
    expect(await notify(base)).toEqual({ inApp: 0, emailed: 0 });
    db.user.findMany.mockRejectedValue('weird');
    expect(await notify(base)).toEqual({ inApp: 0, emailed: 0 });
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});

describe('listing and marking read', () => {
  const row = (over: Record<string, unknown> = {}) => ({
    id: 'n1',
    userId: 'u1',
    organizationId: 'o1',
    type: 'job_done',
    params: { project: 'Web', done: 3, total: 4 },
    url: '/projects/p1',
    readAt: null,
    createdAt: new Date('2026-12-15T10:00:00Z'),
    ...over,
  });

  it('lists the latest rows of the user in the organization, rendered in their language', async () => {
    db.notification.findMany.mockResolvedValue([
      row(),
      row({ id: 'n2', readAt: new Date('2026-12-15T11:00:00Z'), url: null, params: null }),
      row({ id: 'n3', type: 'from_the_future' }),
      row({ id: 'n4', params: 'broken' }),
    ]);
    db.notification.count.mockResolvedValue(2);
    const r = await listNotifications('u1', 'o1', 'nl');
    expect(db.notification.findMany).toHaveBeenCalledWith({
      where: { userId: 'u1', OR: [{ organizationId: 'o1' }, { type: 'invite' }] },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    expect(db.notification.count).toHaveBeenCalledWith({
      where: { userId: 'u1', OR: [{ organizationId: 'o1' }, { type: 'invite' }], readAt: null },
    });
    expect(r.unread).toBe(2);
    expect(r.items.map((i) => i.id)).toEqual(['n1', 'n2', 'n4']);
    expect(r.items[0]).toEqual({
      id: 'n1',
      type: 'job_done',
      title: 'Vertaaltaak klaar in Web',
      body: 'De vertaaltaak in Web is klaar: 3 van 4 items vertaald.',
      url: '/projects/p1',
      readAt: null,
      createdAt: '2026-12-15T10:00:00.000Z',
    });
    expect(r.items[1].readAt).toBe('2026-12-15T11:00:00.000Z');
    expect(r.items[1].url).toBeNull();
  });

  it("marks only the user's own unread notifications as read", async () => {
    db.notification.updateMany.mockResolvedValue({ count: 2 });
    expect(await markNotificationsRead('u1', ['a', 'b'])).toBe(2);
    expect(db.notification.updateMany).toHaveBeenCalledWith({
      where: { userId: 'u1', id: { in: ['a', 'b'] }, readAt: null },
      data: { readAt: expect.any(Date) },
    });
    expect(await markAllNotificationsRead('u1', 'o1')).toBe(2);
    expect(db.notification.updateMany).toHaveBeenLastCalledWith({
      where: { userId: 'u1', OR: [{ organizationId: 'o1' }, { type: 'invite' }], readAt: null },
      data: { readAt: expect.any(Date) },
    });
  });
});
