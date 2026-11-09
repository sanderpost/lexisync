// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import React from 'react';
import axe from 'axe-core';

vi.mock('next/navigation', () => ({
  usePathname: () => '/dashboard',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, onClick, ...rest }: any) => (
    <a href={href} onClick={onClick} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: any) => (opts?.defaultValue ? opts.defaultValue : key),
  }),
}));
vi.mock('@/lib/features', () => ({ usePricingEnabled: () => false }));
vi.mock('@/components/i18n-provider', () => ({
  LanguageSwitcher: () => <button type="button">LanguageSwitcher</button>,
}));
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 50,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, i) => ({ index: i, start: i * 50, size: 50, key: i })),
  }),
}));

import { DashboardShell } from './dashboard-shell';
import { EditorGrid } from './editor/editor-grid';
import { ReadinessBadge } from './status/readiness-badge';
import { SettingsView } from './settings-view';
import { ProjectSettingsView } from './project-settings-view';
import { ProjectQualityPanel } from './project-quality-panel';
import { ProjectWebhooksPanel } from './project-webhooks-panel';
import { EmptyState } from './empty-state';

async function runAxe(container: HTMLElement) {
  const results = await axe.run(container);
  return results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
}

describe('a11y smoke', () => {
  it('DashboardShell has no critical/serious axe violations', async () => {
    const { container } = render(
      <DashboardShell orgName="Acme" plan="Free">
        {null}
      </DashboardShell>,
    );
    const violations = await runAxe(container);
    expect(violations).toEqual([]);
  });

  it('EditorGrid has no critical/serious axe violations', async () => {
    const rows = [{ id: 'k1', identifier: 'hello.world', translations: { en: 'Hello' } }];
    const { container } = render(
      <EditorGrid rows={rows} visibleLangs={['en']} refLang="en" density="comfortable" />,
    );
    const violations = await runAxe(container);
    expect(violations).toEqual([]);
  });
});

describe('a11y smoke status', () => {
  it('ReadinessBadge has no critical/serious axe violations', async () => {
    const { container } = render(<ReadinessBadge status="warn" label="Needs attention" />);
    const results = await axe.run(container);
    const violations = results.violations.filter(
      (v) => v.impact === 'critical' || v.impact === 'serious',
    );
    expect(violations).toEqual([]);
  });
});

describe('a11y smoke settings', () => {
  it('SettingsView has no critical/serious axe violations', async () => {
    const { container } = render(
      <SettingsView orgName="Acme" slug="acme" plan="Free" />,
    );
    const violations = await runAxe(container);
    expect(violations).toEqual([]);
  });

  it('ProjectSettingsView has no critical/serious axe violations', async () => {
    const { container } = render(
      <ProjectSettingsView projectId="p1" projectName="Demo" referenceLng="en" languageCount={3} />,
    );
    const violations = await runAxe(container);
    expect(violations).toEqual([]);
  });

  it('ProjectQualityPanel has no critical/serious axe violations', async () => {
    const { container } = render(
      <ProjectQualityPanel projectId="p1" languages={['en', 'de']} />,
    );
    const violations = await runAxe(container);
    expect(violations).toEqual([]);
  });

  it('ProjectWebhooksPanel has no critical/serious axe violations', async () => {
    const { container } = render(<ProjectWebhooksPanel projectId="p1" />);
    const violations = await runAxe(container);
    expect(violations).toEqual([]);
  });
});

describe('a11y smoke empty state', () => {
  it('EmptyState (no-data) has no critical/serious axe violations', async () => {
    const { container } = render(<EmptyState variant="no-data" />);
    const violations = await runAxe(container);
    expect(violations).toEqual([]);
  });

  it('EmptyState (no-results) has no critical/serious axe violations', async () => {
    const { container } = render(<EmptyState variant="no-results" />);
    const violations = await runAxe(container);
    expect(violations).toEqual([]);
  });

  it('EmptyState (filtered-empty) has no critical/serious axe violations', async () => {
    const { container } = render(<EmptyState variant="filtered-empty" />);
    const violations = await runAxe(container);
    expect(violations).toEqual([]);
  });
});
