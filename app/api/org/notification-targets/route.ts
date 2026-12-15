import { NextResponse } from 'next/server';
import { requireTargetAdmin } from '@/lib/notification-targets-session';
import { rateLimit } from '@/lib/rate-limit';
import { resolveAuthLang, storedLangCookie } from '@/lib/auth-i18n';
import {
  DEFAULT_TARGET_EVENTS,
  MAX_TARGETS_PER_ORG,
  TARGET_EVENT_TYPES,
  TARGET_TYPES,
  createTarget,
  listTargets,
} from '@/lib/notification-targets';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CREATES_PER_HOUR = 20;

/**
 * GET: the notification targets of the active organization. The webhook URL is never returned,
 * only its host.
 */
export async function GET(req: Request) {
  const ctx = await requireTargetAdmin(req);
  if (ctx.error) return ctx.error;
  return NextResponse.json(
    {
      targets: await listTargets(ctx.organizationId),
      types: TARGET_TYPES,
      events: TARGET_EVENT_TYPES,
      defaultEvents: DEFAULT_TARGET_EVENTS,
      max: MAX_TARGETS_PER_ORG,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

/** POST { type, name, url, events? }: add a Slack or Teams webhook. The URL is write-only. */
export async function POST(req: Request) {
  const ctx = await requireTargetAdmin(req);
  if (ctx.error) return ctx.error;
  const rl = await rateLimit({
    key: 'notification-target:' + ctx.organizationId,
    limit: CREATES_PER_HOUR,
    windowMs: 60 * 60 * 1000,
  });
  if (!rl.ok) return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
  const r = await createTarget({
    organizationId: ctx.organizationId,
    type: body.type,
    name: body.name,
    url: body.url,
    events: body.events,
    lng: resolveAuthLang({
      stored: storedLangCookie(req),
      acceptLanguage: req.headers.get('accept-language'),
    }),
    actor: ctx.actor,
  });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ target: r.target }, { status: 201 });
}
