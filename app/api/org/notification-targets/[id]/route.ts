import { NextResponse } from 'next/server';
import { deleteTarget, updateTarget } from '@/lib/notification-targets';
import { requireTargetAdmin } from '@/lib/notification-targets-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** PATCH { name?, url?, enabled?, events? }: change a target. A new URL replaces the old one. */
export async function PATCH(req: Request, { params }: Ctx) {
  const ctx = await requireTargetAdmin(req);
  if (ctx.error) return ctx.error;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
  const r = await updateTarget({
    organizationId: ctx.organizationId,
    id: (await params).id,
    name: body.name,
    url: body.url,
    enabled: body.enabled,
    events: body.events,
    actor: ctx.actor,
  });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ target: r.target });
}

export async function DELETE(req: Request, { params }: Ctx) {
  const ctx = await requireTargetAdmin(req);
  if (ctx.error) return ctx.error;
  const r = await deleteTarget({
    organizationId: ctx.organizationId,
    id: (await params).id,
    actor: ctx.actor,
  });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true });
}
