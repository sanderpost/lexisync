import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

function readProjectFile(rel: string): string {
  return readFileSync(join(ROOT, rel), 'utf8');
}

describe('Dark mode core tokens and surfaces (UI-03a)', () => {
  it('defines html.dark CSS tokens and color-scheme: dark in app/globals.css', () => {
    const css = readProjectFile('app/globals.css');
    expect(css).toMatch(/html\.dark\s*\{[\s\S]*color-scheme:\s*dark;/);
    const requiredTokens = [
      '--lx-ink:',
      '--lx-ink-muted:',
      '--lx-canvas:',
      '--lx-surface:',
      '--lx-surface-subtle:',
      '--lx-surface-hover:',
      '--lx-line:',
      '--lx-line-strong:',
      '--lx-accent:',
      '--lx-accent-hover:',
      '--lx-accent-ink:',
      '--lx-accent-soft:',
      '--lx-sidebar:',
    ];
    const darkBlock = css.slice(css.indexOf('html.dark'));
    for (const token of requiredTokens) {
      expect(darkBlock, `missing ${token} in html.dark`).toContain(token);
    }
  });

  it('configures class-based darkMode and lx theme tokens in tailwind.config.js', () => {
    const config = readProjectFile('tailwind.config.js');
    expect(config).toContain("darkMode: 'class'");
    for (const key of [
      "'surface-subtle': 'var(--lx-surface-subtle)'",
      "'surface-hover': 'var(--lx-surface-hover)'",
      "'line-strong': 'var(--lx-line-strong)'",
      "'accent-hover': 'var(--lx-accent-hover)'",
      "'accent-ink': 'var(--lx-accent-ink)'",
      "sidebar: 'var(--lx-sidebar)'",
    ]) {
      expect(config).toContain(key);
    }
  });

  it('uses dark-safe surfaces and backdrops in DashboardShell (no bg-lx-ink or opacity on var tokens)', () => {
    const shell = readProjectFile('components/dashboard-shell.tsx');
    expect(shell).not.toContain('bg-lx-ink text-white');
    expect(shell).not.toContain('bg-lx-ink/50');
    expect(shell).toContain('bg-slate-950/60');
    expect(shell).toMatch(/dark:bg-lx-surface(?![\w/-])/);
    expect(shell).not.toMatch(/dark:bg-lx-surface\/\d+/);
  });

  it('applies dark surface styling to topbar, profile, new-project, and auth pages', () => {
    const darkSurfaceFiles = [
      'components/editor/editor-topbar.tsx',
      'components/editor/project-tabs.tsx',
      'components/command-palette.tsx',
      'components/notification-bell.tsx',
      'components/operations-center.tsx',
      'components/profile-view.tsx',
      'app/projects/new/page.tsx',
      'components/language-multiselect.tsx',
      'components/project-restore-panel.tsx',
      'components/project-backup-panel.tsx',
      'app/login/page.tsx',
      'app/login/magic/page.tsx',
      'app/login/two-factor/page.tsx',
      'app/invite/page.tsx',
      'app/forgot-password/page.tsx',
      'app/reset-password/page.tsx',
    ];
    for (const file of darkSurfaceFiles) {
      const src = readProjectFile(file);
      expect(src, `${file} should define dark:bg-lx-surface`).toContain('dark:bg-lx-surface');
    }
  });
});
