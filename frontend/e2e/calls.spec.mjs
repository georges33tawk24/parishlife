/* Purpose: a video call between two signed-in browsers against the real API (test-only host), with Chrome's fake camera,
   microphone and screen (owner, 29 November 2026).
   Main checks: the office calls a member from their chat, the member answers, both sides go live; your own picture is
   dragged to another corner and stays there; the screen is shared in place of the camera and the other side sees it;
   the call is made small (button, and going to another page) and opened again with a tap; hanging up ends it on both
   sides. Screenshots of the call screen, the shared screen and the small call are kept in test-results. */
import { expect } from '@playwright/test';
import { client, manifest, offline, signIn, test, watch } from './support.mjs';

const M = manifest();

test.use({
  launchOptions: {
    args: [
      ...(process.env.E2E_CERT_SPKI ? ['--ignore-certificate-errors-spki-list=' + process.env.E2E_CERT_SPKI] : []),
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--auto-select-desktop-capture-source=Entire screen',
      // the two browsers are on one machine: their addresses as they are, not hidden behind .local names
      '--disable-features=WebRtcHideLocalIpsWithMdns'
    ]
  }
});

async function device(browser, n) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 1366, height: 900 },
    permissions: ['camera', 'microphone']
  });
  await offline(context, M.baseUrl);
  const page = await context.newPage();
  await client(page, n);
  await page.addInitScript(() => localStorage.setItem('pl-lang', 'en'));
  return { context, page, state: watch(page) };
}

/* The member writes to the office (so they have a chat) and keeps ParishLife open; the office opens that chat. */
async function chat(member, office) {
  await member.page.goto(M.baseUrl + '/index.html');
  await signIn(member.page, member.state, M.accounts.member, M.totpSecret, M.password, M.turnstile);
  await member.page.evaluate(() => (location.hash = '#/mymessages'));
  await member.page.locator('[data-compose]').first().click();
  const asked = 'Could we talk? ' + Date.now();
  await member.page.locator('form[data-compose-form] textarea[name="body"]').fill(asked);
  await member.page.locator('form[data-compose-form] button.btn-primary').click();
  await expect(member.page.locator('.chat .bubble-body', { hasText: asked })).toBeVisible();
  const conversation = await member.page.evaluate(
    async p =>
      (await (await fetch(`/api/parishes/${p}/inbox`, { credentials: 'same-origin' })).json())
        .filter(c => c.kind === 'Office')
        .sort((a, b) => String(b.lastMessageAt).localeCompare(String(a.lastMessageAt)))[0].id,
    M.parishId
  );
  await office.page.goto(M.baseUrl + '/index.html?parish=' + M.parishId);
  await signIn(office.page, office.state, M.accounts.operator, M.totpSecret, M.password, M.turnstile);
  await office.page.evaluate(() => (location.hash = '#/inbox'));
  await office.page.locator(`button.mail-row[data-open="${conversation}"]`).click();
}

test('a video call: answer, move your picture, share the screen, go back to ParishLife, hang up', async ({
  browser
}) => {
  test.setTimeout(180_000);
  const member = await device(browser, 140);
  const office = await device(browser, 141);
  try {
    await chat(member, office);
    await office.page.locator('[data-call-video]').click();

    // it rings on the member's side; they answer and both go live
    await member.page.locator('[data-accept]').click({ timeout: 45_000 });
    await expect(office.page.locator('.call[data-call="live"]')).toBeVisible({ timeout: 30_000 });
    await expect(member.page.locator('.call[data-call="live"]')).toBeVisible({ timeout: 30_000 });
    await expect(member.page.locator('.call-remote')).toBeVisible();
    await office.page.screenshot({ path: 'test-results/call-video.png' });

    // your own picture goes to the corner it is dropped nearest to
    const self = office.page.locator('.call-self');
    await expect(self).toHaveAttribute('data-corner', 'tr');
    const box = await self.boundingBox();
    await office.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await office.page.mouse.down();
    await office.page.mouse.move(300, 600, { steps: 8 });
    await office.page.mouse.up();
    await expect(self).toHaveAttribute('data-corner', 'bl');

    // the office shares its screen: the member sees it whole, in place of the camera
    await office.page.locator('[data-share]').click();
    await expect(office.page.locator('[data-share]')).toHaveAttribute('aria-pressed', 'true');
    await expect(member.page.locator('.call.call-screen .call-remote')).toBeVisible({ timeout: 15_000 });
    await member.page.screenshot({ path: 'test-results/call-screen-shared.png' });
    await office.page.locator('[data-share]').click();
    await expect(member.page.locator('.call.call-screen')).toHaveCount(0, { timeout: 15_000 });

    // back to ParishLife: the call becomes a small card, the page under it works, a tap opens the call again
    await office.page.locator('[data-minimize]').click();
    await expect(office.page.locator('.call.call-mini[data-call="live"]')).toBeVisible();
    await expect(office.page.locator('.call[aria-modal="true"]')).toHaveCount(0);
    await office.page.evaluate(() => (location.hash = '#/dashboard'));
    await expect(office.page.locator('.call.call-mini[data-call="live"]')).toBeVisible();
    await office.page.screenshot({ path: 'test-results/call-mini.png' });
    // going to another page makes the member's call small too
    await member.page.evaluate(() => (location.hash = '#/dashboard'));
    await expect(member.page.locator('.call.call-mini[data-call="live"]')).toBeVisible();
    await office.page.locator('.call-mini .call-who').click();
    await expect(office.page.locator('.call[aria-modal="true"][data-call="live"]')).toBeVisible();

    // hanging up ends it on both sides
    await office.page.locator('[data-hangup]').click();
    await expect(office.page.locator('.call')).toHaveCount(0);
    await expect(member.page.locator('.call')).toHaveCount(0, { timeout: 15_000 });
    for (const side of [member, office]) expect(side.state.problems, side.state.problems.join('\n')).toEqual([]);
  } finally {
    await member.context.close();
    await office.context.close();
  }
});

test('a voice call: the one who answered shares their screen, and the call made small is a bar', async ({
  browser
}) => {
  test.setTimeout(180_000);
  const member = await device(browser, 142);
  const office = await device(browser, 143);
  try {
    await chat(member, office);
    await office.page.locator('[data-call-voice]').click();
    await member.page.locator('[data-accept]').click({ timeout: 45_000 });
    await expect(office.page.locator('.call[data-call="live"]')).toBeVisible({ timeout: 30_000 });
    await expect(member.page.locator('.call[data-call="live"]')).toBeVisible({ timeout: 30_000 });
    await expect(office.page.locator('.call-self')).toHaveCount(0); // no camera in a voice call
    await office.page.screenshot({ path: 'test-results/call-voice.png' });
    // the member (who answered) shares: the office sees it although the call has no camera
    await member.page.locator('[data-share]').click();
    await expect(office.page.locator('.call.call-screen .call-remote')).toBeVisible({ timeout: 15_000 });
    await member.page.locator('[data-share]').click();
    await expect(office.page.locator('.call.call-screen')).toHaveCount(0, { timeout: 15_000 });
    await member.page.locator('[data-minimize]').click();
    await expect(member.page.locator('.call.call-mini')).toBeVisible();
    await member.page.screenshot({ path: 'test-results/call-voice-mini.png' });
    await member.page.locator('.call-mini [data-hangup]').click();
    await expect(office.page.locator('.call')).toHaveCount(0, { timeout: 15_000 });
    for (const side of [member, office]) expect(side.state.problems, side.state.problems.join('\n')).toEqual([]);
  } finally {
    await member.context.close();
    await office.context.close();
  }
});
