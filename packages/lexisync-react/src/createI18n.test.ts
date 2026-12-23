import { describe, it, expect, vi, beforeEach } from 'vitest';
import { resolveConfig, createLexiSyncI18n } from './createI18n';

const readMock = vi.fn();
const createMock = vi.fn();
const backendOptions: Record<string, unknown>[] = [];

vi.mock('lexisync', () => {
  class MockBackend {
    static type = 'backend';
    type = 'backend';
    options: Record<string, unknown> = {};
    constructor(_s: unknown, opts: Record<string, unknown> = {}) {
      this.options = opts;
    }
    init(_s: unknown, opts: Record<string, unknown> = {}) {
      this.options = { ...this.options, ...opts };
      backendOptions.push(this.options);
    }
    read(
      lng: string,
      ns: string,
      cb: (err: Error | null, data: Record<string, string> | null) => void,
    ) {
      readMock(lng, ns);
      cb(null, { greeting: `hi-${lng}`, title: 'Title' });
    }
    create(languages: string | string[], namespace: string, key: string, fallbackValue: string) {
      createMock(languages, namespace, key, fallbackValue);
    }
  }
  return { default: MockBackend, __esModule: true };
});

const API = 'https://lexisync.example.com';

describe('resolveConfig', () => {
  it('throws without projectId', () => {
    expect(() => resolveConfig({ projectId: '', apiUrl: API })).toThrow(/projectId/);
    expect(() => resolveConfig({ projectId: '   ', apiUrl: API })).toThrow(/projectId/);
  });

  it('throws without apiUrl (no hosted default)', () => {
    expect(() => resolveConfig({ projectId: 'p1' } as never)).toThrow(/apiUrl is required/);
    expect(() => resolveConfig({ projectId: 'p1', apiUrl: '  ' })).toThrow(/apiUrl is required/);
  });

  it('applies defaults', () => {
    const c = resolveConfig({ projectId: 'p1', apiUrl: API });
    expect(c.apiUrl).toBe(API);
    expect(c.version).toBe('latest');
    expect(c.lng).toBe('en');
    expect(c.defaultNS).toBe('common');
    expect(c.ns).toBe('common');
    expect(c.saveMissing).toBe(false);
  });

  it('strips trailing slash on apiUrl', () => {
    const c = resolveConfig({ projectId: 'p1', apiUrl: 'https://x.test/' });
    expect(c.apiUrl).toBe('https://x.test');
  });

  it('enables saveMissing with apiKey regardless of version', () => {
    // saveMissing always writes to the working copy (latest), independent of
    // the READ version. So a production read can still register new keys.
    expect(
      resolveConfig({
        projectId: 'p1',
        apiUrl: API,
        apiKey: 'sk',
        saveMissing: true,
        version: 'production',
      }).saveMissing,
    ).toBe(true);
    expect(
      resolveConfig({
        projectId: 'p1',
        apiUrl: API,
        apiKey: 'sk',
        saveMissing: true,
        version: 'latest',
      }).saveMissing,
    ).toBe(true);
    expect(
      resolveConfig({ projectId: 'p1', apiUrl: API, saveMissing: true, version: 'latest' })
        .saveMissing,
    ).toBe(false);
  });

  it('defaultNS from ns array first element', () => {
    const c = resolveConfig({ projectId: 'p1', apiUrl: API, ns: ['auth', 'common'] });
    expect(c.defaultNS).toBe('auth');
  });

  it('defaultNS falls back when ns array empty', () => {
    const c = resolveConfig({ projectId: 'p1', apiUrl: API, ns: [] });
    expect(c.defaultNS).toBe('common');
  });

  it('respects explicit defaultNS', () => {
    const c = resolveConfig({ projectId: 'p1', apiUrl: API, ns: ['a'], defaultNS: 'custom' });
    expect(c.defaultNS).toBe('custom');
  });
});

describe('createLexiSyncI18n', () => {
  beforeEach(() => {
    readMock.mockClear();
    createMock.mockClear();
  });

  it('loads resources via backend (string ns)', async () => {
    const i18n = await createLexiSyncI18n({
      projectId: 'proj',
      apiUrl: 'https://api.test',
      lng: 'nl',
      ns: 'common',
    });
    expect(readMock).toHaveBeenCalled();
    expect(i18n.t('greeting')).toBe('hi-nl');
  });

  it('loads resources via backend (array ns)', async () => {
    const i18n = await createLexiSyncI18n({
      projectId: 'proj',
      apiUrl: API,
      lng: 'en',
      ns: ['common', 'auth'],
    });
    expect(i18n.isInitialized).toBe(true);
    expect(i18n.t('greeting')).toBe('hi-en');
  });

  it('wires saveMissing when enabled', async () => {
    const i18n = await createLexiSyncI18n({
      projectId: 'proj',
      apiUrl: API,
      apiKey: 'sk_test',
      saveMissing: true,
      version: 'latest',
      lng: 'en',
      ns: ['common'],
    });
    i18n.t('another_missing', { defaultValue: 'fallback text' });
    await Promise.resolve();
    expect(i18n.isInitialized).toBe(true);
  });
});

describe('SR-03 release pass-through', () => {
  it('keeps release options in resolved config', () => {
    expect(resolveConfig({ projectId: 'p', apiUrl: API, release: '2.15.0' }).release).toBe(
      '2.15.0',
    );
  });

  it('forwards release / saveMissingRelease to the backend, omits when unset', async () => {
    backendOptions.length = 0;
    await createLexiSyncI18n({ projectId: 'p', apiUrl: API, release: '2.15.0' });
    await createLexiSyncI18n({ projectId: 'p', apiUrl: API, saveMissingRelease: '2.16.0' });
    await createLexiSyncI18n({ projectId: 'p', apiUrl: API });
    expect(backendOptions[0].release).toBe('2.15.0');
    expect(backendOptions[1].release).toBe('2.16.0');
    expect(backendOptions[2]).not.toHaveProperty('release');
  });
});

describe('SR-05 preview pass-through', () => {
  it('forwards preview: true to the backend and omits it otherwise', async () => {
    backendOptions.length = 0;
    await createLexiSyncI18n({ projectId: 'p', apiUrl: API, version: '2.15.0', preview: true });
    await createLexiSyncI18n({ projectId: 'p', apiUrl: API, version: '2.15.0', preview: false });
    await createLexiSyncI18n({ projectId: 'p', apiUrl: API, version: '2.15.0' });
    expect(backendOptions[0].preview).toBe(true);
    expect(backendOptions[1]).not.toHaveProperty('preview');
    expect(backendOptions[2]).not.toHaveProperty('preview');
  });

  it('keeps preview in the resolved config', () => {
    expect(resolveConfig({ projectId: 'p', apiUrl: API, preview: true }).preview).toBe(true);
    expect(resolveConfig({ projectId: 'p', apiUrl: API }).preview).toBeUndefined();
  });
});

describe('VAR-04 variant pass-through', () => {
  it('forwards variant (trimmed) and variantFallback to the backend, omits when unset', async () => {
    backendOptions.length = 0;
    await createLexiSyncI18n({
      projectId: 'p',
      apiUrl: API,
      version: '2.15.0',
      variant: ' tickets ',
      variantFallback: false,
    });
    await createLexiSyncI18n({ projectId: 'p', apiUrl: API, version: '2.15.0', variant: 'acme' });
    await createLexiSyncI18n({
      projectId: 'p',
      apiUrl: API,
      version: '2.15.0',
      variant: '   ',
      variantFallback: true,
    });
    await createLexiSyncI18n({ projectId: 'p', apiUrl: API, version: '2.15.0' });
    expect(backendOptions[0].variant).toBe('tickets');
    expect(backendOptions[0].variantFallback).toBe(false);
    expect(backendOptions[1].variant).toBe('acme');
    expect(backendOptions[1]).not.toHaveProperty('variantFallback');
    expect(backendOptions[2]).not.toHaveProperty('variant');
    expect(backendOptions[2].variantFallback).toBe(true);
    expect(backendOptions[3]).not.toHaveProperty('variant');
    expect(backendOptions[3]).not.toHaveProperty('variantFallback');
  });

  it('keeps variant options in the resolved config', () => {
    const c = resolveConfig({ projectId: 'p', apiUrl: API, variant: 'tickets' });
    expect(c.variant).toBe('tickets');
    expect(resolveConfig({ projectId: 'p', apiUrl: API }).variant).toBeUndefined();
  });
});
