import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  UNLIMITED,
  getLimits,
  isUnlimited,
  withinLimit,
  utf8Bytes,
  countWords,
  limitMessage,
} from './limits';

const KEYS = [
  'LIMIT_MAX_PROJECTS',
  'LIMIT_MAX_KEYS',
  'LIMIT_CDN_READS_PER_IP_PER_HOUR',
  'AI_BUDGET_MONTHLY_CENTS',
  'AI_BUDGET_PER_RUN_CENTS',
];

describe('limits', () => {
  const bak: Record<string, string | undefined> = {};
  beforeEach(() => {
    for (const k of KEYS) {
      bak[k] = process.env[k];
      delete process.env[k];
    }
  });
  afterEach(() => {
    for (const k of KEYS) {
      if (bak[k] === undefined) delete process.env[k];
      else process.env[k] = bak[k];
    }
  });

  it('is unlimited by default (except the per-IP CDN abuse guard)', () => {
    const l = getLimits();
    expect(l.maxProjects).toBe(UNLIMITED);
    expect(l.maxKeys).toBe(UNLIMITED);
    expect(l.maxLanguages).toBe(UNLIMITED);
    expect(l.maxNamespaces).toBe(UNLIMITED);
    expect(l.maxValueBytes).toBe(UNLIMITED);
    expect(l.maxStorageBytes).toBe(UNLIMITED);
    expect(l.maxSourceWords).toBe(UNLIMITED);
    expect(l.cdnReadsPerHour).toBe(UNLIMITED);
    expect(l.cdnReadsPerIpPerHour).toBe(2000);
    expect(l.aiBudgetMonthlyCents).toBeNull();
    expect(l.aiBudgetPerRunCents).toBeNull();
  });

  it('reads integers from env and ignores blank or invalid values', () => {
    process.env.LIMIT_MAX_PROJECTS = '5';
    process.env.LIMIT_MAX_KEYS = '  ';
    process.env.LIMIT_CDN_READS_PER_IP_PER_HOUR = 'abc';
    process.env.AI_BUDGET_MONTHLY_CENTS = '2500.9';
    process.env.AI_BUDGET_PER_RUN_CENTS = '-1';
    const l = getLimits();
    expect(l.maxProjects).toBe(5);
    expect(l.maxKeys).toBe(UNLIMITED);
    expect(l.cdnReadsPerIpPerHour).toBe(2000);
    expect(l.aiBudgetMonthlyCents).toBe(2500);
    expect(l.aiBudgetPerRunCents).toBeNull();
  });

  it('isUnlimited / withinLimit', () => {
    expect(isUnlimited(-1)).toBe(true);
    expect(isUnlimited(0)).toBe(false);
    expect(withinLimit(10, 5, UNLIMITED)).toBe(true);
    expect(withinLimit(3, 2, 5)).toBe(true);
    expect(withinLimit(4, 2, 5)).toBe(false);
  });

  it('utf8Bytes and countWords', () => {
    expect(utf8Bytes('é')).toBe(2);
    expect(countWords('  hello   world ')).toBe(2);
    expect(countWords('   ')).toBe(0);
  });

  it('limitMessage names the env var and never says upgrade', () => {
    const m = limitMessage('Project', 3, 'LIMIT_MAX_PROJECTS');
    expect(m).toContain('LIMIT_MAX_PROJECTS');
    expect(m).toContain('(3)');
    expect(m.toLowerCase()).not.toContain('upgrade');
  });
});
