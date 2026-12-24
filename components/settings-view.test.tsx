// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

const refresh = vi.fn();
const push = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, refresh }),
}));

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string }) => opts?.defaultValue ?? key,
  }),
}));

vi.mock('@/components/members-panel', () => ({ MembersPanel: () => null }));
vi.mock('@/components/notification-preferences-panel', () => ({
  NotificationPreferencesPanel: () => null,
}));
vi.mock('@/components/totp-panel', () => ({ TotpPanel: () => null }));
vi.mock('@/components/notification-targets-panel', () => ({
  NotificationTargetsPanel: () => null,
}));

vi.mock('@/components/org-api-keys', () => ({
  OrgApiKeys: () => <div data-testid="org-api-keys" />,
}));

import { SettingsView } from './settings-view';

describe('SettingsView org slug editor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('validates invalid slug format client-side without calling fetch', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    render(<SettingsView orgName="Acme" slug="acme" canManageOrg />);

    fireEvent.change(screen.getByTestId('org-slug-input'), {
      target: { value: 'Invalid_Slug' },
    });
    fireEvent.click(screen.getByTestId('org-slug-save'));

    expect(screen.getByTestId('org-slug-error').textContent).toContain(
      'orgSlug.errorInvalidFormat',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('saves a valid slug via PATCH /api/org and refreshes router', async () => {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ slug: 'veiligwerk' }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    render(<SettingsView orgName="VeiligWerk" slug="acme" canManageOrg />);

    fireEvent.change(screen.getByTestId('org-slug-input'), {
      target: { value: 'veiligwerk' },
    });
    fireEvent.click(screen.getByTestId('org-slug-save'));

    await waitFor(() => {
      expect(screen.getByTestId('org-slug-saved')).toBeTruthy();
    });
    expect(fetchMock).toHaveBeenCalledWith('/api/org', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug: 'veiligwerk' }),
    });
    expect(refresh).toHaveBeenCalled();
  });

  it('displays conflict error when server returns 409 slug_taken', async () => {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ code: 'slug_taken' }), { status: 409 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    render(<SettingsView orgName="Acme" slug="acme" canManageOrg />);

    fireEvent.change(screen.getByTestId('org-slug-input'), {
      target: { value: 'taken-org' },
    });
    fireEvent.click(screen.getByTestId('org-slug-save'));

    await waitFor(() => {
      expect(screen.getByTestId('org-slug-error').textContent).toContain('orgSlug.errorTaken');
    });
  });

  it('renders read-only slug when user cannot manage org', () => {
    render(<SettingsView orgName="Acme" slug="acme" canManageOrg={false} />);
    expect(screen.getByTestId('org-slug-readonly').textContent).toBe('acme');
    expect(screen.queryByTestId('org-slug-input')).toBeNull();
  });
});

describe('SettingsView organization API keys section (UI-09)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })),
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('lists API keys under Access directly below Two-factor authentication', () => {
    render(<SettingsView orgName="Acme" slug="acme" canManageOrg />);
    const items = Array.from(screen.getByTestId('settings-nav').querySelectorAll('button')).map(
      (b) => b.getAttribute('data-testid'),
    );
    expect(items).toEqual([
      'settings-nav-general',
      'settings-nav-members',
      'settings-nav-security',
      'settings-nav-api-keys',
      'settings-nav-notifications',
      'settings-nav-danger',
    ]);
    expect(screen.getByTestId('settings-nav-api-keys').textContent).toBe('settingsNav.apiKeys');
    expect(screen.getByTestId('settings-nav-api-keys').querySelector('svg')).toBeTruthy();
  });

  it('opens the API keys manager inside the settings layout from the sidebar', () => {
    render(<SettingsView orgName="Acme" slug="acme" canManageOrg />);
    fireEvent.click(screen.getByTestId('settings-nav-api-keys'));
    expect(push).toHaveBeenCalledWith('/settings?section=api-keys');
    expect(screen.getByTestId('settings-content').getAttribute('data-section')).toBe('api-keys');
    expect(screen.getByTestId('org-api-keys')).toBeTruthy();
    expect(screen.getByTestId('settings-nav-api-keys').getAttribute('aria-current')).toBe('page');
  });

  it('renders the API keys section for ?section=api-keys and for viewers too', () => {
    render(
      <SettingsView orgName="Acme" slug="acme" canManageOrg={false} initialSection="api-keys" />,
    );
    expect(screen.getByTestId('settings-content').getAttribute('data-section')).toBe('api-keys');
    expect(screen.getByTestId('org-api-keys')).toBeTruthy();
  });

  it('links the General card to the API keys section', () => {
    render(<SettingsView orgName="Acme" slug="acme" canManageOrg />);
    expect(screen.getByTestId('org-api-keys-link').getAttribute('href')).toBe(
      '/settings?section=api-keys',
    );
  });
});
