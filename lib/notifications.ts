/**
 * P2-07: notifications. notify() writes the in-app notification (the bell) and sends the email,
 * per recipient, unless the recipient switched that event type and channel off (the default is on).
 * It never throws: a failing notification must not break the action that triggered it.
 */
import prisma from '@/lib/prisma';
import { isSmtpConfiguredAsync, sendMail } from '@/lib/smtp';
import { authText, isAuthLang, type AuthLang } from '@/lib/auth-i18n';
import {
  NOTIFICATION_CHANNELS,
  isNotificationType,
  preferenceMatrix,
  type NotificationChannel,
  type NotificationParams,
  type NotificationType,
  type PreferenceMatrix,
} from '@/lib/notification-types';

export * from '@/lib/notification-types';

function fill(text: string, vars: NotificationParams): string {
  return text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(vars[k] ?? ''));
}

/** Title and body of a notification in `lng` (the role is shown by its translated name). */
export function renderNotification(
  type: NotificationType,
  params: NotificationParams,
  lng: AuthLang = 'en',
): { title: string; body: string } {
  const vars: NotificationParams = { ...params };
  if (typeof vars.role === 'string') vars.role = authText(lng, 'invite.role.' + vars.role);
  if (typeof vars.taskType === 'string') {
    vars.taskType = authText(lng, 'notifications.taskType.' + vars.taskType);
  }
  if (type === 'task_assigned' && !vars.actor) {
    vars.actor = authText(lng, 'notifications.task_assigned.someone');
  }
  return {
    title: fill(authText(lng, 'notifications.' + type + '.title'), vars),
    body: fill(authText(lng, 'notifications.' + type + '.body'), vars),
  };
}

export async function loadPreferences(userId: string): Promise<PreferenceMatrix> {
  const rows = await prisma.notificationPreference.findMany({
    where: { userId },
    select: { type: true, channel: true, enabled: true },
  });
  return preferenceMatrix(rows);
}

export async function setPreference(
  userId: string,
  type: NotificationType,
  channel: NotificationChannel,
  enabled: boolean,
) {
  await prisma.notificationPreference.upsert({
    where: { userId_type_channel: { userId, type, channel } },
    create: { userId, type, channel, enabled },
    update: { enabled },
  });
}

export type NotifyInput = {
  type: NotificationType;
  organizationId: string;
  /** Recipients: the caller decides who (and leaves out the actor). */
  userIds: string[];
  params: NotificationParams;
  /** App-relative link, for example /projects/abc. */
  url?: string;
  /** Base URL for the link in the email; NEXT_PUBLIC_APP_URL wins when it is set. */
  baseUrl?: string;
  /** Only these channels (default: both, subject to each recipient's preferences). */
  channels?: readonly NotificationChannel[];
  /**
   * Skip recipients that already have a notification of this type with the same value for
   * params[param] (an event that is reported twice is shown once); unreadOnly: only unread ones;
   * since: only those created at or after that moment.
   */
  dedupe?: { param: string; unreadOnly?: boolean; since?: Date };
};

export function notificationMailText(
  type: NotificationType,
  params: NotificationParams,
  lng: AuthLang,
  link: string | null,
): { subject: string; text: string } {
  const { title, body } = renderNotification(type, params, lng);
  const lines = [body];
  if (link) lines.push('', authText(lng, 'notifications.mail.open'), link);
  lines.push('', authText(lng, 'notifications.mail.footer'));
  return { subject: title, text: lines.join('\n') };
}

/** Creates the in-app rows and sends the emails. Returns how many of each; never throws. */
export async function notify(input: NotifyInput): Promise<{ inApp: number; emailed: number }> {
  const result = { inApp: 0, emailed: 0 };
  try {
    const ids = [...new Set(input.userIds)];
    if (ids.length === 0) return result;
    const [users, prefs] = await Promise.all([
      prisma.user.findMany({
        where: { id: { in: ids }, disabledAt: null },
        select: { id: true, email: true, locale: true },
      }),
      prisma.notificationPreference.findMany({
        where: { userId: { in: ids }, type: input.type },
        select: { userId: true, type: true, channel: true, enabled: true },
      }),
    ]);
    const seen = input.dedupe
      ? new Set(
          (
            await prisma.notification.findMany({
              where: {
                userId: { in: ids },
                type: input.type,
                ...(input.dedupe.unreadOnly ? { readAt: null } : {}),
                ...(input.dedupe.since ? { createdAt: { gte: input.dedupe.since } } : {}),
                params: { path: [input.dedupe.param], equals: input.params[input.dedupe.param] },
              },
              select: { userId: true },
            })
          ).map((n) => n.userId),
        )
      : new Set<string>();
    const channels = input.channels ?? NOTIFICATION_CHANNELS;
    const base = (process.env.NEXT_PUBLIC_APP_URL || input.baseUrl || '').trim().replace(/\/$/, '');
    const link = input.url && base ? base + input.url : null;
    const mail = await isSmtpConfiguredAsync();
    const rows: {
      userId: string;
      organizationId: string;
      type: string;
      params: NotificationParams;
      url: string | null;
    }[] = [];
    for (const user of users) {
      if (seen.has(user.id)) continue;
      const matrix = preferenceMatrix(prefs.filter((p) => p.userId === user.id));
      if (channels.includes('in_app') && matrix[input.type].in_app) {
        rows.push({
          userId: user.id,
          organizationId: input.organizationId,
          type: input.type,
          params: input.params,
          url: input.url ?? null,
        });
      }
      if (mail && channels.includes('email') && matrix[input.type].email) {
        const lng = isAuthLang(user.locale) ? user.locale : 'en';
        try {
          await sendMail({
            to: user.email,
            ...notificationMailText(input.type, input.params, lng, link),
          });
          result.emailed++;
        } catch (e) {
          console.error('[notify] mail failed', input.type, e instanceof Error ? e.message : e);
        }
      }
    }
    if (rows.length > 0) {
      await prisma.notification.createMany({ data: rows });
      result.inApp = rows.length;
    }
  } catch (e) {
    console.error('[notify] failed', input.type, e instanceof Error ? e.message : e);
  }
  return result;
}

export type NotificationItem = {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  url: string | null;
  readAt: string | null;
  createdAt: string;
};

const LIST_LIMIT = 30;

/** The latest notifications of a user in one organization, rendered in `lng`, and the unread count. */
export async function listNotifications(
  userId: string,
  organizationId: string,
  lng: AuthLang,
): Promise<{ items: NotificationItem[]; unread: number }> {
  const [rows, unread] = await Promise.all([
    prisma.notification.findMany({
      where: { userId, OR: [{ organizationId }, { type: 'invite' }] },
      orderBy: { createdAt: 'desc' },
      take: LIST_LIMIT,
    }),
    prisma.notification.count({
      where: { userId, OR: [{ organizationId }, { type: 'invite' }], readAt: null },
    }),
  ]);
  const items: NotificationItem[] = [];
  for (const r of rows) {
    if (!isNotificationType(r.type)) continue;
    const params = (r.params && typeof r.params === 'object' ? r.params : {}) as NotificationParams;
    items.push({
      id: r.id,
      type: r.type,
      ...renderNotification(r.type, params, lng),
      url: r.url,
      readAt: r.readAt ? r.readAt.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
    });
  }
  return { items, unread };
}

/** Marks the given notifications of this user as read (other users' ids are ignored). */
export async function markNotificationsRead(userId: string, ids: string[]): Promise<number> {
  const r = await prisma.notification.updateMany({
    where: { userId, id: { in: ids }, readAt: null },
    data: { readAt: new Date() },
  });
  return r.count;
}

export async function markAllNotificationsRead(
  userId: string,
  organizationId: string,
): Promise<number> {
  const r = await prisma.notification.updateMany({
    where: { userId, OR: [{ organizationId }, { type: 'invite' }], readAt: null },
    data: { readAt: new Date() },
  });
  return r.count;
}
