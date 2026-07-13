export type PlanId = 'free' | 'pro' | 'enterprise';

export interface PlanDefinition {
  id: PlanId;
  name: string;
  priceMonthly: number;
  stripePriceIdEnv: string;
  maxProjects: number;
  maxKeys: number;
  features: string[];
}

export const PLANS: Record<PlanId, PlanDefinition> = {
  free: {
    id: 'free',
    name: 'Free',
    priceMonthly: 0,
    stripePriceIdEnv: '',
    maxProjects: 1,
    maxKeys: 500,
    features: ['1 project', '500 translation keys', 'CLI sync', 'REST API'],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    priceMonthly: 29,
    stripePriceIdEnv: 'STRIPE_PRICE_PRO',
    maxProjects: 10,
    maxKeys: 10000,
    features: ['10 projects', '10,000 keys', 'Webhooks', 'Priority support'],
  },
  enterprise: {
    id: 'enterprise',
    name: 'Enterprise',
    priceMonthly: 99,
    stripePriceIdEnv: 'STRIPE_PRICE_ENTERPRISE',
    maxProjects: 999,
    maxKeys: 500000,
    features: ['Unlimited projects', 'SSO (roadmap)', 'Dedicated support', 'SLA'],
  },
};

export function getStripePriceId(planId: PlanId): string | null {
  const plan = PLANS[planId];
  if (!plan.stripePriceIdEnv) return null;
  return process.env[plan.stripePriceIdEnv] ?? null;
}

export function planFromPriceId(priceId: string | null | undefined): PlanId {
  if (!priceId) return 'free';
  if (priceId === process.env.STRIPE_PRICE_PRO) return 'pro';
  if (priceId === process.env.STRIPE_PRICE_ENTERPRISE) return 'enterprise';
  return 'free';
}