/* Purpose: super admins message each other as themselves (owner, 11 December 2026), against the real API (test-only host).
   Main checks: in Administration, New message offers the other super admin; the message opens as a chat with that person
   and no church in it; the other one finds it in Administration's inbox, unread, and the reply arrives without a reload;
   inside a church the inbox is that church's alone. */
import { expect } from '@playwright/test';
import { client, manifest, offline, signIn, test, watch } from './support.mjs';

const M = manifest();

test('two super admins write to each other as themselves, in no church', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await client(page, 181);
  const state = watch(page);
  await page.addInitScript(() => localStorage.setItem('pl-lang', 'en'));
  await page.goto(M.baseUrl + '/index.html');
  await signIn(page, state, M.accounts.operator, M.totpSecret, M.password, M.turnstile);
  await page.evaluate(() => (location.hash = '#/inbox'));
  await page.locator('[data-compose]').click();
  const form = page.locator('form[data-compose-form]');
  await expect(form.locator('select[name="admin"] option')).toHaveCount(1);
  const name = (await form.locator('select[name="admin"] option').textContent()).trim();
  expect(name).not.toBe('');
  const asked = 'Are you free tonight? ' + Date.now();
  await form.locator('textarea[name="body"]').fill(asked);
  await page.screenshot({ path: 'test-results/look/admin-compose.png' });
  await form.locator('button.btn-primary').click();
  await expect(page.locator('.chat .chat-row.mine .bubble-body', { hasText: asked })).toBeVisible();
  await expect(page.locator('.mail-read .mail-head h2')).toHaveText(name);
  await expect(page.locator('.mail-read .mail-head')).toContainText('ParishLife administration · Super admin');
  await page.screenshot({ path: 'test-results/look/admin-chat.png' });

  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1366, height: 900 } });
  try {
    await offline(context, M.baseUrl);
    const other = await context.newPage();
    await client(other, 182);
    await other.addInitScript(() => localStorage.setItem('pl-lang', 'en'));
    const otherState = watch(other);
    await other.goto(M.baseUrl + '/index.html');
    await signIn(other, otherState, M.accounts.reviewer, M.totpSecret, M.password, M.turnstile);
    // the bell says so, and its notice opens the chat
    await other.locator('#bellbtn').click();
    await expect(other.locator('[data-live-inbox]')).toBeVisible();
    await other.locator('.popover .notif', { hasText: 'new message from a super admin' }).first().click();
    await expect(other.locator('.chat .bubble-body', { hasText: asked })).toBeVisible();
    await expect(other.locator('.chat .bubble-who').first()).toContainText('Super admin');
    await other.locator('form[data-reply-form] textarea').fill('Yes, at eight.');
    await other.locator('[data-reply]').click();
    await expect(page.locator('.chat .bubble-body', { hasText: 'Yes, at eight.' })).toBeVisible({ timeout: 15000 });
    expect(otherState.problems, otherState.problems.join('\n')).toEqual([]);
  } finally {
    await context.close();
  }

  // a super admin deletes the chat (owner, 15 December 2026): asked first, then gone from the list and from the API
  await page.locator('.mail-read [data-action="delete"]').click();
  await expect(page.locator('.modal')).toContainText('This cannot be undone');
  await page.screenshot({ path: 'test-results/look/admin-delete-confirm.png' });
  await page.locator('#cf_go').click();
  await expect(page.locator('.chat .bubble-body', { hasText: asked })).toHaveCount(0);
  await expect(page.locator('.mail-row', { hasText: name })).toHaveCount(0);
  const left = await page.evaluate(
    async p => (await (await fetch(`/api/parishes/${p}/inbox`, { credentials: 'same-origin' })).json()).length,
    'ad000000000040008000000000000001'
  );
  expect(left).toBe(0);

  // inside a church: that church's inbox alone
  await page.goto(M.baseUrl + '/index.html?parish=' + M.parishId + '#/inbox');
  await expect(page.locator('[data-compose]')).toBeVisible({ timeout: 30000 });
  await expect(page.locator('.mail-row', { hasText: 'ParishLife administration' })).toHaveCount(0);
  expect(state.problems, state.problems.join('\n')).toEqual([]);
});
