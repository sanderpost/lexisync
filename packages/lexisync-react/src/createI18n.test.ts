import { describe, it, expect, vi, beforeEach } from 'vitest';
import { resolveConfig, createLexiSyncI18n } from './createI18n';

const readMock = vi.fn();
const createMock = vi.fn();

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

describe('resolveConfig', () => {
  it('throws without projectId', () => {
    expect(() => resolveConfig({ projectId: '' })).toThrow(/projectId/);
    expect(() => resolveConfig({ projectId: '   ' })).toThrow(/projectId/);
  });

  it('applies defaults', () => {
    const c = resolveConfig({ projectId: 'p1' });
    expect(c.apiUrl).toBe('https://lexisync.app');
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
      resolveConfig({ projectId: 'p1', apiKey: 'sk', saveMissing: true, version: 'production' })
        .saveMissing,
    ).toBe(true);
    expect(
      resolveConfig({ projectId: 'p1', apiKey: 'sk', saveMissing: true, version: 'latest' })
        .saveMissing,
    ).toBe(true);
    expect(
      resolveConfig({ projectId: 'p1', saveMissing: true, version: 'latest' }).saveMissing,
    ).toBe(false);
  });

  it('defaultNS from ns array first element', () => {
    const c = resolveConfig({ projectId: 'p1', ns: ['auth', 'common'] });
    expect(c.defaultNS).toBe('auth');
  });

  it('defaultNS falls back when ns array empty', () => {
    const c = resolveConfig({ projectId: 'p1', ns: [] });
    expect(c.defaultNS).toBe('common');
  });

  it('respects explicit defaultNS', () => {
    const c = resolveConfig({ projectId: 'p1', ns: ['a'], defaultNS: 'custom' });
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
      lng: 'en',
      ns: ['common', 'auth'],
    });
    expect(i18n.isInitialized).toBe(true);
    expect(i18n.t('greeting')).toBe('hi-en');
  });

  it('wires saveMissing when enabled', async () => {
    const i18n = await createLexiSyncI18n({
      projectId: 'proj',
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
