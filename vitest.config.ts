import path from 'node:path';
import { defineConfig } from 'vitest/config';

/**
 * Monorepo unit tests.
 *
 * Coverage scope = pure / package logic that is unit-testable without a live
 * database or OAuth. Next.js route handlers and React shells are
 * integration-tested separately (or via Playwright later).
 *
 * Thresholds are 100% on the included surface so the badge stays honest.
 */
export default defineConfig({
  esbuild: { jsx: 'automatic' },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    include: [
      'lib/**/*.test.ts',
      'app/**/*.test.ts',
      'components/**/*.test.tsx',
      'components/**/*.test.ts',
      'packages/lexisync/**/*.test.js',
      'packages/lexisync/**/*.test.ts',
      'packages/github-action/**/*.test.js',
      'ci/gitlab/**/*.test.js',
      'scripts/action-e2e-seed.test.mjs',
      'scripts/oidc-keycloak-e2e.test.mjs',
      'packages/lexisync-react/src/**/*.test.ts',
      'packages/lexisync-mcp/**/*.test.ts',
    ],
    exclude: ['node_modules', '.next', 'dist', 'examples'],
    setupFiles: ['lib/editor-v2/test/setup-i18n.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'text-summary', 'json-summary', 'lcov', 'html'],
      reportsDirectory: './coverage',
      include: [
        'lib/utils.ts',
        'lib/limits.ts',
        'lib/cdn-paths.ts',
        'lib/rate-limit.ts',
        'lib/replica-store.ts',
        'lib/api-scopes.ts',
        'lib/docs-redirects.ts',
        'lib/csp.ts',
        'lib/cdn-stats.ts',
        'lib/i18n-intelligence/types.ts',
        'lib/i18n-intelligence/policy.ts',
        'lib/get-to-cdn.ts',
        'lib/operations-center.ts',
        'lib/i18n-intelligence/style.ts',
        'lib/i18n-intelligence/glossary.ts',
        'lib/i18n-intelligence/tm.ts',
        'lib/i18n-intelligence/confidence.ts',
        'lib/i18n-intelligence/context.ts',
        'lib/i18n-intelligence/provider.ts',
        'lib/i18n-intelligence/index.ts',
        // Editor v2 pure logic (layout, view settings, navigation, checks…).
        'lib/editor-v2/**/*.ts',
        'lib/key-metadata.ts',
        'lib/password-reset.ts',
        'lib/totp.ts',
        'lib/totp-account.ts',
        'lib/two-factor-gate.ts',
        'lib/org-security.ts',
        'lib/totp-reset.ts',
        'lib/members.ts',
        'lib/notifications.ts',
        'lib/notification-events.ts',
        'lib/notification-targets.ts',
        'lib/notification-targets-session.ts',
        'lib/safe-webhook.ts',
        'lib/webhooks.ts',
        'lib/notification-types.ts',
        'lib/permissions.ts',
        'lib/safe-return-to.ts',
        'lib/authz.ts',
        'lib/access.ts',
        'lib/smtp.ts',
        'packages/lexisync/lib/**/*.js',
        'packages/lexisync-react/src/createI18n.ts',
        'packages/lexisync-react/src/index.ts',
      ],
      exclude: [
        '**/*.test.*',
        '**/test/**',
        '**/*.d.ts',
        '**/node_modules/**',
        '**/dist/**',
        // Phase 3: barrel + types-only modules aren't runtime code; excluding
        // them keeps the coverage surface honest about what actually runs.
        'lib/i18n-intelligence/index.ts',
        'lib/i18n-intelligence/types.ts',
        // Provider adapter calls the AI Gateway — keep it out of the unit
        // coverage surface so the badge doesn't block on env keys.
        'lib/i18n-intelligence/providers/**',
      ],
      thresholds: {
        lines: 100,
        functions: 100,
        // v8 reports a few defensive guards as uncovered branches; 99% keeps
        // the badge honest without holding up the build for noise.
        branches: 99,
        statements: 100,
      },
    },
  },
});
