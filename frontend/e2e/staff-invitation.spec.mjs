/* Purpose: a person the bishop invites as archdiocese staff answers on My account (owner, 3 December 2026: nominees had no screen
   to answer their own invitation).
   Main checks: the bishop invites the leader account (with the password and a fresh authenticator code); the leader signs in,
   sees "Invitations to serve" on My account, declines (accepting would give the shared leader fixture an archdiocese capacity
   other tests do not expect; acceptance itself is covered by the API tests), and the panel disappears once nothing is pending.
   A person not on ParishLife yet (owner, 8 December 2026): the bishop invites them by name and email; they open the private link,
   land on sign-up with a note, sign up with that email, and find the invitation in My account. */
import { expect } from '@playwright/test';
import { client, manifest, outbox, outboxSize, settle, signIn, test, totp, turnstileToken, watch } from './support.mjs';

const M = manifest();

test('an invited archdiocese staff member answers the invitation on My account', async ({ page }) => {
  test.setTimeout(150_000);
  await client(page, 149);
  const state = watch(page);
  await page.addInitScript(() => localStorage.setItem('pl-lang', 'en'));
  await page.goto(M.baseUrl + '/index.html');
  await signIn(page, state, M.accounts.bishop, M.totpSecret, M.password, M.turnstile);
  // the sign-in used this window's code: the invitation needs the next one
  await page.waitForTimeout(31_000 - (Date.now() % 30_000));
  await page.evaluate(
    async ({ archdioceseId, accountId, password, code }) => {
      const call = async (path, body) => {
        const { token } = await (await fetch('/api/auth/csrf')).json();
        const answer = await fetch('/api/' + path, {
          method: body ? 'POST' : 'GET',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': token },
          body: body ? JSON.stringify(body) : undefined
        });
        if (!answer.ok) throw new Error(`${path} ${answer.status} ${await answer.text()}`);
        return answer.json();
      };
      const base = `archdioceses/${archdioceseId}/staff-appointments`;
      const { version } = await call(base + '/scope');
      await call(base, {
        operationId: crypto.randomUUID(),
        scopeVersion: version,
        accountId,
        role: 'ArchdioceseAdmin',
        allows: ['archdiocese.read'],
        denies: [],
        restrictions: 'E2E restriction note',
        startsAt: new Date().toISOString(),
        reason: 'E2E staff invitation',
        evidenceKind: 'Verbal',
        currentPassword: password,
        currentCode: code
      });
    },
    { archdioceseId: M.archdioceseId, accountId: M.accounts.leader.id, password: M.password, code: totp(M.totpSecret) }
  );

  // the invited person signs in and answers on My account
  await page.context().clearCookies();
  await page.goto(M.baseUrl + '/index.html');
  await signIn(page, state, M.accounts.leader, M.totpSecret, M.password, M.turnstile);
  await page.goto(M.baseUrl + '/index.html#/account');
  await settle(page, state);
  const panel = page.locator('[data-staff-invitations]');
  await expect(panel).toContainText('Archdiocese staff');
  await expect(panel).toContainText('E2E restriction note');
  await panel.getByRole('button', { name: 'Answer' }).first().click();
  const drawer = page.locator('.drawer');
  await drawer.locator('select[name="accept"]').selectOption('false');
  await drawer.locator('button[type="submit"]').click();
  await expect(panel).toHaveCount(0, { timeout: 15_000 });
});

test('a person not on ParishLife opens the email invitation link, signs up with that email and finds it in My account', async ({
  page,
  browser
}) => {
  test.setTimeout(180_000);
  await client(page, 150);
  const state = watch(page);
  await page.addInitScript(() => localStorage.setItem('pl-lang', 'en'));
  // the other test of this file may have used this window's code for its invitation
  await page.waitForTimeout(31_000 - (Date.now() % 30_000));
  await page.goto(M.baseUrl + '/index.html');
  await signIn(page, state, M.accounts.bishop, M.totpSecret, M.password, M.turnstile);
  await page.waitForTimeout(31_000 - (Date.now() % 30_000));
  const email = `new-staff-${Date.now()}@e2e.example`;
  const invited = await page.evaluate(
    async ({ archdioceseId, email, password, code }) => {
      const call = async (path, body) => {
        const { token } = await (await fetch('/api/auth/csrf')).json();
        const answer = await fetch('/api/' + path, {
          method: body ? 'POST' : 'GET',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': token },
          body: body ? JSON.stringify(body) : undefined
        });
        if (!answer.ok) throw new Error(`${path} ${answer.status} ${await answer.text()}`);
        return answer.json();
      };
      const base = `archdioceses/${archdioceseId}/staff-appointments`;
      const { version } = await call(base + '/scope');
      return call(base, {
        operationId: crypto.randomUUID(),
        scopeVersion: version,
        accountId: null,
        inviteeName: 'Nadim Saliba',
        inviteeEmail: email,
        role: 'ArchdioceseAdmin',
        allows: ['archdiocese.read'],
        denies: [],
        startsAt: new Date().toISOString(),
        reason: 'E2E email invitation',
        evidenceKind: 'Verbal',
        currentPassword: password,
        currentCode: code
      });
    },
    { archdioceseId: M.archdioceseId, email, password: M.password, code: totp(M.totpSecret) }
  );
  expect(invited.claimToken).toBeTruthy();
  expect(invited.accountName).toBe('Nadim Saliba');

  // the invited person, on their own device, opens the link: sign-up with a note about the invitation
  const device = await browser.newContext({ ignoreHTTPSErrors: true });
  const newcomer = await device.newPage();
  await client(newcomer, 151);
  const theirs = watch(newcomer);
  await newcomer.addInitScript(() => localStorage.setItem('pl-lang', 'en'));
  const query = new URLSearchParams({ a: M.archdioceseId, i: invited.id, t: invited.claimToken }).toString();
  await newcomer.goto(M.baseUrl + '/index.html#staff-invite=' + encodeURIComponent(query));
  await expect(newcomer.locator('[data-staff-invite-note]')).toBeVisible();
  await expect(newcomer.locator('[data-tab="signup"]')).toHaveAttribute('aria-pressed', 'true');
  const password = 'a long password of my own choosing';
  await newcomer.locator('input[name="firstName"]').fill('Nadim');
  await newcomer.locator('input[name="lastName"]').fill('Saliba');
  await newcomer.locator('input[name="email"]').fill(email);
  await newcomer.locator('input[name="password"]').fill(password);
  await newcomer.locator('input[name="confirmPassword"]').fill(password);
  await newcomer.locator('[data-age]').check();
  if (M.turnstile) await turnstileToken(newcomer);
  const before = outboxSize();
  await newcomer.locator('button.auth-submit').click();
  await newcomer.locator('input[name="code"]').fill(await outbox(email, 'ConfirmEmail', before));
  if (M.turnstile) await turnstileToken(newcomer);
  await newcomer.locator('button.auth-submit').click();

  // signed straight in: the invitation is claimed and waits in My account
  await expect(newcomer.locator('#userbtn')).toBeVisible({ timeout: 15_000 });
  const panel = newcomer.locator('[data-staff-invitations]');
  await expect(panel).toContainText('Archdiocese staff', { timeout: 15_000 });
  await expect(panel.getByRole('button', { name: 'Answer' })).toBeVisible();
  expect(theirs.problems, theirs.problems.join('\n')).toEqual([]);
  await device.close();
});
