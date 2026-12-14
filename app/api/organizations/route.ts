import { NextResponse } from 'next/server';
import { createOrganization } from '@/lib/auth';
import { getSession } from '@/lib/session';
import prisma from '@/lib/prisma';

export async function POST(req: Request) {
  try {
    const session = await getSession();
    // Prefer authenticated users; legacy cookie-only still allowed for migration
    if (!session.isLoggedIn) {
      return NextResponse.json({ error: 'Sign in required', login: '/login' }, { status: 401 });
    }

    const body = await req.json();
    const name = (body.name as string)?.trim();
    if (!name) {
      return NextResponse.json({ error: 'name is required' }, { status: 400 });
    }

    // If user already owns an org and body.force is not set, reuse first org for onboarding
    if (session.userId && !body.force) {
      const existing = await prisma.membership.findFirst({
        where: { userId: session.userId },
        include: { organization: true },
        orderBy: { createdAt: 'asc' },
      });
      if (existing && !existing.organization.onboardingComplete) {
        const org = await prisma.organization.update({
          where: { id: existing.organizationId },
          data: { name },
        });
        session.organizationId = org.id;
        session.isLoggedIn = true;
        await session.save();
        // Existing org: its keys are stored hashed and cannot be shown again.
        return NextResponse.json({
          id: org.id,
          name: org.name,
          slug: org.slug,
          apiKey: null,
          publicApiKey: null,
          onboardingStep: org.onboardingStep,
          reused: true,
        });
      }
    }

    const org = await createOrganization(name);

    if (session.userId) {
      await prisma.membership.create({
        data: {
          userId: session.userId,
          organizationId: org.id,
          role: 'owner',
        },
      });
    }

    session.organizationId = org.id;
    session.isLoggedIn = true;
    await session.save();

    return NextResponse.json({
      id: org.id,
      name: org.name,
      slug: org.slug,
      apiKey: org.apiKey,
      publicApiKey: org.publicApiKey,
      onboardingStep: org.onboardingStep,
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'Failed to create organization' }, { status: 500 });
  }
}
