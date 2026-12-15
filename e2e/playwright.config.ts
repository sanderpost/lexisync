import { defineConfig, devices } from '@playwright/test';

/**
 * P1-03: Playwright e2e base. Runs against a production build (Next standalone
 * server) and a Postgres database seeded with scripts/seed-ux-review.mjs.
 * See e2e/README.md for the local steps and .github/workflows/e2e.yml for CI.
 */
const port = Number(process.env.E2E_PORT || 3100);
// HTTPS (see start-standalone.mjs): WebKit drops the Secure session cookie on plain http.
const baseURL = process.env.E2E_BASE_URL || `https://localhost:${port}`;
// A second app instance on an empty database (migrated, no users) for the first-admin
// bootstrap scenario. Only started when E2E_EMPTY_DATABASE_URL is set (CI does).
const emptyDb = process.env.E2E_EMPTY_DATABASE_URL;
const emptyPort = Number(process.env.E2E_EMPTY_PORT || 3200);
const emptyBaseURL = `https://localhost:${emptyPort}`;

export default defineConfig({
  testDir: './tests',
  outputDir: './test-results',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    locale: 'en-US',
    ignoreHTTPSErrors: true,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, testIgnore: /bootstrap\.spec/ },
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, testIgnore: /bootstrap\.spec/ },
    ...(emptyDb && !process.env.E2E_BASE_URL
      ? [
          {
            name: 'bootstrap',
            testMatch: /bootstrap\.spec/,
            use: { ...devices['Desktop Chrome'], baseURL: emptyBaseURL },
          },
        ]
      : []),
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : [
        {
          command: 'node ../e2e/start-standalone.mjs',
          url: `${baseURL}/api/health`,
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
          ignoreHTTPSErrors: true,
          stdout: 'pipe',
          stderr: 'pipe',
        },
        ...(emptyDb
          ? [
              {
                command: 'node ../e2e/start-standalone.mjs',
                url: `${emptyBaseURL}/api/health`,
                reuseExistingServer: !process.env.CI,
                timeout: 120_000,
                ignoreHTTPSErrors: true,
                stdout: 'pipe' as const,
                stderr: 'pipe' as const,
                env: {
                  E2E_PORT: String(emptyPort),
                  // The first instance already copied the static files next to server.js.
                  E2E_SKIP_ASSET_COPY: '1',
                  DATABASE_URL: emptyDb,
                  POSTGRES_PRISMA_URL: emptyDb,
                  POSTGRES_URL_NON_POOLING: emptyDb,
                },
              },
            ]
          : []),
      ],
});
