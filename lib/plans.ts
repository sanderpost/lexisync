export type PlanId = 'free' | 'pro' | 'enterprise';

export interface PlanDefinition {
  id: PlanId;
  name: string;
  priceMonthly: number;
  stripePriceIdEnv: string;
  maxProjects: number;
  maxKeys: number;
  /** Max languages per project */
  maxLanguages: number;
  /** Max namespaces per project */
  maxNamespaces: number;
  /** Max UTF-8 bytes per single translation value */
  maxValueBytes: number;
  /** Soft cap: sum of translation value bytes across the org */
  maxStorageBytes: number;
  /** Rough CDN/API read budget per org per rolling hour (responses) */
  maxCdnReadsPerHour: number;
  features: string[];
}

/**
 * Free tier is intentionally tight so one abusive account cannot fill Neon or
 * blow Vercel egress. 500 keys × 2 KiB ≈ 1 MiB payload — not 500 MiB.
 */
export const PLANS: Record<PlanId, PlanDefinition> = {
  free: {
    id: 'free',
    name: 'Free',
    priceMonthly: 0,
    stripePriceIdEnv: '',
    maxProjects: 1,
    maxKeys: 500,
    maxLanguages: 5,
    maxNamespaces: 20,
    maxValueBytes: 2 * 1024, // 2 KiB per string
    maxStorageBytes: 1.5 * 1024 * 1024, // ~1.5 MiB total translation text
    maxCdnReadsPerHour: 5_000,
    features: [
      '1 project',
      '500 keys',
      '5 languages',
      'CLI + REST + CDN',
      '1.5 MB catalog storage',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    priceMonthly: 29,
    stripePriceIdEnv: 'STRIPE_PRICE_PRO',
    maxProjects: 10,
    maxKeys: 10_000,
    maxLanguages: 50,
    maxNamespaces: 100,
    maxValueBytes: 8 * 1024,
    maxStorageBytes: 50 * 1024 * 1024,
    maxCdnReadsPerHour: 200_000,
    features: ['10 projects', '10,000 keys', '50 MB storage', 'Higher CDN quota'],
  },
  enterprise: {
    id: 'enterprise',
    name: 'Enterprise',
    priceMonthly: 99,
    stripePriceIdEnv: 'STRIPE_PRICE_ENTERPRISE',
    maxProjects: 999,
    maxKeys: 500_000,
    maxLanguages: 200,
    maxNamespaces: 500,
    maxValueBytes: 16 * 1024,
    maxStorageBytes: 500 * 1024 * 1024,
    maxCdnReadsPerHour: 2_000_000,
    features: ['High limits', 'SSO (roadmap)', 'Dedicated support', 'SLA'],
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

export function utf8Bytes(s: string): number {
  return Buffer.byteLength(s, 'utf8');
}
