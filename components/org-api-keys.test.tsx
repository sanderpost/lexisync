// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { authResources } from '@/lib/auth-i18n';
import { OrgApiKeys } from './org-api-keys';

const i18n = i18next.createInstance();
await i18n.init({
  lng: 'en',
  fallbackLng: 'en',
  resources: { en: authResources.en, nl: authResources.nl },
  ns: ['auth'],
  defaultNS: 'auth',
  interpolation: { escapeValue: false },
});

const payload = {
  canCreate: true,
  canRotateLegacy: true,
  legacy: {
    createdAt: '2026-01-01T00:00:00.000Z',
    secret: { preview: 'sk_abcd…wxyz', rotateRecommended: true },
    public: { preview: null, rotateRecommended: true },
  },
  availableScopes: ['read', 'source:write', 'translation:write', 'publish', 'mcp'],
  credentials: [
    {
      id: 'old',
      name: 'Before creators',
      scopes: ['read'],
      revokedAt: null,
      lastUsedAt: null,
      createdAt: '2026-02-01T00:00:00.000Z',
      keyPreview: 'sk_old1…old2',
      projectName: null,
      creator: null,
      rotateRecommended: true,
      canRotate: true,
      canRevoke: true,
    },
    {
      id: 'mine',
      name: 'CI key',
      scopes: ['read', 'publish'],
      revokedAt: null,
      lastUsedAt: '2026-03-01T00:00:00.000Z',
      createdAt: '2026-02-02T00:00:00.000Z',
      keyPreview: 'sk_new1…new2',
      projectName: 'Demo',
      creator: { id: 'u1', name: 'Ada', email: 'ada@x.nl' },
      rotateRecommended: false,
      canRotate: true,
      canRevoke: true,
    },
  ],
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  vi.restoreAllMocks();
});

function renderKeys() {
  return render(
    <I18nextProvider i18n={i18n}>
      <OrgApiKeys />
    </I18nextProvider>,
  );
}

async function expectNoSeriousAxe(container: HTMLElement) {
  const results = await axe.run(container);
  const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => v.id + ': ' + v.help)).toEqual([]);
}

describe('OrgApiKeys', () => {
  it('lists keys, flags a missing creator, and shows a secret only once', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method || 'GET';
      if (method === 'GET') return json(payload);
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (method === 'POST' && !body.action) {
        return json({
          id: 'created',
          name: body.name,
          scopes: body.scopes,
          key: 'sk_' + 'a'.repeat(32),
        });
      }
      if (method === 'POST' && body.action === 'rotate' && body.id === 'mine') {
        return json({ id: 'rotated', key: 'sk_' + 'b'.repeat(32), rotatedFrom: 'mine' });
      }
      if (method === 'DELETE') return json({ ok: true, revoked: true });
      return json({ error: 'no', code: 'generic' }, 400);
    });
    vi.stubGlobal('fetch', fetchMock);

    const { container } = renderKeys();
    expect((await screen.findByTestId('legacy-key-secret')).textContent).toContain(
      'Rotating it is recommended',
    );
    const orphan = screen
      .getAllByTestId('api-key-row')
      .find((row) => row.textContent?.includes('Before creators'));
    expect(orphan?.textContent).toContain('Rotating it is recommended');
    const mine = screen.getByRole('row', { name: /CI key/ });
    expect(mine.textContent).toContain('Ada');
    expect(mine.textContent).toContain('ada@x.nl');
    expect(mine.textContent).toContain('Demo');
    expect(mine.textContent).not.toContain('Rotating it is recommended');
    await expectNoSeriousAxe(container);

    fireEvent.click(screen.getByTestId('create-key-button'));
    fireEvent.change(screen.getByTestId('key-name'), { target: { value: 'From the test' } });
    fireEvent.click(screen.getByTestId('create-key-submit'));
    const secret = await screen.findByTestId('api-key-secret');
    expect((secret as HTMLInputElement).value).toBe('sk_' + 'a'.repeat(32));
    await expectNoSeriousAxe(container);
    fireEvent.click(screen.getByTestId('secret-done'));
    await waitFor(() => expect(screen.queryByTestId('api-key-secret')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Rotate CI key' }));
    fireEvent.click(screen.getByTestId('rotate-confirm'));
    expect(((await screen.findByTestId('api-key-secret')) as HTMLInputElement).value).toBe(
      'sk_' + 'b'.repeat(32),
    );
    fireEvent.click(screen.getByTestId('secret-done'));

    fireEvent.click(screen.getByRole('button', { name: 'Revoke CI key' }));
    fireEvent.click(screen.getByTestId('revoke-confirm'));
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some((c) => (c[1] as RequestInit | undefined)?.method === 'DELETE'),
      ).toBe(true),
    );
  });

  it('hides create, rotate and revoke when the member may only read', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        json({
          ...payload,
          canCreate: false,
          canRotateLegacy: false,
          credentials: payload.credentials.map((c) => ({
            ...c,
            canRotate: false,
            canRevoke: false,
          })),
        }),
      ),
    );
    renderKeys();
    expect(await screen.findByTestId('org-api-keys-table')).toBeTruthy();
    expect(screen.queryByTestId('create-key-button')).toBeNull();
    expect(screen.queryByTestId('rotate-key')).toBeNull();
    expect(screen.queryByTestId('revoke-key')).toBeNull();
    expect(screen.queryByTestId('rotate-legacy')).toBeNull();
    expect(screen.getByTestId('legacy-key-secret').textContent).toContain('Ask an owner');
  });

  it('tells a viewer they cannot manage keys', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ error: 'Forbidden', code: 'forbidden' }, 403)),
    );
    renderKeys();
    expect((await screen.findByRole('alert')).textContent).toContain(
      'You cannot manage API keys for this organization.',
    );
    expect(screen.queryByTestId('create-key-button')).toBeNull();
  });
});
