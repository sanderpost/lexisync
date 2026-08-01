import { NextResponse } from 'next/server';
import { drainOutbox } from '@/lib/outbox';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function drain(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: 'CRON_SECRET not configured' }, { status: 503 });
  if (req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const results = await drainOutbox(20);
  return NextResponse.json({ ok: true, attempted: results.length, results });
}

export const GET = drain;
export const POST = drain;
