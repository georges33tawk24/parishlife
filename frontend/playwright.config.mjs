/* Purpose: Playwright settings for the signed-in end-to-end tests, which run against the test-only host
   (ParishLife.EndToEnd) started by scripts/e2e.mjs.
   Main parts: one worker (one shared isolated host), the installed Edge or Chrome instead of a downloaded
   browser (E2E_CHANNEL), the development certificate accepted, and output kept out of Git.
   The test host's own certificate is accepted by its public-key hash (E2E_CERT_SPKI, from scripts/e2e.mjs), so Chromium also
   fetches the service-worker script from it; any other certificate is still checked. No system trust setting is changed. */
import { defineConfig } from '@playwright/test';

// Requests made by the public site's service worker show in the context's network events and obey its routes (Chromium), so the
// offline tests can cut the worker's connection too and every test's requests stay on the local host.
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS ??= '1';

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.spec.mjs',
  workers: 1,
  fullyParallel: false,
  // a stuck test fails after 2 minutes instead of 10 (the slowest, slow 3G, takes about 40 seconds)
  timeout: 120_000,
  expect: { timeout: 15_000 },
  outputDir: 'test-results',
  // on GitHub a failing test is also named on the run's page
  reporter: [
    ['list'],
    ['html', { outputFolder: 'e2e-report', open: 'never' }],
    ...(process.env.GITHUB_ACTIONS ? [['github']] : [])
  ],
  use: {
    channel: process.env.E2E_CHANNEL || 'msedge',
    ignoreHTTPSErrors: true,
    launchOptions: {
      args: process.env.E2E_CERT_SPKI ? ['--ignore-certificate-errors-spki-list=' + process.env.E2E_CERT_SPKI] : []
    },
    viewport: { width: 1366, height: 900 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure'
  }
});
