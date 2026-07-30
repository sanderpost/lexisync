export type PlanId = 'free' | 'pro';

export interface PlanDefinition {
  id: PlanId;
  name: string;
  priceMonthly: number;
  stripePriceIdEnv: string;
  maxProjects: number;
  maxKeys: number;
  /** Max languages per project (−1 = unlimited) */
  maxLanguages: number;
  /** Max namespaces per project (−1 = unlimited) */
  maxNamespaces: number;
  /** Max UTF-8 bytes per single translation value */
  maxValueBytes: number;
  /** Soft cap: sum of translation value bytes across the org */
  maxStorageBytes: number;
  /** Burst CDN reads / rolling hour (abuse guard) */
  maxCdnReadsPerHour: number;
  /** Hard monthly CDN download budget (calendar month UTC) */
  maxCdnReadsPerMonth: number;
  /**
   * Max words in the source/reference language across the org.
   * Counted on referenceLng values only.
   */
  maxSourceWords: number;
  /** AI translate via gateway allowed */
  aiTranslate: boolean;
  /**
   * Default monthly AI budget in cents (Phase 3). null = AI disabled.
   * Org override (`Organization.aiBudgetMonthlyCents`) takes precedence
   * when non-null.
   */
  aiBudgetMonthlyCents: number | null;
  /**
   * Default per-run AI budget in cents (Phase 3). null = AI disabled.
   * Org override (`Organization.aiBudgetPerRunCents`) takes precedence
   * when non-null.
   */
  aiBudgetPerRunCents: number | null;
  /** Max concurrent AI provider calls per org (Phase 3). */
  aiConcurrency: number;
  features: string[];
}

const UNLIMITED = -1;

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
    maxValueBytes: 2 * 1024,
    maxStorageBytes: 1.5 * 1024 * 1024,
    maxCdnReadsPerHour: 5_000,
    maxCdnReadsPerMonth: 50_000,
    maxSourceWords: 5_000,
    aiTranslate: false,
    aiBudgetMonthlyCents: 0,
    aiBudgetPerRunCents: 0,
    aiConcurrency: 1,
    features: [
      '1 project',
      '5,000 source words',
      '5 languages',
      '50k CDN downloads / mo',
      'CLI + REST + CDN',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    priceMonthly: 4.99,
    stripePriceIdEnv: 'STRIPE_PRICE_PRO',
    maxProjects: 10,
    maxKeys: 50_000,
    maxLanguages: UNLIMITED,
    maxNamespaces: UNLIMITED,
    maxValueBytes: 16 * 1024,
    maxStorageBytes: 200 * 1024 * 1024,
    maxCdnReadsPerHour: 250_000,
    maxCdnReadsPerMonth: 3_000_000,
    maxSourceWords: 30_000,
    aiTranslate: true,
    aiBudgetMonthlyCents: 10000, // $100/mo soft ledger cap (nano is cheap)
    aiBudgetPerRunCents: null, // per-run estimate disabled; monthly ledger only
    aiConcurrency: 2,
    features: [
      '10 projects',
      '30,000 source words',
      'Unlimited languages',
      'Unlimited namespaces',
      '3M CDN downloads / mo',
      'AI translate (GPT-5 nano)',
    ],
  },
};

export function isUnlimited(n: number): boolean {
  return n < 0;
}

export function withinCap(current: number, max: number): boolean {
  if (isUnlimited(max)) return true;
  return current < max;
}

export function getStripePriceId(planId: PlanId): string | null {
  const plan = PLANS[planId];
  if (!plan?.stripePriceIdEnv) return null;
  return process.env[plan.stripePriceIdEnv] ?? null;
}

export function planFromPriceId(priceId: string | null | undefined): PlanId {
  if (!priceId) return 'free';
  if (priceId === process.env.STRIPE_PRICE_PRO) return 'pro';
  // legacy enterprise price → treat as pro features if still subscribed
  if (priceId === process.env.STRIPE_PRICE_ENTERPRISE) return 'pro';
  return 'free';
}

/** Normalize DB plan strings (legacy enterprise → pro). */
export function normalizePlanId(plan: string | null | undefined): PlanId {
  if (plan === 'pro' || plan === 'enterprise') return 'pro';
  return 'free';
}

export function utf8Bytes(s: string): number {
  return Buffer.byteLength(s, 'utf8');
}

/** Simple word count for source-language quota (whitespace-separated tokens). */
export function countWords(s: string): number {
  const t = s.trim();
  if (!t) return 0;
  return t.split(/\s+/).filter(Boolean).length;
}
