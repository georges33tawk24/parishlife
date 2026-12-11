/* Purpose: Georges's Firefox concern about the portal's service worker (hardening D25, 05 #2 / 08 #2): open public.html, sign in, then
   reload the portal; it must not hang. Runs under Playwright's Firefox engine as a stand-in for real Firefox (the rest of the suite
   uses Edge or Chrome).
   Main test: one journey. On GitHub (CI) it must really run: the host's certificate is trusted there (.github/workflows/ci.yml), and
   the worker must register and control the page; its figures show on the run's page. Elsewhere it is skipped when Playwright's Firefox
   is missing or cannot start, and Firefox may refuse the worker over the development certificate, which makes the check weaker. */
import { existsSync } from 'node:fs';
import { expect, firefox } from '@playwright/test';
import { manifest, offline, signIn, test, watch } from './support.mjs';

const M = manifest();
const CI = !!process.env.CI;
const trusted = !!process.env.PLAYWRIGHT_FIREFOX_POLICIES_JSON;

test('Firefox: public page, sign in, then reload the portal without hanging', async ({}, info) => {
  test.skip(
    !CI && !existsSync(firefox.executablePath()),
    "Playwright's Firefox is not installed (npx playwright install firefox)"
  );
  // the suite's Edge channel and Chromium-only flags do not apply to Firefox. A Firefox that is installed but cannot start here (on
  // 27 November 2026 Windows build 26300 refused it: side-by-side configuration) skips with the reason instead of failing the suite.
  let browser;
  try {
    browser = await firefox.launch({ channel: undefined, args: [] });
  } catch (error) {
    if (CI) throw error;
    test.skip(true, 'Firefox could not start on this machine: ' + String(error.message).split('\n')[0]);
  }
  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: !trusted });
    await offline(context, M.baseUrl);
    await context.route(
      url => url.origin === M.baseUrl,
      route => route.continue({ headers: { ...route.request().headers(), 'x-e2e-client': '10.0.0.91' } })
    );
    const page = await context.newPage();
    const state = watch(page);
    await page.goto(M.baseUrl + '/public.html');
    await page.goto(M.baseUrl + '/index.html');
    await signIn(page, state, M.accounts.member, M.totpSecret, M.password, M.turnstile);
    const nav = page.locator('nav.rail-nav');
    await expect(nav).toBeVisible();
    const worker = () =>
      page.evaluate(async () => {
        if (!('serviceWorker' in navigator)) return { registrations: -1, controlled: false };
        const registrations = (await navigator.serviceWorker.getRegistrations()).length;
        return { registrations, controlled: !!navigator.serviceWorker.controller };
      });
    if (CI)
      await page.evaluate(() =>
        navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready.then(() => 1))
      );
    const times = [];
    for (let i = 0; i < 3; i++) {
      const started = Date.now();
      await page.reload({ timeout: 30_000 });
      await expect(nav).toBeVisible({ timeout: 30_000 });
      times.push(Date.now() - started);
    }
    const { registrations, controlled } = await worker();
    info.annotations.push({ type: 'service worker registrations', description: String(registrations) });
    info.annotations.push({ type: 'portal reload (ms)', description: times.join(', ') });
    const found = `worker registrations ${registrations}, controls the portal ${controlled}, portal reloads ${times.join(', ')} ms`;
    console.log(`\n${CI ? '::notice title=Firefox::' : 'firefox: '}${found}`);
    if (CI) expect([registrations, controlled], found).toEqual([1, true]);
  } finally {
    await browser.close();
  }
});
