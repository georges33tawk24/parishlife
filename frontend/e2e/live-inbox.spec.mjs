/* Purpose: the owner's requests of 27 November 2026, in the browser against the real API (test-only host).
   Main checks: a colour preference is stored on the account and is used on another device after signing in there; a
   member's message opens for the operator as the whole thread with a reply box, the reply reaches the member's open
   conversation without a reload (live updates), and the conversation's own address opens it directly; the operator's
   Administration page shows the parish follow-up worklist and the site analytics. */
import { expect } from '@playwright/test';
import { client, manifest, offline, settle, signIn, test, watch } from './support.mjs';

const M = manifest();

/* Another device: a fresh browser context with its own cookies and storage, kept offline like the test's own. */
async function device(browser, n) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1366, height: 900 } });
  await offline(context, M.baseUrl);
  const page = await context.newPage();
  await client(page, n);
  await page.addInitScript(() => localStorage.setItem('pl-lang', 'en'));
  return { context, page };
}

// a real-sized picture to send, drawn in the page (a sky and a church)
const picture = page =>
  page.evaluate(() => {
    const c = Object.assign(document.createElement('canvas'), { width: 640, height: 420 });
    const g = c.getContext('2d'),
      sky = g.createLinearGradient(0, 0, 0, 420);
    sky.addColorStop(0, '#7aa7c7');
    sky.addColorStop(1, '#e9d8b4');
    g.fillStyle = sky;
    g.fillRect(0, 0, 640, 420);
    g.fillStyle = '#8a6d4b';
    g.fillRect(220, 160, 200, 260);
    g.fillRect(300, 90, 40, 80);
    return c.toDataURL('image/png').split(',')[1];
  });

test('a colour preference is saved on the account and used on another device', async ({ page, browser }) => {
  await client(page, 130);
  const state = watch(page);
  await page.addInitScript(() => localStorage.setItem('pl-lang', 'en'));
  await page.goto(M.baseUrl + '/index.html');
  await signIn(page, state, M.accounts.visitor, M.totpSecret, M.password, M.turnstile);
  await page.evaluate(() => (location.hash = '#/account'));
  const form = page.locator('form[data-theme]');
  await form.locator('input[name="scheme"][value="navy"]').check();
  await form.locator('select[name="mode"]').selectOption('dark');
  // no button pressed: the choice is saved on its own
  await expect(form.locator('[data-appearance-status]')).toContainText('Saved to your account', { timeout: 15000 });
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');

  const other = await device(browser, 131);
  try {
    const otherState = watch(other.page);
    await other.page.goto(M.baseUrl + '/index.html');
    await signIn(other.page, otherState, M.accounts.visitor, M.totpSecret, M.password, M.turnstile);
    await expect(other.page.locator('html')).toHaveAttribute('data-scheme', 'navy');
    await expect(other.page.locator('html')).toHaveAttribute('data-mode', 'dark');
    expect(otherState.problems, otherState.problems.join('\n')).toEqual([]);
  } finally {
    await other.context.close();
  }

  // "Same as device" follows the device, also when it changes, and is still the choice after a reload
  await form.locator('select[name="mode"]').selectOption('system');
  await expect(form.locator('[data-appearance-status]')).toContainText('Saved to your account', { timeout: 15000 });
  for (const mode of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: mode });
    await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
  }
  await page.reload();
  await expect(form.locator('select[name="mode"]')).toHaveValue('system', { timeout: 30000 });
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');
  await page.emulateMedia({ colorScheme: 'light' });

  // back to no saved appearance, as the other tests expect
  await page.locator('[data-reset-appearance]').click();
  await expect(page.locator('html')).toHaveAttribute('data-scheme', 'forest');
  await settle(page, state);
  expect(state.problems, state.problems.join('\n')).toEqual([]);
});

test('a conversation opens as the whole thread, a reply arrives without a reload, and its address opens it', async ({
  page,
  browser
}) => {
  await client(page, 132);
  const state = watch(page);
  await page.addInitScript(() => localStorage.setItem('pl-lang', 'en'));
  await page.goto(M.baseUrl + '/index.html');
  await signIn(page, state, M.accounts.member, M.totpSecret, M.password, M.turnstile);
  // one chat per person (owner, 28 November 2026): no subject; a new message joins the member's chat with the office
  const asked = 'Could the office call me back? ' + Date.now();
  await page.evaluate(() => (location.hash = '#/mymessages'));
  await settle(page, state);
  await page.locator('[data-compose]').first().click();
  const compose = page.locator('form[data-compose-form]');
  await expect(compose.locator('input[name="subject"]')).toHaveCount(0);
  await compose.locator('textarea[name="body"]').fill(asked);
  await compose.locator('button.btn-primary').click();
  await expect(page.locator('.chat .bubble-body', { hasText: asked })).toBeVisible();
  await expect(page.locator('[data-action="delete"]')).toHaveCount(0); // only super admins may delete a chat
  // the member's one office chat in this parish, as the office will find it
  const conversation = await page.evaluate(
    async p =>
      (await (await fetch(`/api/parishes/${p}/inbox`, { credentials: 'same-origin' })).json())
        .filter(c => c.kind === 'Office')
        .sort((a, b) => String(b.lastMessageAt).localeCompare(String(a.lastMessageAt)))[0].id,
    M.parishId
  );

  const office = await device(browser, 133);
  try {
    const officeState = watch(office.page);
    // the operator opens the parish straight away (?parish=), as from its switcher
    await office.page.goto(M.baseUrl + '/index.html?parish=' + M.parishId);
    await signIn(office.page, officeState, M.accounts.operator, M.totpSecret, M.password, M.turnstile);
    await office.page.evaluate(() => (location.hash = '#/inbox'));
    await office.page.locator(`button.mail-row[data-open="${conversation}"]`).click();
    // the member's side of the thread, and a reply box under it
    await expect(office.page.locator('.chat .bubble-body', { hasText: asked })).toBeVisible();
    await office.page.locator('form[data-reply-form] textarea').fill('Yes, this afternoon.');
    await office.page.locator('[data-reply]').click();
    await expect(
      office.page.locator('.chat .chat-row.mine .bubble-body', { hasText: 'Yes, this afternoon.' })
    ).toBeVisible();
    // the reply shows at once with a clock; it is stored once the clock gives way to the tick
    await expect(office.page.locator('.chat .ticks[aria-label="Sending"]')).toHaveCount(0);
    // a photo with a caption and an emoji (owner, 29 November 2026): chosen with +, shown at once, kept once stored
    await office.page
      .locator('form[data-reply-form] input[type="file"]')
      .setInputFiles({
        name: 'hall.png',
        mimeType: 'image/png',
        buffer: Buffer.from(await picture(office.page), 'base64')
      });
    await expect(office.page.locator('[data-picked]')).toContainText('hall.png');
    await office.page.locator('form[data-reply-form] textarea').fill('The hall ');
    await office.page.locator('[data-emoji]').click();
    // the emoji panel opens above its button (it sits at the bottom of the screen), whole
    const panel = await office.page.locator('.emoji-grid').boundingBox();
    expect(panel.height).toBeGreaterThan(150);
    await office.page.screenshot({ path: 'test-results/inbox-composer.png' });
    await office.page.locator('.emoji-grid button', { hasText: '🙏' }).click();
    await office.page.locator('[data-reply]').click();
    await expect(office.page.locator('.chat .chat-row.mine .bubble-body', { hasText: 'The hall 🙏' })).toBeVisible();
    await expect(office.page.locator('.chat .ticks[aria-label="Sending"]')).toHaveCount(0);
    await expect(office.page.locator('[data-picked]')).toHaveCount(0);
    await expect(office.page.locator('.chat .chat-row.mine .att-media img')).toBeVisible();
    await office.page.locator('.chat').screenshot({ path: 'test-results/inbox-attachment.png' });
    expect(officeState.problems, officeState.problems.join('\n')).toEqual([]);
  } finally {
    await office.context.close();
  }

  // The member's open conversation shows the reply on the next live round (every 30 seconds), with no reload.
  await expect(page.locator('.chat .bubble-body', { hasText: 'Yes, this afternoon.' })).toBeVisible({ timeout: 45000 });
  await expect(page.locator('.chat .att-media img')).toBeVisible({ timeout: 45000 });

  // The conversation's own address (the link its notice carries) opens the thread directly.
  await page.evaluate(([p, c]) => (location.hash = `#/mymessages/${p}/${c}`), [M.parishId, conversation]);
  await expect(page.locator('.mail-head h2')).toBeVisible();
  await expect(page.locator('.chat .bubble-body', { hasText: asked })).toBeVisible();
  await expect(page.locator('.chat .bubble-body', { hasText: 'Yes, this afternoon.' })).toBeVisible();
  await settle(page, state);
  expect(state.problems, state.problems.join('\n')).toEqual([]);
});

test("the operator's Administration page shows the parish follow-up and the site analytics", async ({ page }) => {
  await client(page, 134);
  const state = watch(page);
  await page.addInitScript(() => localStorage.setItem('pl-lang', 'en'));
  await page.goto(M.baseUrl + '/index.html');
  await signIn(page, state, M.accounts.operator, M.totpSecret, M.password, M.turnstile);
  // each on its own Administration tab now (owner, 28 November 2026)
  // each Administration page is its own rail item (owner, 29 November 2026)
  // the follow-up is a column of the Organizations parish table, each row opening its CRM record (owner, 2 December 2026)
  await page.evaluate(() => (location.hash = '#/workspace'));
  await page.locator(`[data-crm-open="${M.parishId}"]`).click();
  await expect(page.locator('#crm-form')).toBeVisible();
  await page.keyboard.press('Escape');
  // a super admin's Administration pages are flat in the rail, with no group heading (owner, 2 December 2026)
  await expect(page.locator('nav.rail-nav [data-nav-flat="admin"] a[href="#/workspace/platform"]')).toBeVisible();
  await expect(page.locator('nav.rail-nav a[href="#/workspace/followup"]')).toHaveCount(0);
  await page.locator('nav.rail-nav a[href="#/workspace/analytics"]').click();
  const analytics = page.locator('[data-platform-overview]');
  await expect(analytics.getByRole('heading', { name: 'Site analytics' })).toBeVisible();
  await expect(analytics.getByText('Recorded visits')).toBeVisible();
  // Billing opens on the church its address names (owner, 30 November 2026: the setup checklist opened another church's)
  for (const id of [M.independentParishId, M.parishId]) {
    await page.evaluate(i => (location.hash = '#/workspace/access/' + i), id);
    await expect(page.locator(`[data-billing-for="${id}"]`)).toBeVisible();
  }
  await settle(page, state);
  expect(state.problems, state.problems.join('\n')).toEqual([]);
});
