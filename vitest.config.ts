import path from 'node:path';
import { defineConfig } from 'vitest/config';

/**
 * Monorepo unit tests.
 *
 * Coverage scope = pure / package logic that is unit-testable without a live
 * database, Stripe, or OAuth. Next.js route handlers and React shells are
 * integration-tested separately (or via Playwright later).
 *
 * Thresholds are 100% on the included surface so the badge stays honest.
 */
export default defineConfig({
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
      'packages/lexisync/**/*.test.js',
      'packages/lexisync/**/*.test.ts',
      'packages/lexisync-react/src/**/*.test.ts',
    ],
    exclude: ['node_modules', '.next', 'dist', 'examples'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'text-summary', 'json-summary', 'lcov', 'html'],
      reportsDirectory: './coverage',
      include: [
        'lib/utils.ts',
        'lib/plans.ts',
        'lib/features.ts',
        'lib/cdn-paths.ts',
        'lib/rate-limit.ts',
        'lib/docs.ts',
        'lib/cdn-stats.ts',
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
      ],
      thresholds: {
        lines: 100,
        functions: 100,
        branches: 100,
        statements: 100,
      },
    },
  },
});
