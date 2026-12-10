/* Purpose: a super admin removes a duplicate archdiocese through the Organizations page (owner, 30 November 2026: "one cannot
   delete an archdiocese, there are 2 similar and identical ones").
   Main checks: deleting an archdiocese that still holds a church says to move it first; "Move to another archdiocese" moves the
   church with the password and authenticator code; the super admin suspends and reinstates the church (no reason, after
   "Are you sure…?"); the emptied archdiocese, though verified, is then deleted after its own confirmation. */
import { expect } from '@playwright/test';
import { client, manifest, settle, signIn, test, totp, watch } from './support.mjs';

const M = manifest();

test('a super admin moves a church out of a duplicate archdiocese, then deletes the duplicate', async ({ page }) => {
  test.setTimeout(120_000);
  await client(page, 148);
  const state = watch(page);
  await page.addInitScript(() => localStorage.setItem('pl-lang', 'en'));
  await page.goto(M.baseUrl + '/index.html');
  await signIn(page, state, M.accounts.operator, M.totpSecret, M.password, M.turnstile);
  const stamp = String(Date.now()).slice(-6);
  const names = {
    original: `E2E Archdiocese ${stamp}`,
    duplicate: `E2E Archeparchy ${stamp}`,
    church: `E2E Moved Church ${stamp}`
  };

  // two verified archdioceses and a church under the second, as when the same archdiocese was registered twice
  await page.evaluate(async n => {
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
    const verified = async name => {
      const made = await call('archdioceses', { operationId: crypto.randomUUID(), name, locality: 'Beirut' });
      const { version } = await call('administration/archdiocese-verifications/' + made.id);
      await call(`archdioceses/${made.id}/verify`, {
        operationId: crypto.randomUUID(),
        version,
        evidenceReference: 'e2e'
      });
      return made.id;
    };
    await verified(n.original);
    const duplicate = await verified(n.duplicate);
    await call('parishes', {
      operationId: crypto.randomUUID(),
      name: n.church,
      locality: 'Beirut',
      contact: 'e2e',
      archdioceseId: duplicate
    });
  }, names);

  // the Organizations page read its lists at sign-in: read them again
  await page.reload();
  await page.evaluate(() => (location.hash = '#/workspace'));
  const more = name => page.getByRole('button', { name: 'More actions · ' + name });
  const pick = label => page.getByRole('menuitem', { name: label });

  // still holding its church: told to move it first, nothing deleted
  await more(names.duplicate).click();
  await pick('Delete archdiocese').click();
  await expect(page.getByText('Move its churches first')).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).last().click();

  // the church moves to the original, confirmed with the password and a fresh authenticator code
  await more(names.church).click();
  await pick('Move to another archdiocese').click();
  const drawer = page.locator('form', { has: page.locator('[name="currentPassword"]') });
  await drawer.locator('select[name="archdioceseId"]').selectOption({ label: names.original });
  await drawer.locator('[name="reason"]').fill('The same archdiocese was registered twice');
  await drawer.locator('[name="currentPassword"]').fill(M.password);
  await drawer.locator('[name="currentCode"]').fill(totp(M.totpSecret, Date.now() + 30_000));
  await drawer.getByRole('button', { name: 'Move' }).click();
  await expect(page.locator('tr', { hasText: names.church })).toContainText(names.original);

  // the super admin suspends the church and reinstates it from its Operating status, with no reason and after "Are you sure…?"
  // (owner, 2 December 2026: this said "The requested resource is unavailable")
  for (const [choice, yes, shown] of [
    ['Suspend', 'Yes, suspend', 'Suspended'],
    ['Reinstate', 'Yes, reinstate', 'Active']
  ]) {
    await more(names.church).click();
    await pick('Operating status').click();
    const status = page.locator('form', { has: page.locator('[name="action"]') });
    await status.getByRole('radio', { name: new RegExp('^' + choice) }).check();
    await status.getByRole('button', { name: 'Save' }).click();
    await status.getByRole('button', { name: yes }).click();
    await expect(page.locator('tr', { hasText: names.church })).toContainText(shown);
  }

  // now empty: the verified duplicate is deleted
  await more(names.duplicate).click();
  await pick('Delete archdiocese').click();
  // the reason is optional and the form asks "Are you sure…?" before deleting (owner, 2 December 2026)
  const remove = page.locator('form', { has: page.locator('[name="reason"]') });
  await remove.getByRole('button', { name: 'Delete' }).click();
  await expect(remove.locator('[data-confirm-question]')).toContainText('Are you sure');
  await remove.getByRole('button', { name: 'Yes, delete' }).click();
  await expect(more(names.duplicate)).toHaveCount(0);
  await expect(more(names.original)).toBeVisible();
  await settle(page, state);
});
