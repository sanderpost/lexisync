/**
 * Budget helpers (Phase 3).
 *
 * Pure arithmetic so the job runner can call this before any side effects.
 */
import type { PlanId } from '@/lib/plans';

export type PlanBudget = {
  aiTranslate: boolean;
  aiBudgetMonthlyCents: number;
  aiBudgetPerRunCents: number;
  aiConcurrency: number;
};

/** Plan-level defaults for AI budgets and concurrency. */
export function planBudgetDefaults(plan: PlanId): PlanBudget {
  if (plan === 'pro') {
    return {
      aiTranslate: true,
      aiBudgetMonthlyCents: 10000, // $100
      aiBudgetPerRunCents: 10000, // effectively open
      aiConcurrency: 2,
    };
  }
  // free
  return {
    aiTranslate: false,
    aiBudgetMonthlyCents: 0,
    aiBudgetPerRunCents: 0,
    aiConcurrency: 1,
  };
}

export type CanSpendInput = {
  monthlyUsedCents: number;
  runUsedCents: number;
  /** null = no monthly cap */
  monthlyCap: number | null;
  /** null = no per-run cap */
  runCap: number | null;
  /** Cost of the *next* call; always > 0 for a real call */
  nextCostCents: number;
};

export type CanSpendResult =
  { ok: true } | { ok: false; reason: 'run_budget_exceeded' | 'monthly_budget_exceeded' };

/**
 * Returns whether the next spend fits inside both caps. `null` caps mean
 * uncapped for that axis.
 */
export function canSpend(input: CanSpendInput): CanSpendResult {
  if (input.runCap !== null && input.runUsedCents + input.nextCostCents > input.runCap) {
    return { ok: false, reason: 'run_budget_exceeded' };
  }
  if (
    input.monthlyCap !== null &&
    input.monthlyUsedCents + input.nextCostCents > input.monthlyCap
  ) {
    return { ok: false, reason: 'monthly_budget_exceeded' };
  }
  return { ok: true };
}

/**
 * Rough gateway cost estimate for budgeting only (not billing).
 * gpt-4.1-nano on short UI strings is << 1¢/key; use 1¢ per 25 keys (min 1).
 */
export function estimateBatchCostCents(itemCount: number, centsPerItem?: number): number {
  if (itemCount <= 0) return 0;
  if (typeof centsPerItem === 'number') return itemCount * centsPerItem;
  return Math.max(1, Math.ceil(itemCount / 25));
}
