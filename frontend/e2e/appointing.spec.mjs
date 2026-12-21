/* Purpose: the super admin's appointing and notifications (owner, 10 December 2026): people show while their name is typed in Office
   access, with their username; the bell in Administration lists every church's notices, so its red mark never shows over an empty
   list; a verified account can be closed from Platform only after a confirmation.
   Main checks: typing a name, words in another order, or a pasted email with spaces finds the same account and picking it grants
   access; the bell lists a notice of a church that is not open and marking it read clears the mark; the close form asks first. */
import { expect } from '@playwright/test';
import { client, manifest, settle, signIn, test, watch } from './support.mjs';

const M = manifest();

test('a super admin finds people by typing, and the bell in Administration shows what its mark announces', async ({
  page
}) => {
  test.setTimeout(120_000);
  await client(page, 171);
  const state = watch(page);
  await page.addInitScript(() => localStorage.setItem('pl-lang', 'en'));
  // one unread notice about a church that is not open, answered here so no other test's data changes
  const notice = {
    id: crypto.randomUUID(),
    parishId: M.parishId,
    topic: 'work.assigned',
    title: 'E2E notice of a church',
    status: 'Unread',
    createdAt: new Date().toISOString()
  };
  await page.route('**/api/notifications?**', route =>
    route.fulfill({ json: { items: [notice], continuationToken: null } })
  );
  await page.route(`**/api/notifications/${notice.id}/state`, route => {
    notice.status = 'Read';
    return route.fulfill({ json: notice });
  });
  await page.goto(M.baseUrl + '/index.html');
  await signIn(page, state, M.accounts.operator, M.totpSecret, M.password, M.turnstile);

  const mark = page.locator('[data-live-dot]');
  await expect(mark).toBeVisible();
  await page.locator('#bellbtn').click();
  const row = page.locator('.popover .notif', { hasText: notice.title });
  await expect(row).toBeVisible();
  await page.locator('#markread').click();
  await expect(mark).toHaveCount(0);
  await expect(row).toBeVisible();
  await page.keyboard.press('Escape');

  await page.evaluate(() => (location.hash = '#/workspace/appointments'));
  await page.locator('[data-grant]').click();
  const search = page.locator('[data-account-search] input[type="search"]');
  const match = page.locator('[data-account-matches] button', { hasText: 'E2E Visitor' });
  for (const typed of ['e2e visi', 'visitor e2e', '  visitor@e2e.example ']) {
    await search.fill(typed);
    await expect(match).toHaveCount(1);
    await expect(match).toContainText('visitor@e2e.example');
  }
  await page.screenshot({ path: 'test-results/look/office-access.png' });
  await search.fill('nobody at all');
  await expect(page.getByText('No matching account.')).toBeVisible();
  await search.fill('visitor');
  await match.click();
  await expect(page.locator('[data-account-picked]')).toContainText('E2E Visitor');
  await page.locator('[data-account-search] button', { hasText: 'Change' }).click();
  await page.keyboard.press('Escape');

  await page.evaluate(() => (location.hash = '#/workspace/organizations'));
  await settle(page, state);
  await page.screenshot({ path: 'test-results/look/organizations.png' });

  await page.evaluate(() => (location.hash = '#/workspace/platform'));
  // Reset sign-in (owner, 21 December 2026): typed twice, asked "Are you sure", and refused without the super admin's own proof
  await page.locator(`[data-account-reset="${M.accounts.visitor.id}"]`).click();
  const reset = page.locator('form', { has: page.locator('[name="newPassword"]') });
  await expect(reset.locator('[name="newPassword"]')).toHaveAttribute('autocomplete', 'new-password');
  await reset.locator('[name="newPassword"]').fill('isolated-new-password-one');
  await reset.locator('[name="confirmNewPassword"]').fill('isolated-new-password-two');
  await reset.locator('[name="currentPassword"]').fill('not-the-password');
  await reset.locator('[name="currentCode"]').fill('000000');
  await reset.getByRole('button', { name: 'Reset sign-in' }).click();
  await expect(reset.locator('[role="alert"]')).toContainText('do not match');
  await reset.locator('[name="confirmNewPassword"]').fill('isolated-new-password-one');
  await page.screenshot({ path: 'test-results/look/reset-sign-in.png' });
  await reset.getByRole('button', { name: 'Reset sign-in' }).click();
  await expect(reset.locator('[data-confirm-question]')).toContainText('signed out everywhere');
  const refused = page.waitForResponse(r => r.url().endsWith('/reset-sign-in'));
  await reset.getByRole('button', { name: 'Yes, reset it' }).click();
  expect((await refused).status()).toBe(403);
  await page.keyboard.press('Escape');
  await settle(page, state);
  state.problems.length = 0; // the refused proof is the expected answer here
  await page.evaluate(() => (location.hash = '#/workspace/platform'));
  await page.locator(`[data-account-delete="${M.accounts.visitor.id}"]`).click();
  const form = page.locator('form', { has: page.locator('[name="currentCode"]') });
  await form.locator('[name="currentPassword"]').fill('not-the-password');
  await form.locator('[name="currentCode"]').fill('000000');
  await page.screenshot({ path: 'test-results/look/close.png' });
  await form.getByRole('button', { name: 'Delete the account' }).click();
  await expect(form.locator('[data-confirm-question]')).toContainText('cannot be undone');
  await page.keyboard.press('Escape');
  await settle(page, state);
  expect(state.problems).toEqual([]);
});
