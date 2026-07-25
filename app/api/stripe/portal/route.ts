import { NextResponse } from 'next/server';
import { getSession } from '@/lib/session';
import prisma from '@/lib/prisma';
import { getStripe, getAppUrl } from '@/lib/stripe';

export async function POST() {
  try {
    const session = await getSession();
    if (!session.organizationId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const org = await prisma.organization.findUnique({
      where: { id: session.organizationId },
    });
    if (!org?.stripeCustomerId) {
      return NextResponse.json(
        { error: 'No billing account. Subscribe to a paid plan first.' },
        { status: 400 },
      );
    }

    const stripe = getStripe();
    const portal = await stripe.billingPortal.sessions.create({
      customer: org.stripeCustomerId,
      return_url: `${getAppUrl()}/dashboard/billing`,
    });

    return NextResponse.json({ url: portal.url });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'Portal session failed' }, { status: 500 });
  }
}
