import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';

export const runtime = 'nodejs';

/** GET /api/auth/me — current user + orgs */
export async function GET() {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) {
    return NextResponse.json({ user: null }, { status: 401 });
  }

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    include: {
      accounts: { select: { provider: true, providerAccountId: true } },
      memberships: {
        include: {
          organization: {
            select: {
              id: true,
              name: true,
              slug: true,
              plan: true,
              onboardingComplete: true,
            },
          },
        },
      },
    },
  });

  if (!user) {
    session.destroy();
    return NextResponse.json({ user: null }, { status: 401 });
  }

  return NextResponse.json({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      image: user.image,
      providers: user.accounts.map((a) => a.provider),
    },
    organizationId: session.organizationId,
    organizations: user.memberships.map((m) => ({
      id: m.organization.id,
      name: m.organization.name,
      slug: m.organization.slug,
      plan: m.organization.plan,
      role: m.role,
      onboardingComplete: m.organization.onboardingComplete,
    })),
  });
}
