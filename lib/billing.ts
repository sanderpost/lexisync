import prisma from '@/lib/prisma';
import { normalizePlanId, planFromPriceId, type PlanId } from '@/lib/plans';
import { forceProFeatures } from '@/lib/deploy-mode';
import type Stripe from 'stripe';

/** Days of Pro access after first payment failure before force-downgrade. */
export const BILLING_GRACE_DAYS = 7;

export type OrgBillingFields = {
  id: string;
  plan: string;
  subscriptionStatus: string | null;
  subscriptionId: string | null;
  subscriptionPriceId: string | null;
  stripeCustomerId: string | null;
  billingGraceUntil: Date | null;
  billingSuspendedAt: Date | null;
};

/**
 * Resolve organization from Stripe objects (metadata preferred, then ids).
 */
export async function resolveOrgFromStripe(opts: {
  organizationId?: string | null;
  customerId?: string | null;
  subscriptionId?: string | null;
}): Promise<OrgBillingFields | null> {
  if (opts.organizationId) {
    const byId = await prisma.organization.findUnique({
      where: { id: opts.organizationId },
      select: billingSelect,
    });
    if (byId) return byId;
  }
  if (opts.subscriptionId) {
    const bySub = await prisma.organization.findFirst({
      where: { subscriptionId: opts.subscriptionId },
      select: billingSelect,
    });
    if (bySub) return bySub;
  }
  if (opts.customerId) {
    const byCust = await prisma.organization.findFirst({
      where: { stripeCustomerId: opts.customerId },
      select: billingSelect,
    });
    if (byCust) return byCust;
  }
  return null;
}

const billingSelect = {
  id: true,
  plan: true,
  subscriptionStatus: true,
  subscriptionId: true,
  subscriptionPriceId: true,
  stripeCustomerId: true,
  billingGraceUntil: true,
  billingSuspendedAt: true,
} as const;

/**
 * Plan used for feature gates (CDN, AI, write limits).
 * past_due keeps Pro until grace ends; unpaid/canceled/suspended → free.
 */
export function effectivePlanId(org: {
  plan: string;
  subscriptionStatus?: string | null;
  billingGraceUntil?: Date | null;
  billingSuspendedAt?: Date | null;
}): PlanId {
  // Self-host / pricing-off: every org gets Pro feature gates
  if (forceProFeatures()) return 'pro';

  if (org.billingSuspendedAt) return 'free';

  const status = (org.subscriptionStatus || '').toLowerCase();
  const stored = normalizePlanId(org.plan);

  if (status === 'active' || status === 'trialing') {
    return stored;
  }

  if (status === 'past_due') {
    const grace = org.billingGraceUntil?.getTime() ?? 0;
    if (grace > Date.now() && stored === 'pro') return 'pro';
    return 'free';
  }

  // canceled, unpaid, incomplete, incomplete_expired, paused, etc.
  if (
    status === 'canceled' ||
    status === 'unpaid' ||
    status === 'incomplete' ||
    status === 'incomplete_expired' ||
    status === 'paused'
  ) {
    return 'free';
  }

  // no status yet — trust stored plan
  return stored;
}

export async function logBillingEvent(opts: {
  organizationId: string;
  type: string;
  stripeEventId?: string | null;
  stripeObjectId?: string | null;
  payload?: unknown;
}) {
  try {
    await prisma.billingEvent.create({
      data: {
        organizationId: opts.organizationId,
        type: opts.type,
        stripeEventId: opts.stripeEventId || undefined,
        stripeObjectId: opts.stripeObjectId || undefined,
        payload: opts.payload ? (opts.payload as object) : undefined,
      },
    });
  } catch (e) {
    // unique stripeEventId → already processed
    console.error('[billingEvent]', e);
  }
}

export async function applySubscriptionSnapshot(
  orgId: string,
  sub: Stripe.Subscription,
  opts?: { stripeEventId?: string; eventType?: string },
) {
  const priceId = sub.items.data[0]?.price?.id ?? null;
  const status = sub.status;
  const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer?.id || null;

  const paidOk = status === 'active' || status === 'trialing';
  const pastDue = status === 'past_due';
  const hardDown =
    status === 'canceled' ||
    status === 'unpaid' ||
    status === 'incomplete_expired' ||
    status === 'paused';

  let plan: PlanId = planFromPriceId(priceId);
  let billingGraceUntil: Date | null | undefined = undefined;
  let billingSuspendedAt: Date | null | undefined = undefined;

  if (paidOk) {
    billingGraceUntil = null;
    billingSuspendedAt = null;
    if (plan === 'free' && priceId) plan = planFromPriceId(priceId);
  } else if (pastDue) {
    // keep pro in DB; start grace if not already
    const org = await prisma.organization.findUnique({
      where: { id: orgId },
      select: { billingGraceUntil: true, plan: true },
    });
    plan = normalizePlanId(org?.plan) === 'pro' || plan === 'pro' ? 'pro' : plan;
    if (!org?.billingGraceUntil) {
      billingGraceUntil = new Date(Date.now() + BILLING_GRACE_DAYS * 24 * 60 * 60 * 1000);
    }
    // if grace already expired, suspend now
    const graceEnd = billingGraceUntil ?? org?.billingGraceUntil;
    if (graceEnd && graceEnd.getTime() <= Date.now()) {
      plan = 'free';
      billingSuspendedAt = new Date();
    }
  } else if (hardDown) {
    plan = 'free';
    billingGraceUntil = null;
    billingSuspendedAt = new Date();
  }

  const updated = await prisma.organization.update({
    where: { id: orgId },
    data: {
      subscriptionId: sub.id,
      subscriptionStatus: status,
      subscriptionPriceId: priceId,
      ...(customerId ? { stripeCustomerId: customerId } : {}),
      plan,
      ...(billingGraceUntil !== undefined ? { billingGraceUntil } : {}),
      ...(billingSuspendedAt !== undefined ? { billingSuspendedAt } : {}),
    },
    select: billingSelect,
  });

  if (opts?.eventType) {
    await logBillingEvent({
      organizationId: orgId,
      type: opts.eventType,
      stripeEventId: opts.stripeEventId,
      stripeObjectId: sub.id,
      payload: {
        status,
        priceId,
        plan: updated.plan,
        cancelAtPeriodEnd: sub.cancel_at_period_end,
      },
    });
  }

  return updated;
}

/** Payment failed: mark past_due, start grace window, keep Pro until grace ends. */
export async function applyPaymentFailed(
  orgId: string,
  opts: {
    stripeEventId?: string;
    invoiceId?: string;
    subscriptionId?: string | null;
    attemptCount?: number | null;
  },
) {
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: billingSelect,
  });
  if (!org) return null;

  const graceUntil =
    org.billingGraceUntil && org.billingGraceUntil.getTime() > Date.now()
      ? org.billingGraceUntil
      : new Date(Date.now() + BILLING_GRACE_DAYS * 24 * 60 * 60 * 1000);

  const graceExpired = graceUntil.getTime() <= Date.now();

  const updated = await prisma.organization.update({
    where: { id: orgId },
    data: {
      subscriptionStatus: 'past_due',
      billingGraceUntil: graceUntil,
      ...(opts.subscriptionId ? { subscriptionId: opts.subscriptionId } : {}),
      ...(graceExpired
        ? { plan: 'free', billingSuspendedAt: new Date() }
        : { plan: normalizePlanId(org.plan) === 'pro' ? 'pro' : org.plan }),
    },
    select: billingSelect,
  });

  await logBillingEvent({
    organizationId: orgId,
    type: 'invoice.payment_failed',
    stripeEventId: opts.stripeEventId,
    stripeObjectId: opts.invoiceId,
    payload: {
      attemptCount: opts.attemptCount,
      graceUntil: graceUntil.toISOString(),
      suspended: graceExpired,
    },
  });

  return updated;
}

export async function applyPaymentSucceeded(
  orgId: string,
  opts: {
    stripeEventId?: string;
    invoiceId?: string;
    subscription?: Stripe.Subscription | null;
  },
) {
  const sub = opts.subscription;
  const priceId = sub?.items.data[0]?.price?.id;
  const plan = priceId ? planFromPriceId(priceId) : 'pro';

  const updated = await prisma.organization.update({
    where: { id: orgId },
    data: {
      subscriptionStatus: sub?.status || 'active',
      ...(sub ? { subscriptionId: sub.id } : {}),
      ...(priceId ? { subscriptionPriceId: priceId } : {}),
      plan: plan === 'free' ? 'pro' : plan,
      billingGraceUntil: null,
      billingSuspendedAt: null,
    },
    select: billingSelect,
  });

  await logBillingEvent({
    organizationId: orgId,
    type: 'invoice.paid',
    stripeEventId: opts.stripeEventId,
    stripeObjectId: opts.invoiceId,
    payload: { plan: updated.plan, status: updated.subscriptionStatus },
  });

  return updated;
}

/** Load org and return effective plan for gates. */
export async function getOrgEffectivePlan(orgId: string): Promise<{
  org: OrgBillingFields;
  planId: PlanId;
}> {
  const org = await prisma.organization.findUniqueOrThrow({
    where: { id: orgId },
    select: billingSelect,
  });

  // Lazy expire grace without waiting for webhook
  let planId = effectivePlanId(org);
  if (
    org.subscriptionStatus === 'past_due' &&
    org.billingGraceUntil &&
    org.billingGraceUntil.getTime() <= Date.now() &&
    !org.billingSuspendedAt
  ) {
    const updated = await prisma.organization.update({
      where: { id: orgId },
      data: { plan: 'free', billingSuspendedAt: new Date() },
      select: billingSelect,
    });
    await logBillingEvent({
      organizationId: orgId,
      type: 'billing.grace_expired',
      payload: { at: new Date().toISOString() },
    });
    return { org: updated, planId: 'free' };
  }

  return { org, planId };
}
