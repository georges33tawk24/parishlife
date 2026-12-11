/* Purpose: the Archdiocese page in the browser: the bishop's calendar and the people who prepare it, the sacrament checklists and
   the billing representative.
   Main checks: the bishop types and pastes days, saves a draft, finds it kept after leaving the page, approves it and starts a
   correction; names a delegate, who then sees the page and may prepare but not approve; sets, clears and sets again a checklist;
   names the billing representative. A member sees no such page. Everything it creates is removed or harmless to other tests. */
import { expect } from '@playwright/test';
import { client, manifest, settle, signIn, test, watch } from './support.mjs';

const M = manifest();
// the second test looks at what the first one named
test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 20_000 });
const open = async (page, state, account, n) => {
  await client(page, n);
  await page.addInitScript(() => localStorage.getItem('pl-lang') || localStorage.setItem('pl-lang', 'en'));
  await page.goto(M.baseUrl + '/index.html');
  await signIn(page, state, M.accounts[account], M.totpSecret, M.password, M.turnstile);
};
const at = (page, hash) => page.evaluate(h => (location.hash = h), hash);

test('the bishop sets the calendar, checklists and billing representative, and a delegate only prepares', async ({
  page,
  browser
}) => {
  test.setTimeout(240_000);
  const state = watch(page);
  await open(page, state, 'bishop', 181);

  // the menu item, then the calendar
  await page.locator('.navgroup-toggle', { hasText: 'Administration' }).click();
  await page.locator('a.navitem[href="#/archdiocese"]').click();
  await expect(page.getByRole('heading', { name: 'E2E Archdiocese' })).toBeVisible();
  await expect(page.getByText('No calendar yet.')).toBeVisible();
  await expect(page.getByText("isn't connected")).toHaveCount(0);
  await page.locator('[data-calendar-new]').click();
  const editor = page.locator('[data-calendar-editor]');
  await editor.locator('[name="rite"]').fill('E2E rite');
  await editor.locator('[name="year"]').fill('2027');
  await editor.locator('[name="validFrom"]').fill('2027-01-01');
  await editor.locator('[name="validTo"]').fill('2027-12-31');
  await editor.locator('[name="source"]').fill('E2E source');
  await editor.locator('[name="versionLabel"]').fill('First');
  await editor.locator('[name="allows"][value="false"]').check();

  // one day typed; a date outside the calendar is refused in the form
  await page.locator('[data-day-add]').click();
  const form = page.locator('.drawer form');
  await form.locator('[name="en"]').fill('E2E first day');
  await form.locator('[name="date"]').fill('2028-01-06');
  await form.getByRole('button', { name: 'Done' }).click();
  await expect(form.locator('.help-error')).toContainText('Choose a date');
  await form.locator('[name="date"]').fill('2027-01-06');
  await form.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('[data-day]')).toHaveCount(1);

  // the rest pasted: a repeat is left out, a bad line is named
  await page.locator('[data-day-paste]').click();
  await form
    .locator('textarea')
    .fill('6/1/2027\tE2E first day\n15/8/2027\tE2E second day\tاليوم الثاني\tFeast\nsoon\tE2E unclear');
  await expect(form.getByText('1 already in the calendar.')).toBeVisible();
  await expect(form.getByText('Line 3: the date is not clear')).toBeVisible();
  await page.screenshot({ path: 'test-results/look/arch-paste.png' });
  await form.locator('[data-paste-add]').click();
  await expect(page.locator('[data-day]')).toHaveCount(2);

  // leaving the page before saving loses nothing
  await at(page, '#/account');
  await settle(page, state);
  await at(page, '#/archdiocese/calendar');
  await expect(page.locator('[data-day]')).toHaveCount(2);
  await page.screenshot({ path: 'test-results/look/arch-editor.png', fullPage: true });
  await page.locator('[data-calendar-save]').click();
  await expect(page.getByText('All saved.')).toBeVisible();
  await editor.getByRole('button', { name: 'Back' }).click();

  // a delegate, found by name
  await page.locator('[data-delegate-add]').click();
  await page.locator('[data-account-search] input[type="search"]').fill('e2e secretary');
  await page.locator('[data-account-matches] button', { hasText: 'E2E Secretary' }).click();
  await page.locator('.drawer form').getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('[data-delegate]')).toContainText('E2E Secretary');
  await settle(page, state);
  await page.screenshot({ path: 'test-results/look/arch-list.png', fullPage: true });

  // the delegate sees the page, only the calendar of it, and cannot approve
  const other = await browser.newContext({ ignoreHTTPSErrors: true });
  const secretary = await other.newPage();
  const theirs = watch(secretary);
  await open(secretary, theirs, 'secretary', 182);
  await secretary.locator('a[href="#/archdiocese"]').first().waitFor({ state: 'attached' });
  await at(secretary, '#/archdiocese');
  const row = secretary.locator('[data-calendar]');
  await expect(row).toContainText('E2E rite');
  await expect(row.getByRole('button', { name: 'Edit' })).toBeVisible();
  await expect(row.getByRole('button', { name: 'Approve' })).toHaveCount(0);
  await expect(secretary.locator('[data-delegate-add]')).toHaveCount(0);
  await expect(secretary.locator('[data-arch-tab]')).toHaveCount(0);
  await settle(secretary, theirs);
  expect(theirs.problems).toEqual([]);
  await other.close();

  // approved, then corrected by a new version; the correction is left unsaved and dropped
  const mine = page.locator('[data-calendar]');
  await mine.getByRole('button', { name: 'Approve' }).click();
  await page.locator('.drawer form').getByRole('button', { name: 'Approve' }).click();
  await expect(mine).toContainText('Approved');
  await mine.getByRole('button', { name: 'Correct' }).click();
  await expect(editor.locator('[name="rite"]')).toHaveAttribute('readonly', '');
  await editor.locator('[name="versionLabel"]').fill('Second');
  await editor.getByRole('button', { name: 'Back' }).click();
  await page.locator('.drawer form').getByRole('button', { name: 'Leave' }).click();
  await mine.getByRole('button', { name: 'Withdraw' }).click();
  await page.locator('.drawer form textarea').fill('E2E finished');
  await page.locator('.drawer form').getByRole('button', { name: 'Withdraw' }).click();
  await expect(mine).toContainText('Withdrawn');

  // the delegate is removed again
  await page.locator('[data-delegate]').getByRole('button', { name: 'Remove' }).click();
  await page.locator('.drawer form').getByRole('button', { name: 'Remove' }).click();
  await expect(page.locator('[data-delegate]')).toHaveCount(0);

  // a checklist: set, kept while looking at another sacrament, cleared, set again, cleared
  await page.locator('[data-arch-tab="checklists"]').click();
  await page.locator('[data-sacrament="Anointing"]').click();
  const list = page.locator('[data-checklist="Anointing"]');
  const add = async text => {
    await page.locator('[data-item-add]').click();
    await list
      .getByLabel(/^In English/)
      .last()
      .fill(text);
  };
  await add('E2E first');
  await add('E2E second');
  await page.locator('[data-sacrament="Marriage"]').click();
  await page.locator('[data-sacrament="Anointing"]').click();
  await list.getByRole('button', { name: 'Move up 2' }).click();
  await page.locator('[data-checklist-save]').click();
  await expect(list.getByText('In use in every parish')).toBeVisible();
  await expect(list.getByLabel('In English 1')).toHaveValue('E2E second');
  await page.screenshot({ path: 'test-results/look/arch-checklist.png', fullPage: true });
  const clear = async () => {
    while (await list.getByRole('button', { name: 'Remove 1' }).count())
      await list.getByRole('button', { name: 'Remove 1' }).click();
    await page.locator('[data-checklist-save]').click();
    await expect(list.getByText('This clears the list.')).toBeVisible();
    await page.locator('[data-checklist-save]').click();
    await expect(list.getByText('No list yet')).toBeVisible();
  };
  await clear();
  await add('E2E again');
  await page.locator('[data-checklist-save]').click();
  await expect(list.getByText('In use in every parish')).toBeVisible();
  await clear();

  // the billing representative
  await page.locator('[data-arch-tab="billing"]').click();
  await expect(page.locator('[data-rep="default"]')).toBeVisible();
  await page.locator('[data-rep-set]').click();
  await page.locator('[data-account-search] input[type="search"]').fill('e2e treasurer');
  await page.locator('[data-account-matches] button', { hasText: 'E2E Treasurer' }).click();
  await page.locator('.drawer form').getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('[data-rep="named"]')).toContainText('E2E Treasurer');
  await settle(page, state);
  await page.screenshot({ path: 'test-results/look/arch-billing.png', fullPage: true });

  // a phone, and Arabic
  await page.setViewportSize({ width: 375, height: 812 });
  await at(page, '#/archdiocese/checklists');
  await page.locator('[data-item-add]').click();
  for (const x of await page.locator('.toast button').all()) await x.click().catch(() => {});
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: 'test-results/look/arch-phone.png', fullPage: true });
  await page.evaluate(() => localStorage.setItem('pl-lang', 'ar'));
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto(M.baseUrl + '/index.html#/archdiocese/calendar');
  await page.reload();
  await expect(page.getByText('الروزنامة الطقسية').first()).toBeVisible();
  await settle(page, state);
  await page.screenshot({ path: 'test-results/look/arch-ar.png', fullPage: true });
  expect(state.problems).toEqual([]);
});

test('the billing representative sees their part, and a member sees no archdiocese page', async ({ page, browser }) => {
  const state = watch(page);
  await open(page, state, 'treasurer', 183);
  await page.locator('a[href="#/archdiocese"]').first().waitFor({ state: 'attached' });
  await at(page, '#/archdiocese');
  await expect(page.locator('[data-rep="named"]')).toContainText('You');
  await expect(page.locator('[data-rep-set]')).toHaveCount(0);
  await expect(page.getByText('Nothing is waiting.')).toBeVisible();
  expect(state.problems).toEqual([]);

  const other = await browser.newContext({ ignoreHTTPSErrors: true });
  const member = await other.newPage();
  const theirs = watch(member);
  await open(member, theirs, 'member', 184);
  await settle(member, theirs);
  await expect(member.locator('a[href="#/archdiocese"]')).toHaveCount(0);
  await other.close();
});
