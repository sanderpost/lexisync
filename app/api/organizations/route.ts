import { NextResponse } from 'next/server';
import { createOrganization } from '@/lib/auth';
import { getSession } from '@/lib/session';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const name = (body.name as string)?.trim();
    if (!name) {
      return NextResponse.json({ error: 'name is required' }, { status: 400 });
    }

    const org = await createOrganization(name);
    const session = await getSession();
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