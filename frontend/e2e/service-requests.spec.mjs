/* Purpose: a ceremony asked for at the office becomes a real request case (owner, 30 November 2026: service requests were kept on
   the Services page only and undone on saving, so they never reached Requests and could hold no documents).
   Main check: the priest records a Mass request for a parishioner; it is saved, listed on Services, and opens as a request with
   its documents section. */
import { expect } from '@playwright/test';
import { client, manifest, settle, signIn, test, watch } from './support.mjs';

const M = manifest();

test('a ceremony asked for at the office is saved as a request with its documents', async ({ page }) => {
  await client(page, 144);
  const state = watch(page);
  await page.addInitScript(() => localStorage.setItem('pl-lang', 'en'));
  await page.goto(M.baseUrl + '/index.html');
  await signIn(page, state, M.accounts.priest, M.totpSecret, M.password, M.turnstile);
  await page.evaluate(() => (location.hash = '#/services/requests'));
  await page.locator('[data-act="svc-request-new:Mass|قدّاس"]').click();
  const purpose = 'For the repose of a soul ' + Date.now();
  await page.locator('select#sq_p').selectOption({ index: 1 });
  await page.locator('#sq_d').fill('2026-12-20');
  await page.locator('#sq_t').fill('10:00');
  await page.locator('select#sq_o').selectOption('Telephone');
  await page.locator('#sq_c').fill('+961 71 000 001');
  await page.locator('#sq_i').fill(purpose);
  await page.locator('#sq_go').click();
  await expect(page.getByText('Request recorded')).toBeVisible();
  // listed on Services from the saved case, and it opens as a request with its documents
  const row = page
    .locator('tr', { hasText: 'Mass' })
    .filter({ has: page.locator('a[href^="#/requests/online/"]') })
    .first();
  await expect(row).toBeVisible();
  await row.locator('a[href^="#/requests/online/"]').click();
  await expect(page.getByText(purpose).first()).toBeVisible();
  await expect(page.locator('[data-request-documents]').first()).toBeVisible();
  await settle(page, state);
  expect(state.problems, state.problems.join('\n')).toEqual([]);
});
