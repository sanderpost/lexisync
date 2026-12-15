import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from './test';

/** Fails on any serious or critical axe violation (WCAG 2.x A/AA, including colour contrast). */
export async function expectNoSeriousViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  const report = bad.map(
    (v) =>
      v.impact +
      ' ' +
      v.id +
      ': ' +
      v.help +
      '\n' +
      v.nodes
        .slice(0, 5)
        .map((n) => '    ' + n.target.join(' ') + ' | ' + (n.any[0]?.message || n.failureSummary))
        .join('\n'),
  );
  expect(report, 'axe violations:\n' + report.join('\n')).toEqual([]);
}
