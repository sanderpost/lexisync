import { expect, test as base } from '@playwright/test';

export * from '@playwright/test';

/**
 * P1-08: every e2e test fails when the browser reports a Content-Security-Policy violation in
 * the console (Chromium: "Refused to ... Content Security Policy"; WebKit: "Refused to ...").
 * Specs import test and expect from here instead of @playwright/test.
 */
const CSP_MESSAGE = /Content[- ]Security[- ]Policy|Refused to (execute|load|apply|connect|frame)/i;

export const test = base.extend<{ cspGuard: void }>({
  cspGuard: [
    async ({ context }, use) => {
      const violations: string[] = [];
      context.on('console', (m) => {
        if (CSP_MESSAGE.test(m.text())) violations.push(m.type() + ': ' + m.text());
      });
      await use();
      expect(violations, 'Content-Security-Policy violations in the browser console').toEqual([]);
    },
    { auto: true },
  ],
});
