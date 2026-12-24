import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests of the built extension. Run with `pnpm e2e`, which builds
 * the test build (`wxt build --mode e2e`) first.
 *
 * Traces and screenshots are saved by the fixture in `fixtures.ts`, because
 * the extension needs a persistent context that the test runner's own
 * `trace` and `screenshot` options do not cover.
 */
export default defineConfig({
  testDir: '.',
  outputDir: '../test-results',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  globalTimeout: 10 * 60_000,
  expect: { timeout: 10_000 },
  projects: [
    // The tests: `pnpm e2e`.
    { name: 'e2e', testMatch: '**/*.spec.ts' },
    // README images, only on request: `pnpm screenshot:readme`.
    // Headed, so the report shows the real browser name, not HeadlessChrome.
    {
      name: 'readme',
      testMatch: '**/readme-screenshots.ts',
      use: { headless: false },
    },
  ],
  reporter: [
    ['list'],
    ['html', { outputFolder: '../playwright-report', open: 'never' }],
  ],
});
