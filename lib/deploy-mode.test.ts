import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  isSelfHosted,
  isLocalAuthEnabled,
  defaultPlanId,
  forceProFeatures,
} from './deploy-mode';

const keys = [
  'SELF_HOSTED',
  'LEXISYNC_SELF_HOSTED',
  'DEPLOY_MODE',
  'CDN_STORAGE',
  'LOCAL_AUTH',
  'LOCAL_AUTH_DISABLED',
  'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET',
  'SELF_HOST_DEFAULT_PLAN',
  'DEFAULT_PLAN',
  'FORCE_PRO_FEATURES',
  'FEATURE_PRICING',
  'NEXT_PUBLIC_FEATURE_PRICING',
  'STRIPE_SECRET_KEY',
];

describe('deploy-mode', () => {
  const bak: Record<string, string | undefined> = {};
  beforeEach(() => {
    for (const k of keys) bak[k] = process.env[k];
    for (const k of keys) delete process.env[k];
  });
  afterEach(() => {
    for (const k of keys) {
      if (bak[k] === undefined) delete process.env[k];
      else process.env[k] = bak[k];
    }
  });

  it('detects self-host via flag', () => {
    process.env.SELF_HOSTED = 'true';
    expect(isSelfHosted()).toBe(true);
    expect(defaultPlanId()).toBe('pro');
    expect(forceProFeatures()).toBe(true);
  });

  it('local auth auto when self-host without oauth', () => {
    process.env.SELF_HOSTED = '1';
    expect(isLocalAuthEnabled()).toBe(true);
    process.env.GITHUB_CLIENT_ID = 'x';
    process.env.GITHUB_CLIENT_SECRET = 'y';
    expect(isLocalAuthEnabled()).toBe(false);
    process.env.LOCAL_AUTH = 'true';
    expect(isLocalAuthEnabled()).toBe(true);
  });
});
