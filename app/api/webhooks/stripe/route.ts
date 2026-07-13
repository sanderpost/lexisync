import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getStripe } from '@/lib/stripe';
import { planFromPriceId } from '@/lib/plans';
import { updateSubscription } from '@/lib/subscription';
import Stripe from 'stripe';

export async function POST(req: Request) {
  const payload = await req.text();
  const sig = req.headers.get('stripe-signature');

  if (!sig || !process.env.STRIPE_WEBHOOK_SECRET) {
    return NextResponse.json({ error: 'Webhook not configured' }, { status: 400 });
  }

  const stripe = getStripe();
  let event: Stripe.Event;

  try {
    event = stripe.webhooks.constructEvent(payload, sig, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid signature';
    return NextResponse.json({ error: message }, { status: 400 });
  }

  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object as Stripe.Checkout.Session;
      const orgId = session.metadata?.organizationId || session.client_reference_id;
      if (orgId && session.subscription) {
        const subId = typeof session.subscription === 'string' ? session.subscription : session.subscription.id;
        const sub = await stripe.subscriptions.retrieve(subId);
        const priceId = sub.items.data[0]?.price.id;
        await updateSubscription(orgId, {
          subscriptionId: sub.id,
          subscriptionStatus: sub.status,
          subscriptionPriceId: priceId,
          stripeCustomerId: session.customer as string,
          plan: planFromPriceId(priceId),
        });
      }
      break;
    }
    case 'customer.subscription.updated':
    case 'customer.subscription.created': {
      const sub = event.data.object as Stripe.Subscription;
      const orgId = sub.metadata?.organizationId;
      if (orgId) {
        const priceId = sub.items.data[0]?.price.id;
        await updateSubscription(orgId, {
          subscriptionId: sub.id,
          subscriptionStatus: sub.status,
          subscriptionPriceId: priceId,
          plan: planFromPriceId(priceId),
        });
      }
      break;
    }
    case 'customer.subscription.deleted': {
      const sub = event.data.object as Stripe.Subscription;
      const orgId = sub.metadata?.organizationId;
      if (orgId) {
        await updateSubscription(orgId, {
          subscriptionStatus: 'canceled',
          plan: 'free',
        });
      }
      break;
    }
    case 'invoice.paid': {
      const invoice = event.data.object as Stripe.Invoice;
      if (invoice.subscription && typeof invoice.subscription === 'string') {
        const sub = await stripe.subscriptions.retrieve(invoice.subscription);
        const orgId = sub.metadata?.organizationId;
        if (orgId) {
          await prisma.organization.update({
            where: { id: orgId },
            data: { subscriptionStatus: 'active' },
          });
        }
      }
      break;
    }
    default:
      break;
  }

  return NextResponse.json({ received: true });
}