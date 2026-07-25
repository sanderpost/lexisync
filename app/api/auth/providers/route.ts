import { NextResponse } from 'next/server';
import { listConfiguredProviders } from '@/lib/oauth';
import { getSession } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const providers = listConfiguredProviders();

  let loggedIn = false;
  let user: {
    id: string;
    email?: string;
    name?: string;
    image?: string;
    organizationId?: string;
  } | null = null;

  try {
    const session = await getSession();
    loggedIn = Boolean(session.isLoggedIn && session.userId);
    if (session.userId) {
      user = {
        id: session.userId,
        email: session.email,
        name: session.name,
        image: session.image,
        organizationId: session.organizationId,
      };
    }
  } catch (e) {
    // Never fail provider listing because session/cookie is broken
    console.error('[auth/providers] session read failed', e);
  }

  return NextResponse.json(
    { providers, loggedIn, user },
    {
      headers: {
        'Cache-Control': 'no-store, max-age=0',
      },
    },
  );
}
