import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { createElement } from 'react';
import i18next from 'i18next';
import { LexiSyncProvider, useLexiSync, useT } from './provider';

vi.mock('./createI18n', async () => {
  const actual = await vi.importActual<typeof import('./createI18n')>('./createI18n');
  return {
    ...actual,
    createLexiSyncI18n: vi.fn(async (cfg: { projectId: string; lng?: string }) => {
      const instance = i18next.createInstance();
      await instance.init({
        lng: cfg.lng || 'en',
        resources: {
          en: { common: { hello: 'Hello', world: 'World' } },
          nl: { common: { hello: 'Hallo', world: 'Wereld' } },
        },
        ns: ['common'],
        defaultNS: 'common',
      });
      return instance;
    }),
  };
});

function Probe() {
  const { t, status, changeLanguage, reload, config } = useLexiSync();
  return createElement(
    'div',
    null,
    createElement('span', { 'data-testid': 'status' }, status),
    createElement('span', { 'data-testid': 'hello' }, t('hello')),
    createElement('span', { 'data-testid': 'version' }, config.version),
    createElement(
      'button',
      {
        type: 'button',
        onClick: () => {
          void changeLanguage('nl');
        },
      },
      'nl',
    ),
    createElement(
      'button',
      {
        type: 'button',
        onClick: () => {
          void reload();
        },
      },
      'reload',
    ),
  );
}

function TOnly() {
  const t = useT();
  return createElement('span', { 'data-testid': 't-only' }, t('world'));
}

describe('LexiSyncProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('throws useLexiSync outside provider', () => {
    expect(() => render(createElement(Probe))).toThrow(/useLexiSync must be used within/);
  });

  it('renders children immediately while loading, then ready', async () => {
    render(
      createElement(LexiSyncProvider, { projectId: 'p1', version: 'latest' }, createElement(Probe)),
    );
    // No blank "Loading translations…" gate — shell is visible with status=loading
    expect(screen.getByTestId('status').textContent).toBe('loading');
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('ready'));
    expect(screen.getByTestId('hello').textContent).toBe('Hello');
    expect(screen.getByTestId('version').textContent).toBe('latest');
  });

  it('suspense=true keeps legacy loading gate', () => {
    render(
      createElement(LexiSyncProvider, { projectId: 'p1', suspense: true }, createElement(Probe)),
    );
    expect(screen.getByRole('status').textContent).toMatch(/Loading translations/i);
  });

  it('useT returns translations', async () => {
    render(createElement(LexiSyncProvider, { projectId: 'p1' }, createElement(TOnly)));
    await waitFor(() => expect(screen.getByTestId('t-only').textContent).toBe('World'));
  });

  it('changeLanguage updates strings', async () => {
    render(createElement(LexiSyncProvider, { projectId: 'p1', lng: 'en' }, createElement(Probe)));
    await waitFor(() => expect(screen.getByTestId('hello').textContent).toBe('Hello'));
    await act(async () => {
      screen.getByText('nl').click();
    });
    await waitFor(() => expect(screen.getByTestId('hello').textContent).toBe('Hallo'));
  });

  it('reload works', async () => {
    render(createElement(LexiSyncProvider, { projectId: 'p1' }, createElement(Probe)));
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('ready'));
    await act(async () => {
      screen.getByText('reload').click();
    });
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('ready'));
  });

  it('accepts external i18n instance', async () => {
    const external = i18next.createInstance();
    await external.init({
      lng: 'en',
      resources: { en: { common: { hello: 'External' } } },
      ns: ['common'],
      defaultNS: 'common',
    });
    render(
      createElement(LexiSyncProvider, { projectId: 'p1', i18n: external }, createElement(Probe)),
    );
    await waitFor(() => expect(screen.getByTestId('hello').textContent).toBe('External'));
  });

  it('reload with external i18n calls reloadResources', async () => {
    const external = i18next.createInstance();
    await external.init({
      lng: 'en',
      resources: { en: { common: { hello: 'Ext' } } },
      ns: ['common'],
      defaultNS: 'common',
    });
    const spy = vi.spyOn(external, 'reloadResources').mockResolvedValue(external as never);
    render(
      createElement(LexiSyncProvider, { projectId: 'p1', i18n: external }, createElement(Probe)),
    );
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('ready'));
    await act(async () => {
      screen.getByText('reload').click();
    });
    expect(spy).toHaveBeenCalled();
  });

  it('surfaces error status when create fails with Error', async () => {
    const { createLexiSyncI18n } = await import('./createI18n');
    vi.mocked(createLexiSyncI18n).mockRejectedValueOnce(new Error('boom'));

    function ErrProbe() {
      const { status, error, t, changeLanguage } = useLexiSync();
      return createElement(
        'div',
        null,
        createElement('span', { 'data-testid': 'status' }, status),
        createElement('span', { 'data-testid': 'err' }, error?.message || ''),
        createElement('span', { 'data-testid': 't' }, t('x')),
        createElement(
          'button',
          {
            type: 'button',
            onClick: () => {
              void changeLanguage('de');
            },
          },
          'de',
        ),
      );
    }

    render(createElement(LexiSyncProvider, { projectId: 'p1' }, createElement(ErrProbe)));
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('error'));
    expect(screen.getByTestId('err').textContent).toBe('boom');
    expect(screen.getByTestId('t').textContent).toBe('x');
    await act(async () => {
      screen.getByText('de').click();
    });
    expect(screen.getByTestId('status').textContent).toBe('error');
  });

  it('surfaces error when create fails with non-Error', async () => {
    const { createLexiSyncI18n } = await import('./createI18n');
    vi.mocked(createLexiSyncI18n).mockRejectedValueOnce('string-fail');

    function ErrProbe() {
      const { status, error } = useLexiSync();
      return createElement(
        'div',
        null,
        createElement('span', { 'data-testid': 'status' }, status),
        createElement('span', { 'data-testid': 'err' }, error?.message || ''),
      );
    }

    render(createElement(LexiSyncProvider, { projectId: 'p1' }, createElement(ErrProbe)));
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('error'));
    expect(screen.getByTestId('err').textContent).toBe('string-fail');
  });
});
