/* Purpose: the two-factor setup in the browser against the real API (test-only host), as redesigned on 11 December 2026.
   Main check: a new person signs up and opens "Set up two-factor": confirm it is you, then one screen with three numbered
   steps, the QR code and the key behind "Can't scan the QR code?", a wrong code explained and retryable, "Start over" back
   to the beginning, then the right code from the app turns it on and shows the recovery codes, which only their own button
   closes, and finishing signs every session out. */
import { expect } from '@playwright/test';
import { client, manifest, outbox, outboxSize, test, totp, turnstileToken, watch } from './support.mjs';

const M = manifest();

test('two-factor setup: numbered steps, QR code, a wrong code retried, start over, then on with recovery codes', async ({
  page
}) => {
  const email = `mfa-${Date.now()}@e2e.example`;
  const password = 'a long password for the setup check';
  await client(page, 63);
  const state = watch(page);
  await page.goto(M.baseUrl + '/index.html?signup');
  await page.locator('input[name="firstName"]').fill('Maya');
  await page.locator('input[name="lastName"]').fill('Haddad');
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.locator('input[name="confirmPassword"]').fill(password);
  await page.locator('[data-age]').check();
  if (M.turnstile) await turnstileToken(page);
  const before = outboxSize();
  await page.locator('button.auth-submit').click();
  await page.locator('input[name="code"]').fill(await outbox(email, 'ConfirmEmail', before));
  if (M.turnstile) await turnstileToken(page);
  await page.locator('button.auth-submit').click();
  await expect(page.locator('#userbtn')).toBeVisible({ timeout: 15000 });

  await page.evaluate(() => (location.hash = '#/account'));
  await page.locator('[data-mfa-setup]').click();
  const begin = page.locator('[data-mfa-begin]');
  await expect(begin).toContainText('Google Authenticator');
  await begin.locator('input[name="password"]').fill(password);
  await begin.locator('button[type="submit"]').click();

  const complete = page.locator('[data-mfa-complete]');
  await expect(complete.locator('[data-mfa-qr]')).toBeVisible();
  await expect(complete.locator('.mfa-list > li')).toHaveCount(3);
  await expect(complete.getByLabel('Enter the code from your authenticator app below')).toBeVisible();
  await expect(complete.locator('[data-mfa-restart]')).toHaveCount(0);
  // The key is the fallback, behind "Can't scan the QR code?".
  await expect(complete.locator('[data-shared-key]')).toBeHidden();
  await complete.locator('[data-mfa-manual] summary').click();
  const firstKey = (await complete.locator('[data-shared-key]').innerText()).replace(/\s+/g, '');
  expect(firstKey).toMatch(/^[A-Z2-7]{16,}$/);

  // A wrong code says why and keeps the form for another try.
  await complete.locator('input[name="authenticator"]').fill('000000');
  await complete.locator('button[type="submit"]').click();
  await expect(complete.locator('[role="alert"]')).toContainText('did not match');
  // Start over goes back to the first step; continuing again stages a new key.
  await complete.locator('[data-mfa-restart]').click();
  await begin.locator('input[name="password"]').fill(password);
  await begin.locator('button[type="submit"]').click();
  await complete.locator('[data-mfa-manual] summary').click();
  const key = (await complete.locator('[data-shared-key]').innerText()).replace(/\s+/g, '');
  expect(key).not.toBe(firstKey);
  await complete.locator('input[name="authenticator"]').fill(totp(key));
  await complete.locator('button[type="submit"]').click();

  const done = page.locator('[data-mfa-done]');
  await expect(done.locator('[role="status"]')).toContainText('Two-factor sign-in is on');
  await expect(done.locator('[data-recovery-codes] li')).not.toHaveCount(0);
  // Nothing but its own button takes the codes away: not a click outside, Escape, a page change, or the sign-in page that the next
  // request draws behind them (turning two-factor on ends the session).
  const shown = await done.locator('[data-recovery-codes] li').allInnerTexts();
  await expect(page.locator('.modal [data-close]')).toHaveCount(0);
  await page.mouse.click(5, 450);
  await page.keyboard.press('Escape');
  await page.evaluate(() => (location.hash = '#/home'));
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await expect(page.locator('[data-tab="login"]')).toBeVisible({ timeout: 15000 });
  await page.mouse.click(5, 450);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500); // longer than the closing animation
  await expect(done.locator('[data-recovery-codes] li')).toHaveText(shown);
  await done.locator('[data-codes-saved]').click();
  await expect(done).toHaveCount(0, { timeout: 15000 });
  await expect(page.locator('[data-tab="login"]')).toBeVisible({ timeout: 15000 });
  expect(await page.evaluate(() => fetch('/api/auth/me').then(r => r.status))).toBe(401);
  expect(state.problems.filter(p => !p.includes('mfa/enrollment/complete → 403'))).toEqual([]);
});
