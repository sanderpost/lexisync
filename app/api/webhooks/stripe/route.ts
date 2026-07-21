import { NextResponse } from 'next/server';
import { getStripe } from '@/lib/stripe';
import { planFromPriceId } from '@/lib/plans';
import {
  applyPaymentFailed,
  applyPaymentSucceeded,
  applySubscriptionSnapshot,
  logBillingEvent,
  resolveOrgFromStripe,
} from '@/lib/billing';
import Stripe from 'stripe';

export const runtime = 'nodejs';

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

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;
        const orgIdMeta = session.metadata?.organizationId || session.client_reference_id;
        const customerId =
          typeof session.customer === 'string' ? session.customer : session.customer?.id;
        const subId =
          typeof session.subscription === 'string'
            ? session.subscription
            : session.subscription?.id;

        const org = await resolveOrgFromStripe({
          organizationId: orgIdMeta,
          customerId,
          subscriptionId: subId,
        });

        if (org && subId) {
          const sub = await stripe.subscriptions.retrieve(subId);
          // Ensure metadata sticks for later portal events
          if (!sub.metadata?.organizationId) {
            await stripe.subscriptions.update(sub.id, {
              metadata: {
                ...sub.metadata,
                organizationId: org.id,
                planId: session.metadata?.planId || 'pro',
              },
            });
          }
          await applySubscriptionSnapshot(org.id, sub, {
            stripeEventId: event.id,
            eventType: event.type,
          });
        }
        break;
      }

      case 'customer.subscription.created':
      case 'customer.subscription.updated': {
        const sub = event.data.object as Stripe.Subscription;
        const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer?.id;
        const org = await resolveOrgFromStripe({
          organizationId: sub.metadata?.organizationId,
          customerId,
          subscriptionId: sub.id,
        });
        if (org) {
          await applySubscriptionSnapshot(org.id, sub, {
            stripeEventId: event.id,
            eventType: event.type,
          });
        }
        break;
      }

      case 'customer.subscription.deleted': {
        const sub = event.data.object as Stripe.Subscription;
        const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer?.id;
        const org = await resolveOrgFromStripe({
          organizationId: sub.metadata?.organizationId,
          customerId,
          subscriptionId: sub.id,
        });
        if (org) {
          // Force free immediately when sub is gone
          const { default: prisma } = await import('@/lib/prisma');
          await prisma.organization.update({
            where: { id: org.id },
            data: {
              subscriptionStatus: 'canceled',
              plan: 'free',
              billingGraceUntil: null,
              billingSuspendedAt: new Date(),
              subscriptionId: null,
            },
          });
          await logBillingEvent({
            organizationId: org.id,
            type: event.type,
            stripeEventId: event.id,
            stripeObjectId: sub.id,
            payload: { plan: 'free', reason: 'subscription_deleted' },
          });
        }
        break;
      }

      case 'invoice.paid': {
        const invoice = event.data.object as Stripe.Invoice;
        const subRef = invoice.subscription;
        const subId = typeof subRef === 'string' ? subRef : subRef?.id;
        const customerId =
          typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id;

        let sub: Stripe.Subscription | null = null;
        if (subId) sub = await stripe.subscriptions.retrieve(subId);

        const org = await resolveOrgFromStripe({
          organizationId: sub?.metadata?.organizationId || invoice.metadata?.organizationId,
          customerId,
          subscriptionId: subId,
        });

        if (org) {
          await applyPaymentSucceeded(org.id, {
            stripeEventId: event.id,
            invoiceId: invoice.id,
            subscription: sub,
          });
        }
        break;
      }

      case 'invoice.payment_failed': {
        const invoice = event.data.object as Stripe.Invoice;
        const subRef = invoice.subscription;
        const subId = typeof subRef === 'string' ? subRef : subRef?.id;
        const customerId =
          typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id;

        let orgMeta: string | undefined;
        if (subId) {
          try {
            const sub = await stripe.subscriptions.retrieve(subId);
            orgMeta = sub.metadata?.organizationId;
          } catch {
            /* ignore */
          }
        }

        const org = await resolveOrgFromStripe({
          organizationId: orgMeta || invoice.metadata?.organizationId,
          customerId,
          subscriptionId: subId,
        });

        if (org) {
          await applyPaymentFailed(org.id, {
            stripeEventId: event.id,
            invoiceId: invoice.id,
            subscriptionId: subId,
            attemptCount: invoice.attempt_count,
          });
        }
        break;
      }

      case 'invoice.payment_action_required': {
        const invoice = event.data.object as Stripe.Invoice;
        const subRef = invoice.subscription;
        const subId = typeof subRef === 'string' ? subRef : subRef?.id;
        const customerId =
          typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id;
        const org = await resolveOrgFromStripe({
          customerId,
          subscriptionId: subId,
        });
        if (org) {
          await logBillingEvent({
            organizationId: org.id,
            type: event.type,
            stripeEventId: event.id,
            stripeObjectId: invoice.id,
            payload: { status: 'action_required' },
          });
          // treat like soft past_due for visibility
          await applyPaymentFailed(org.id, {
            stripeEventId: undefined, // already logged above
            invoiceId: invoice.id,
            subscriptionId: subId,
          });
        }
        break;
      }

      default:
        break;
    }
  } catch (e) {
    console.error('[stripe webhook]', event.type, e);
    return NextResponse.json({ error: 'Webhook handler failed' }, { status: 500 });
  }

  // silence unused import warning path
  void planFromPriceId;

  return NextResponse.json({ received: true });
}
