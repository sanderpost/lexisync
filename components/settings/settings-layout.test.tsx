// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

const push = vi.fn();
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh }) }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: any) => (opts?.defaultValue ? opts.defaultValue : key),
  }),
}));
vi.mock('@/components/members-panel', () => ({
  MembersPanel: () => <div data-testid="members-panel" />,
}));
vi.mock('@/components/totp-panel', () => ({ TotpPanel: () => <div data-testid="totp-panel" /> }));
vi.mock('@/components/notification-preferences-panel', () => ({
  NotificationPreferencesPanel: () => <div data-testid="prefs-panel" />,
}));
vi.mock('@/components/notification-targets-panel', () => ({
  NotificationTargetsPanel: () => <div data-testid="targets-panel" />,
}));
vi.mock('@/components/api-keys-manager', () => ({
  ApiKeysManager: () => <div data-testid="api-keys-manager" />,
}));
vi.mock('@/components/project-webhooks-panel', () => ({
  ProjectWebhooksPanel: () => <div data-testid="webhooks-panel" />,
}));
vi.mock('@/components/project-backup-panel', () => ({
  ProjectBackupPanel: () => <div data-testid="backup-panel" />,
}));
vi.mock('@/components/editor/project-tabs', () => ({ ProjectTabHeader: () => <div /> }));

import { SettingsLayout, resolveSettingsSection, type SettingsSectionDef } from './settings-layout';
import { SettingsView } from '@/components/settings-view';
import { ProjectSettingsView } from '@/components/project-settings-view';

afterEach(() => {
  cleanup();
  push.mockClear();
});

const defs: SettingsSectionDef[] = [
  { key: 'general', label: 'General', icon: null },
  { key: 'members', label: 'Members', icon: null, group: 'Access' },
  { key: 'security', label: 'Security', icon: null, group: 'Access' },
];

describe('resolveSettingsSection', () => {
  it('keeps a known key and falls back to the first section', () => {
    expect(resolveSettingsSection('members', defs)).toBe('members');
    expect(resolveSettingsSection('nope', defs)).toBe('general');
    expect(resolveSettingsSection(undefined, defs)).toBe('general');
  });
});

describe('SettingsLayout', () => {
  it('renders grouped nav, marks the active item and shows its title', () => {
    const onSelect = vi.fn();
    render(
      <SettingsLayout
        title="Settings"
        titleId="t"
        navLabel="Nav"
        mobileLabel="Section"
        sections={defs}
        active="members"
        onSelect={onSelect}
      >
        <p>body</p>
      </SettingsLayout>,
    );
    expect(screen.getByText('Access')).toBeTruthy();
    expect(screen.getByTestId('settings-nav-members').getAttribute('aria-current')).toBe('page');
    expect(screen.getByTestId('settings-nav-general').getAttribute('aria-current')).toBeNull();
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Members');
    fireEvent.click(screen.getByTestId('settings-nav-security'));
    expect(onSelect).toHaveBeenCalledWith('security');
  });

  it('mobile select switches sections', () => {
    const onSelect = vi.fn();
    render(
      <SettingsLayout
        title="Settings"
        titleId="t"
        navLabel="Nav"
        mobileLabel="Section"
        sections={defs}
        active="general"
        onSelect={onSelect}
      >
        <p>body</p>
      </SettingsLayout>,
    );
    const select = screen.getByTestId('settings-section-select') as HTMLSelectElement;
    expect(select.value).toBe('general');
    fireEvent.change(select, { target: { value: 'security' } });
    expect(onSelect).toHaveBeenCalledWith('security');
  });
});

describe('Org Settings sections', () => {
  it('defaults to General and shows only that section', () => {
    render(<SettingsView orgName="Acme" slug="acme" />);
    expect(screen.getByTestId('settings-content').getAttribute('data-section')).toBe('general');
    expect(screen.queryByTestId('members-panel')).toBeNull();
    expect(screen.queryByTestId('totp-panel')).toBeNull();
  });

  it('deep links with ?section= and falls back on unknown keys', () => {
    render(<SettingsView orgName="Acme" slug="acme" initialSection="members" />);
    expect(screen.getByTestId('members-panel')).toBeTruthy();
    cleanup();
    render(<SettingsView orgName="Acme" slug="acme" initialSection="bogus" />);
    expect(screen.getByTestId('settings-content').getAttribute('data-section')).toBe('general');
  });

  it('switching pushes ?section= and renders the new section', () => {
    render(<SettingsView orgName="Acme" slug="acme" />);
    act(() => {
      fireEvent.click(screen.getByTestId('settings-nav-notifications'));
    });
    expect(push).toHaveBeenCalledWith('/settings?section=notifications');
    expect(screen.getByTestId('prefs-panel')).toBeTruthy();
    expect(screen.getByTestId('targets-panel')).toBeTruthy();
    act(() => {
      fireEvent.click(screen.getByTestId('settings-nav-security'));
    });
    expect(screen.getByTestId('totp-panel')).toBeTruthy();
  });
});

describe('Project Settings sections', () => {
  const props = {
    projectId: 'p1',
    projectName: 'My App',
    referenceLng: 'en',
    languageCount: 1,
    languages: [{ code: 'en', name: 'English', isSource: true }],
  };

  it('defaults to General', () => {
    render(<ProjectSettingsView {...props} />);
    expect(screen.getByTestId('settings-content').getAttribute('data-section')).toBe('general');
    expect(screen.queryByTestId('manage-languages-card')).toBeNull();
    expect(screen.queryByTestId('danger-zone')).toBeNull();
  });

  it('deep links to languages and switches to API keys', () => {
    render(<ProjectSettingsView {...props} initialSection="languages" />);
    expect(screen.getByTestId('manage-languages-card')).toBeTruthy();
    act(() => {
      fireEvent.click(screen.getByTestId('settings-nav-api-keys'));
    });
    expect(push).toHaveBeenCalledWith('/projects/p1/settings?section=api-keys');
    expect(screen.getByTestId('api-keys-manager')).toBeTruthy();
    expect(screen.queryByTestId('manage-languages-card')).toBeNull();
  });

  it('hides the backup section without project.manage', () => {
    render(<ProjectSettingsView {...props} initialSection="backup" />);
    expect(screen.queryByTestId('settings-nav-backup')).toBeNull();
    expect(screen.queryByTestId('backup-panel')).toBeNull();
    expect(screen.getByTestId('settings-content').getAttribute('data-section')).toBe('general');
    cleanup();
    render(<ProjectSettingsView {...props} canManageProject initialSection="backup" />);
    expect(screen.getByTestId('backup-panel')).toBeTruthy();
  });

  it('danger zone section keeps the delete control', () => {
    render(<ProjectSettingsView {...props} initialSection="danger" />);
    expect(screen.getByTestId('danger-zone-card')).toBeTruthy();
  });
});
