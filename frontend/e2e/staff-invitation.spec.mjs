/* Purpose: a person the bishop invites as archdiocese staff answers on My account (owner, 3 December 2026: nominees had no screen
   to answer their own invitation).
   Main checks: the bishop invites the leader account (with the password and a fresh authenticator code); the leader signs in,
   sees "Invitations to serve" on My account, declines (accepting would give the shared leader fixture an archdiocese capacity
   other tests do not expect; acceptance itself is covered by the API tests), and the panel disappears once nothing is pending. */
import { expect } from '@playwright/test';
import { client, manifest, settle, signIn, test, totp, watch } from './support.mjs';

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
