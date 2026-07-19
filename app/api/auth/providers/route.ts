import { NextResponse } from 'next/server';
import { listConfiguredProviders } from '@/lib/oauth';
import { getSession } from '@/lib/session';

export const runtime = 'nodejs';

export async function GET() {
  const session = await getSession();
  return NextResponse.json({
    providers: listConfiguredProviders(),
    loggedIn: Boolean(session.isLoggedIn && session.userId),
    user: session.userId
      ? {
          id: session.userId,
          email: session.email,
          name: session.name,
          image: session.image,
          organizationId: session.organizationId,
        }
      : null,
  });
}
