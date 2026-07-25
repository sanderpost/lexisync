import { NextResponse } from 'next/server';
import { getSession } from '@/lib/session';
import prisma from '@/lib/prisma';
import { getStripe, getAppUrl } from '@/lib/stripe';
import { getStripePriceId, type PlanId } from '@/lib/plans';
import { isPricingEnabled } from '@/lib/features';

export async function POST(req: Request) {
  try {
    const session = await getSession();
    if (!session.organizationId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { planId } = (await req.json()) as { planId: PlanId };

    // Paid checkout locked until FEATURE_PRICING is on + Stripe prices configured
    if (!planId || planId === 'free' || !isPricingEnabled()) {
      await prisma.organization.update({
        where: { id: session.organizationId },
        data: { plan: 'free', subscriptionStatus: null },
      });
      return NextResponse.json({ url: null, plan: 'free' });
    }

    const priceId = getStripePriceId(planId);
    if (!priceId) {
      return NextResponse.json(
        {
          error: `Stripe price not configured for ${planId}. Set env STRIPE_PRICE_PRO / STRIPE_PRICE_ENTERPRISE.`,
        },
        { status: 503 },
      );
    }

    const org = await prisma.organization.findUnique({
      where: { id: session.organizationId },
    });
    if (!org) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const stripe = getStripe();
    let customerId = org.stripeCustomerId;

    if (!customerId) {
      const customer = await stripe.customers.create({
        name: org.name,
        metadata: { organizationId: org.id },
      });
      customerId = customer.id;
      await prisma.organization.update({
        where: { id: org.id },
        data: { stripeCustomerId: customerId },
      });
    }

    const appUrl = getAppUrl();
    const checkout = await stripe.checkout.sessions.create({
      customer: customerId,
      mode: 'subscription',
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: `${appUrl}/dashboard/billing?checkout=success`,
      cancel_url: `${appUrl}/dashboard/billing?checkout=cancel`,
      client_reference_id: org.id,
      metadata: { organizationId: org.id, planId },
      subscription_data: {
        metadata: { organizationId: org.id, planId },
      },
    });

    return NextResponse.json({ url: checkout.url });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'Checkout failed' }, { status: 500 });
  }
}
