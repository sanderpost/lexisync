/**
 * P2-07 part 5: Slack and Teams incoming webhooks as organization-level notification targets.
 *
 * The webhook URL is a secret (anyone who has it can post to the channel): it is stored encrypted,
 * accepted on create/replace only, never returned, never logged and never part of an error or an
 * audit line. Only owners and admins manage targets (checked by the routes). Calls go through the
 * SSRF guard in lib/safe-webhook.ts.
 */
import prisma from '@/lib/prisma';
import { decryptSecret, encryptSecret } from '@/lib/secrets-crypto';
import { writeAuditLog } from '@/lib/audit-log';
import { authText, type AuthLang } from '@/lib/auth-i18n';
import { renderNotification } from '@/lib/notifications';
import type { NotificationType } from '@/lib/notification-types';
import {
  TARGET_TYPES,
  checkWebhookUrl,
  sendJson,
  type SendResult,
  type TargetType,
} from '@/lib/safe-webhook';
import type { MemberActor } from '@/lib/members';

export { TARGET_TYPES };
export type { TargetType };

/** Organization-level events only: invitations and @mentions are personal and never go to a channel. */
export const TARGET_EVENT_TYPES = ['review_queue', 'job_done', 'publish_failed'] as const;
export type TargetEventType = (typeof TARGET_EVENT_TYPES)[number];
/** A new target gets these; finished jobs are opt-in (auto-translate creates many small jobs). */
export const DEFAULT_TARGET_EVENTS: readonly TargetEventType[] = ['review_queue', 'publish_failed'];
export const MAX_TARGETS_PER_ORG = 10;
export const MAX_NAME_LENGTH = 60;
const KEEP_DELIVERIES_MS = 30 * 24 * 60 * 60 * 1000;

export type TargetFail = { ok: false; error: string; status: number };
const fail = (error: string, status: number): TargetFail => ({ ok: false, error, status });

export type TargetDto = {
  id: string;
  type: TargetType;
  name: string;
  /** The host only (hooks.slack.com): the path of the URL is the secret. */
  host: string;
  enabled: boolean;
  events: string[];
  createdAt: string;
  lastDelivery: { ok: boolean; error: string | null; at: string } | null;
};

type Row = {
  id: string;
  type: string;
  name: string;
  urlHost: string;
  enabled: boolean;
  events: string[];
  createdAt: Date;
};

const dto = (
  r: Row,
  last: { ok: boolean; error: string | null; createdAt: Date } | undefined,
): TargetDto => ({
  id: r.id,
  type: r.type as TargetType,
  name: r.name,
  host: r.urlHost,
  enabled: r.enabled,
  events: r.events,
  createdAt: r.createdAt.toISOString(),
  lastDelivery: last ? { ok: last.ok, error: last.error, at: last.createdAt.toISOString() } : null,
});

const isType = (v: unknown): v is TargetType => TARGET_TYPES.includes(v as TargetType);

function cleanEvents(v: unknown): TargetEventType[] | null {
  if (!Array.isArray(v) || v.length === 0) return null;
  const out: TargetEventType[] = [];
  for (const e of v) {
    if (!TARGET_EVENT_TYPES.includes(e as TargetEventType)) return null;
    if (!out.includes(e as TargetEventType)) out.push(e as TargetEventType);
  }
  return out;
}

function cleanName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const name = v.trim().replace(/\s+/g, ' ');
  return name && name.length <= MAX_NAME_LENGTH ? name : null;
}

export async function listTargets(organizationId: string): Promise<TargetDto[]> {
  const rows = await prisma.notificationTarget.findMany({
    where: { organizationId },
    orderBy: { createdAt: 'asc' },
  });
  if (rows.length === 0) return [];
  const last = await prisma.notificationTargetDelivery.findMany({
    where: { targetId: { in: rows.map((r) => r.id) } },
    orderBy: { createdAt: 'desc' },
    distinct: ['targetId'],
    select: { targetId: true, ok: true, error: true, createdAt: true },
  });
  return rows.map((r) =>
    dto(
      r,
      last.find((l) => l.targetId === r.id),
    ),
  );
}

async function audit(
  action: string,
  actor: MemberActor,
  organizationId: string,
  meta: Record<string, string | boolean | string[]>,
) {
  await writeAuditLog({
    action,
    actorUserId: actor.userId,
    actorEmail: actor.email,
    ip: actor.ip,
    userAgent: actor.userAgent,
    meta: { organizationId, via: actor.via, ...meta },
  });
}

export async function createTarget(input: {
  organizationId: string;
  type: unknown;
  name: unknown;
  url: unknown;
  events?: unknown;
  lng: AuthLang;
  actor: MemberActor;
}): Promise<{ ok: true; target: TargetDto } | TargetFail> {
  if (!isType(input.type)) return fail('invalid_type', 400);
  const name = cleanName(input.name);
  if (!name) return fail('invalid_name', 400);
  const events =
    input.events === undefined ? [...DEFAULT_TARGET_EVENTS] : cleanEvents(input.events);
  if (!events) return fail('invalid_events', 400);
  const checked = checkWebhookUrl(input.url, input.type);
  if (!checked.ok) return fail(checked.error, 400);
  const count = await prisma.notificationTarget.count({
    where: { organizationId: input.organizationId },
  });
  if (count >= MAX_TARGETS_PER_ORG) return fail('limit_reached', 409);
  const row = await prisma.notificationTarget.create({
    data: {
      organizationId: input.organizationId,
      type: input.type,
      name,
      urlEncrypted: encryptSecret(checked.url.href),
      urlHost: checked.host,
      events,
      lng: input.lng,
      createdById: input.actor.userId,
    },
  });
  await audit('org.notification_target.create', input.actor, input.organizationId, {
    targetId: row.id,
    type: input.type,
    host: checked.host,
    events,
  });
  return { ok: true, target: dto(row, undefined) };
}

export async function updateTarget(input: {
  organizationId: string;
  id: string;
  name?: unknown;
  url?: unknown;
  enabled?: unknown;
  events?: unknown;
  actor: MemberActor;
}): Promise<{ ok: true; target: TargetDto } | TargetFail> {
  const row = await prisma.notificationTarget.findFirst({
    where: { id: input.id, organizationId: input.organizationId },
  });
  if (!row) return fail('not_found', 404);
  const data: {
    name?: string;
    urlEncrypted?: string;
    urlHost?: string;
    enabled?: boolean;
    events?: string[];
  } = {};
  const changed: string[] = [];
  if (input.name !== undefined) {
    const name = cleanName(input.name);
    if (!name) return fail('invalid_name', 400);
    data.name = name;
    changed.push('name');
  }
  if (input.url !== undefined) {
    const checked = checkWebhookUrl(input.url, row.type as TargetType);
    if (!checked.ok) return fail(checked.error, 400);
    data.urlEncrypted = encryptSecret(checked.url.href);
    data.urlHost = checked.host;
    changed.push('url');
  }
  if (input.enabled !== undefined) {
    if (typeof input.enabled !== 'boolean') return fail('invalid_enabled', 400);
    data.enabled = input.enabled;
    changed.push('enabled');
  }
  if (input.events !== undefined) {
    const events = cleanEvents(input.events);
    if (!events) return fail('invalid_events', 400);
    data.events = events;
    changed.push('events');
  }
  const updated = Object.keys(data).length
    ? await prisma.notificationTarget.update({ where: { id: row.id }, data })
    : row;
  if (changed.length) {
    await audit('org.notification_target.update', input.actor, input.organizationId, {
      targetId: row.id,
      type: row.type,
      changed,
    });
  }
  const last = await prisma.notificationTargetDelivery.findFirst({
    where: { targetId: row.id },
    orderBy: { createdAt: 'desc' },
    select: { ok: true, error: true, createdAt: true },
  });
  return { ok: true, target: dto(updated, last ?? undefined) };
}

export async function deleteTarget(input: {
  organizationId: string;
  id: string;
  actor: MemberActor;
}): Promise<{ ok: true } | TargetFail> {
  const row = await prisma.notificationTarget.findFirst({
    where: { id: input.id, organizationId: input.organizationId },
    select: { id: true, type: true, urlHost: true },
  });
  if (!row) return fail('not_found', 404);
  await prisma.notificationTarget.delete({ where: { id: row.id } });
  await audit('org.notification_target.delete', input.actor, input.organizationId, {
    targetId: row.id,
    type: row.type,
    host: row.urlHost,
  });
  return { ok: true };
}

const esc = {
  slack: (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
  teams: (t: string) => t.replace(/([\\*_~`\[\]<>#|])/g, '\\$1'),
};

/** A Slack message: a section with the title in bold, the text, a button when there is a link. */
export function slackPayload(m: {
  title: string;
  body: string;
  link: string | null;
  open: string;
}) {
  return {
    text: m.title,
    blocks: [
      {
        type: 'section',
        text: { type: 'mrkdwn', text: '*' + esc.slack(m.title) + '*\n' + esc.slack(m.body) },
      },
      ...(m.link
        ? [
            {
              type: 'actions',
              elements: [
                { type: 'button', text: { type: 'plain_text', text: m.open }, url: m.link },
              ],
            },
          ]
        : []),
      { type: 'context', elements: [{ type: 'mrkdwn', text: 'LexiSync' }] },
    ],
  };
}

/** A Teams message: an Adaptive Card (accepted by Workflows webhooks and Office 365 connectors). */
export function teamsPayload(m: {
  title: string;
  body: string;
  link: string | null;
  open: string;
}) {
  return {
    type: 'message',
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        contentUrl: null,
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard',
          version: '1.4',
          body: [
            {
              type: 'TextBlock',
              text: esc.teams(m.title),
              weight: 'Bolder',
              size: 'Medium',
              wrap: true,
            },
            { type: 'TextBlock', text: esc.teams(m.body), wrap: true },
            {
              type: 'TextBlock',
              text: 'LexiSync',
              isSubtle: true,
              size: 'Small',
              spacing: 'Small',
            },
          ],
          ...(m.link ? { actions: [{ type: 'Action.OpenUrl', title: m.open, url: m.link }] } : {}),
        },
      },
    ],
  };
}

type StoredTarget = { id: string; type: string; urlEncrypted: string; lng: string };

/** Send one message to one target and log the outcome (never the URL). */
async function deliver(
  target: StoredTarget,
  message: { title: string; body: string; link: string | null; open: string },
  log: { type: string; dedupeKey: string | null },
): Promise<SendResult> {
  let result: SendResult;
  try {
    const checked = checkWebhookUrl(decryptSecret(target.urlEncrypted), target.type as TargetType);
    result = checked.ok
      ? await sendJson(
          checked.url,
          JSON.stringify(target.type === 'slack' ? slackPayload(message) : teamsPayload(message)),
        )
      : { ok: false, error: 'blocked_address' };
  } catch {
    result = { ok: false, error: 'network' };
  }
  try {
    await prisma.notificationTargetDelivery.create({
      data: {
        targetId: target.id,
        type: log.type,
        dedupeKey: log.dedupeKey,
        ok: result.ok,
        statusCode: result.status ?? null,
        error: result.ok ? null : result.error,
      },
    });
    await prisma.notificationTargetDelivery.deleteMany({
      where: { targetId: target.id, createdAt: { lt: new Date(Date.now() - KEEP_DELIVERIES_MS) } },
    });
  } catch (e) {
    console.error('[notify] target log failed', e instanceof Error ? e.message : e);
  }
  return result;
}

function base(input?: string) {
  return (process.env.NEXT_PUBLIC_APP_URL || input || '').trim().replace(/\/$/, '');
}

/** Send a test message to one target. */
export async function testTarget(input: {
  organizationId: string;
  id: string;
  actor: MemberActor;
  baseUrl?: string;
}): Promise<{ ok: true } | { ok: false; error: string; status: number } | TargetFail> {
  const row = await prisma.notificationTarget.findFirst({
    where: { id: input.id, organizationId: input.organizationId },
  });
  if (!row) return fail('not_found', 404);
  const lng = (row.lng === 'nl' ? 'nl' : 'en') as AuthLang;
  const b = base(input.baseUrl);
  const r = await deliver(
    row,
    {
      title: authText(lng, 'notifications.targets.testTitle'),
      body: authText(lng, 'notifications.targets.testBody'),
      link: b ? b + '/settings' : null,
      open: authText(lng, 'notifications.targets.open'),
    },
    { type: 'test', dedupeKey: null },
  );
  await audit('org.notification_target.test', input.actor, input.organizationId, {
    targetId: row.id,
    ok: r.ok,
  });
  return r.ok ? { ok: true } : { ok: false, error: r.error, status: 200 };
}

/**
 * Post an organization-level event to every enabled target that listens to it. With dedupe, an
 * event with the same params[param] that was already delivered to a target (since: within that
 * period) is not sent again. Never throws.
 */
export async function notifyTargets(input: {
  organizationId: string;
  type: NotificationType;
  params: Record<string, string | number>;
  url?: string | null;
  baseUrl?: string;
  dedupe?: { param: string; since?: Date };
}): Promise<void> {
  try {
    if (!TARGET_EVENT_TYPES.includes(input.type as TargetEventType)) return;
    const rows = await prisma.notificationTarget.findMany({
      where: { organizationId: input.organizationId, enabled: true, events: { has: input.type } },
    });
    const dedupeKey = input.dedupe
      ? input.dedupe.param + ':' + String(input.params[input.dedupe.param])
      : null;
    const b = base(input.baseUrl);
    await Promise.all(
      rows.map(async (row) => {
        try {
          if (dedupeKey) {
            const seen = await prisma.notificationTargetDelivery.findFirst({
              where: {
                targetId: row.id,
                type: input.type,
                dedupeKey,
                ok: true,
                ...(input.dedupe?.since ? { createdAt: { gte: input.dedupe.since } } : {}),
              },
              select: { id: true },
            });
            if (seen) return;
          }
          const lng = (row.lng === 'nl' ? 'nl' : 'en') as AuthLang;
          const { title, body } = renderNotification(input.type, input.params, lng);
          await deliver(
            row,
            {
              title,
              body,
              link: input.url && b ? b + input.url : null,
              open: authText(lng, 'notifications.targets.open'),
            },
            { type: input.type, dedupeKey },
          );
        } catch (e) {
          console.error('[notify] target failed', e instanceof Error ? e.message : e);
        }
      }),
    );
  } catch (e) {
    console.error('[notify] targets failed', e instanceof Error ? e.message : e);
  }
}
