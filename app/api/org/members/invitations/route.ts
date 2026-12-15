import { NextResponse } from 'next/server';
import { canManageMembers, inviteMember } from '@/lib/members';
import { failResponse, requireMemberContext } from '@/lib/members-session';
import { appBaseUrl } from '@/lib/password-reset';
import { rateLimit } from '@/lib/rate-limit';
import { LANG_COOKIE, resolveAuthLang, storedLangCookie } from '@/lib/auth-i18n';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const INVITES_PER_HOUR = 50;

/** POST { email, role } — invite someone to the active organization (mail when SMTP is set). */
export async function POST(req: Request) {
  const ctx = await requireMemberContext(req);
  if ('error' in ctx) return ctx.error;
  if (!canManageMembers(ctx.role))
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const rl = await rateLimit({
    key: `invite:${ctx.organizationId}`,
    limit: INVITES_PER_HOUR,
    windowMs: 60 * 60 * 1000,
  });
  if (!rl.ok) return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
  const body = (await req.json().catch(() => null)) as {
    email?: unknown;
    role?: unknown;
    languages?: unknown;
  } | null;
  if (!body) return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  const result = await inviteMember({
    organizationId: ctx.organizationId,
    email: body.email,
    role: body.role,
    languages: body.languages,
    actor: ctx.actor,
    baseUrl: appBaseUrl(req),
    lng: resolveAuthLang({
      stored: storedLangCookie(req),
      acceptLanguage: req.headers.get('accept-language'),
    }),
  });
  if (!result.ok) return failResponse(result);
  return NextResponse.json(
    { invitation: result.invitation, url: result.url, emailed: result.emailed },
    { status: 201 },
  );
}
