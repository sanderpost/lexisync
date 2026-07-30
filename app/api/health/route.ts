import { NextResponse } from 'next/server';
import { cdnStorageDriver } from '@/lib/cdn-storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Liveness/readiness for Docker, k8s, and uptime monitors. */
export async function GET() {
  let db: 'ok' | 'error' | 'skipped' = 'skipped';
  try {
    const { default: prisma } = await import('@/lib/prisma');
    await prisma.$queryRaw`SELECT 1`;
    db = 'ok';
  } catch {
    db = 'error';
  }
  const ok = db !== 'error';
  return NextResponse.json(
    {
      ok,
      service: 'lexisync',
      db,
      cdnStorage: cdnStorageDriver(),
      time: new Date().toISOString(),
    },
    { status: ok ? 200 : 503 },
  );
}
