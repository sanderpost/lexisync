import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { isSelfHosted, isLocalAuthEnabled, isPasswordLoginDisabled } from './deploy-mode';

const keys = [
  'SELF_HOSTED',
  'LEXISYNC_SELF_HOSTED',
  'DEPLOY_MODE',
  'CDN_STORAGE',
  'LOCAL_AUTH',
  'LOCAL_AUTH_DISABLED',
  'PASSWORD_LOGIN_DISABLED',
  'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET',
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

  it('password login stays available unless PASSWORD_LOGIN_DISABLED is set', () => {
    expect(isPasswordLoginDisabled()).toBe(false);
    process.env.SELF_HOSTED = '1';
    process.env.PASSWORD_LOGIN_DISABLED = 'false';
    expect(isPasswordLoginDisabled()).toBe(false);
    expect(isLocalAuthEnabled()).toBe(true);
    process.env.PASSWORD_LOGIN_DISABLED = 'true';
    expect(isPasswordLoginDisabled()).toBe(true);
    expect(isLocalAuthEnabled()).toBe(true);
  });
});
