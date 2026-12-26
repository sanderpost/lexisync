import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

function readProjectFile(rel: string): string {
  return readFileSync(join(ROOT, rel), 'utf8');
}

describe('Dark mode translation editor surfaces (UI-03b)', () => {
  it('never uses bg-lx-ink in editor components', () => {
    const dir = join(ROOT, 'components/editor');
    const files = readdirSync(dir).filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx'));
    for (const file of files) {
      const src = readProjectFile(`components/editor/${file}`);
      expect(src, `${file} must not use bg-lx-ink`).not.toContain('bg-lx-ink');
    }
  });

  it('themes CodeMirror editor with CSS variables and dark-mode caretColor (UX-04)', () => {
    const cm = readProjectFile('components/editor/cm-editor.tsx');
    expect(cm).toContain("backgroundColor: 'var(--lx-surface)'");
    expect(cm).toContain("color: 'var(--lx-ink)'");
    expect(cm).toContain("caretColor: 'var(--lx-ink)'");
    expect(cm).toContain("borderLeftColor: 'var(--lx-ink)'");
    expect(cm).not.toContain("backgroundColor: 'white'");

    const css = readProjectFile('app/globals.css');
    expect(css).toContain('color-scheme: light;');
    expect(css).toContain('color-scheme: dark;');
  });

  it('applies dark-mode styling across editor shell, grid, panels, bars, and dialogs', () => {
    const editorFiles = [
      'components/editor/editor-shell.tsx',
      'components/editor/language-grid.tsx',
      'components/editor/editor-sidebar.tsx',
      'components/editor/editor-statusbar.tsx',
      'components/editor/editor-toolbar.tsx',
      'components/editor/editor-right-panel.tsx',
      'components/editor/editor-inspector.tsx',
      'components/editor/bulk-bar.tsx',
      'components/editor/add-key-dialog.tsx',
      'components/editor/reject-reason-dialog.tsx',
      'components/editor/shortcut-help.tsx',
      'components/editor/view-settings-popover.tsx',
      'components/editor/assist-panel.tsx',
      'components/editor/key-context-panel.tsx',
      'components/editor/key-history-panel.tsx',
      'components/editor/key-comments-panel.tsx',
      'components/editor/key-screenshots.tsx',
      'components/editor/glossary-quick-add.tsx',
      'components/editor/propagate-offer.tsx',
      'components/status/publish-dialog.tsx',
    ];
    for (const file of editorFiles) {
      const src = readProjectFile(file);
      expect(src, `${file} should include dark: classes`).toContain('dark:');
    }
  });

  it('pairs every bg-white surface in editor components with a dark: background', () => {
    const files = [
      'components/editor/editor-shell.tsx',
      'components/editor/language-grid.tsx',
      'components/editor/editor-sidebar.tsx',
      'components/editor/editor-statusbar.tsx',
      'components/editor/editor-toolbar.tsx',
      'components/editor/bulk-bar.tsx',
      'components/editor/add-key-dialog.tsx',
      'components/editor/reject-reason-dialog.tsx',
      'components/editor/shortcut-help.tsx',
      'components/editor/view-settings-popover.tsx',
      'components/editor/glossary-quick-add.tsx',
      'components/editor/propagate-offer.tsx',
      'components/status/publish-dialog.tsx',
    ];
    for (const file of files) {
      const lines = readProjectFile(file).split('\n');
      lines.forEach((line, idx) => {
        if (/\bbg-white\b/.test(line)) {
          expect(line, `${file}:${idx + 1} has unpaired bg-white`).toContain('dark:bg-');
        }
      });
    }
  });
});
