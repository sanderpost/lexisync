import { describe, it, expect } from 'vitest';
import { canSpend, estimateBatchCostCents, planBudgetDefaults } from './budget';

describe('canSpend', () => {
  it('allows spend when both caps are null (uncapped)', () => {
    const out = canSpend({
      monthlyUsedCents: 100,
      runUsedCents: 50,
      monthlyCap: null,
      runCap: null,
      nextCostCents: 10,
    });
    expect(out.ok).toBe(true);
  });

  it('blocks when next cost would exceed run cap', () => {
    const out = canSpend({
      monthlyUsedCents: 0,
      runUsedCents: 95,
      monthlyCap: 500,
      runCap: 100,
      nextCostCents: 10,
    });
    expect(out.ok).toBe(false);
    if (out.ok) throw new Error('expected run budget rejection');
    expect(out.reason).toMatch(/run_budget/);
  });

  it('blocks when next cost would exceed monthly cap', () => {
    const out = canSpend({
      monthlyUsedCents: 495,
      runUsedCents: 0,
      monthlyCap: 500,
      runCap: null,
      nextCostCents: 10,
    });
    expect(out.ok).toBe(false);
    if (out.ok) throw new Error('expected monthly budget rejection');
    expect(out.reason).toMatch(/monthly_budget/);
  });

  it('allows spend at the edge of cap (exactly equal)', () => {
    const out = canSpend({
      monthlyUsedCents: 90,
      runUsedCents: 0,
      monthlyCap: 100,
      runCap: null,
      nextCostCents: 10,
    });
    expect(out.ok).toBe(true);
  });

  it('blocks when cost is zero only if cap already exceeded (run)', () => {
    const out = canSpend({
      monthlyUsedCents: 0,
      runUsedCents: 0,
      monthlyCap: null,
      runCap: 0,
      nextCostCents: 1,
    });
    expect(out.ok).toBe(false);
    if (out.ok) throw new Error('expected run budget rejection');
    expect(out.reason).toMatch(/run_budget/);
  });
});

describe('estimateBatchCostCents', () => {
  it('uses 1¢ per 25 keys by default (min 1)', () => {
    expect(estimateBatchCostCents(0)).toBe(0);
    expect(estimateBatchCostCents(10)).toBe(1);
    expect(estimateBatchCostCents(25)).toBe(1);
    expect(estimateBatchCostCents(26)).toBe(2);
    expect(estimateBatchCostCents(80)).toBe(4);
  });

  it('honours explicit centsPerItem override', () => {
    expect(estimateBatchCostCents(80, 2)).toBe(160);
  });
});

describe('planBudgetDefaults', () => {
  it('free plan → aiTranslate off, low budget caps', () => {
    const out = planBudgetDefaults('free');
    expect(out.aiTranslate).toBe(false);
    expect(out.aiBudgetMonthlyCents).toBe(0);
    expect(out.aiBudgetPerRunCents).toBe(0);
  });

  it('pro plan → aiTranslate on, higher defaults', () => {
    const out = planBudgetDefaults('pro');
    expect(out.aiTranslate).toBe(true);
    expect(out.aiBudgetMonthlyCents).toBeGreaterThan(0);
    expect(out.aiBudgetPerRunCents).toBeGreaterThanOrEqual(500);
    expect(out.aiConcurrency).toBe(2);
  });
});
