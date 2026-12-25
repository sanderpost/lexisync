import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

function readProjectFile(rel: string): string {
  return readFileSync(join(ROOT, rel), 'utf8');
}

function walkTsx(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const rel = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkTsx(rel));
    } else if (entry.name.endsWith('.tsx') && !entry.name.endsWith('.test.tsx')) {
      out.push(rel);
    }
  }
  return out;
}

describe('Dark mode project tabs, org settings, and platform admin (UI-03c)', () => {
  it('never uses bg-lx-ink anywhere in app/ or components/', () => {
    const files = [...walkTsx('app'), ...walkTsx('components')];
    for (const file of files) {
      const src = readProjectFile(file);
      expect(src, `${file} must not use bg-lx-ink`).not.toMatch(/\bbg-lx-ink\b/);
    }
  });

  it('pairs every standalone bg-white surface in app/ and components/ with a dark: background', () => {
    const files = [...walkTsx('app'), ...walkTsx('components')];
    for (const file of files) {
      const lines = readProjectFile(file).split('\n');
      lines.forEach((line, idx) => {
        if (/(?<![\w:-])bg-white(?:\/\d+)?(?![\w/-])/.test(line)) {
          expect(line, `${file}:${idx + 1} has unpaired bg-white`).toContain('dark:bg-');
        }
      });
    }
  });

  it('pairs opacity-modified light surfaces (bg-white/NN, bg-slate-50/NN, bg-gray-50/NN) with a dark: background', () => {
    const files = [...walkTsx('app'), ...walkTsx('components')];
    for (const file of files) {
      const lines = readProjectFile(file).split('\n');
      lines.forEach((line, idx) => {
        if (/(?<![\w:-])bg-(?:white|slate-50|gray-50)\/\d+(?![\w/-])/.test(line)) {
          expect(
            line,
            file + ':' + (idx + 1) + ' has opacity-modified light bg without dark:bg-',
          ).toMatch(/dark:bg-/);
        }
      });
    }
  });

  it('never applies an opacity modifier to var()-based lx surface/line tokens (Tailwind emits no CSS for them)', () => {
    const files = [...walkTsx('app'), ...walkTsx('components')];
    for (const file of files) {
      const src = readProjectFile(file);
      expect(src, file + ' uses lx-surface*/lx-line* with an opacity modifier').not.toMatch(
        /\blx-(?:surface(?:-subtle|-hover)?|line(?:-strong)?)\/\d+/,
      );
    }
  });

  it('gives the dashboard topbar an opaque dark surface and lx-line border', () => {
    const src = readProjectFile('components/dashboard-shell.tsx');
    const header = src.match(/<header\s+className="([^"]+)"/);
    expect(header?.[1]).toContain('dark:bg-lx-surface');
    expect(header?.[1]).toMatch(/\bborder-lx-line\b/);
  });

  it('opens the external Docs nav link in a new tab everywhere (UI-05)', () => {
    const src = readProjectFile('components/dashboard-shell.tsx');
    expect(src).toMatch(
      /href=\{docsSiteUrl\(\)\}[\s\S]{0,120}target="_blank"[\s\S]{0,80}rel="noopener noreferrer"/,
    );
  });

  it('applies dark-mode styling across project tabs, org settings, and platform admin', () => {
    const panelFiles = [
      'components/project-quality-panel.tsx',
      'components/project-intelligence-panel.tsx',
      'components/project-releases-panel.tsx',
      'components/project-overview-dashboard.tsx',
      'components/project-variants-workspace.tsx',
      'components/project-cdn-panel.tsx',
      'components/project-settings-view.tsx',
      'components/project-webhooks-panel.tsx',
      'components/import-panel.tsx',
      'components/export-panel.tsx',
      'components/tm-glossary-panel.tsx',
      'components/my-tasks.tsx',
      'components/settings-view.tsx',
      'components/members-panel.tsx',
      'components/org-api-keys.tsx',
      'components/api-keys-manager.tsx',
      'components/notification-preferences-panel.tsx',
      'components/notification-targets-panel.tsx',
      'components/totp-panel.tsx',
      'components/admin-panel.tsx',
    ];
    for (const file of panelFiles) {
      const src = readProjectFile(file);
      expect(src, `${file} should include dark: classes`).toContain('dark:');
    }
  });

  it('defines a zero-specificity dark-mode fallback for native form controls in app/globals.css', () => {
    const css = readProjectFile('app/globals.css');
    expect(css).toContain(':where(html.dark)');
    expect(css).toContain('background-color: var(--lx-surface-subtle);');
  });
});
