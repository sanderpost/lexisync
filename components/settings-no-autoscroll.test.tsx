// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ApiKeysManager } from './api-keys-manager';

// BUG-02: opening Settings jumped to the bottom of the page because a panel
// low on the page auto-focused an element after its async data loaded.

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Settings panels do not auto-scroll on mount', () => {
  it('ApiKeysManager empty state does not steal focus after loading', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ credentials: [] }), { status: 200 })),
    );
    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy;
    render(<ApiKeysManager projectId="p1" />);
    const cta = await screen.findByTestId('api-keys-empty-cta');
    expect(document.activeElement).not.toBe(cta);
    expect(document.activeElement).toBe(document.body);
    expect(scrollSpy).not.toHaveBeenCalled();
  });

  const panels = [
    'settings-view.tsx',
    'members-panel.tsx',
    'notification-preferences-panel.tsx',
    'notification-targets-panel.tsx',
    'totp-panel.tsx',
    'org-api-keys.tsx',
    'project-settings-view.tsx',
    'api-keys-manager.tsx',
    'project-webhooks-panel.tsx',
    'project-backup-panel.tsx',
    'language-multiselect.tsx',
    'language-review-required.tsx',
    'review-queue-threshold.tsx',
    'settings/settings-layout.tsx',
  ];

  it.each(panels)('%s only uses autoFocus inside dialogs and never scrolls', (file) => {
    const src = readFileSync(path.join(__dirname, file), 'utf8');
    expect(src).not.toMatch(/scrollIntoView|scrollTo\(/);
    expect(src).not.toMatch(/\.focus\(\)/);
    let idx = src.indexOf('autoFocus');
    while (idx !== -1) {
      // Allowed only right after a dialog opens (dialogs mount on user action).
      const before = src.slice(Math.max(0, idx - 2500), idx);
      expect(before, `autoFocus at offset ${idx} in ${file}`).toMatch(
        /role="(alert)?dialog"|aria-modal/,
      );
      idx = src.indexOf('autoFocus', idx + 1);
    }
  });
});
