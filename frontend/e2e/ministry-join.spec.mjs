/* Purpose: browser check that adding people to a ministry from the register reaches the real API (owner, 14 December 2026:
   "why adding people to a ministry is not connected to the backend").
   Main checks, as the priest: the new-person form's ticked group, the person page's "Edit memberships" and the people list's
   bulk "Add to group" each send a join request with the recorded evidence that the API accepts (200), say so, and never show
   the "not connected" message. */
import { expect } from '@playwright/test';
import { client, manifest, settle, signIn, test, watch } from './support.mjs';

const M = manifest();
const letters = n =>
  Array.from({ length: n }, () => 'abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 26)]).join('');
const joinRequest = (page, personId) =>
  page.waitForResponse(
    r =>
      r.request().method() === 'POST' &&
      new URL(r.url()).pathname.endsWith(`/ministries/${M.ministryId}/applications`) &&
      (!personId || r.request().postDataJSON()?.personId === personId)
  );

/* Fills the new-person drawer with a fresh name; returns the family name. */
async function newPerson(page, state, tickGroup) {
  await page.evaluate(() => (location.hash = '#/people'));
  await settle(page, state);
  const family = 'Join' + letters(6);
  await page.locator('[data-split="newp"]').click();
  await page.locator('#pf_given').fill('Maya');
  await page.locator('#pf_family').fill(family);
  await page.locator('#pf_givenAr').fill('مايا');
  await page.locator('#pf_familyAr').fill('حداد');
  if (tickGroup) {
    await page.locator(`#newgroup-${M.ministryId}`).check();
    // a ticked group without evidence is refused before anything is saved
    await page.locator('#person-save').click();
    await expect(page.getByText('Record the evidence for the groups').first()).toBeVisible();
    await page.locator('#group-join-evidence').fill('Asked in person at the parish office');
  }
  return family;
}

const personIdFromUrl = page => decodeURIComponent(new URL(page.url()).hash.replace('#/person/', '').split(/[/?]/)[0]);

test('adding people to a ministry from the register sends join requests to the API', async ({ page }) => {
  await client(page, 150);
  const state = watch(page);
  await page.goto(M.baseUrl + '/index.html');
  await signIn(page, state, M.accounts.priest, M.totpSecret, M.password, M.turnstile);
  await settle(page, state);

  // 1. the new-person form, with the fixture ministry ticked
  await newPerson(page, state, true);
  const fromForm = joinRequest(page);
  await page.locator('#person-save').click();
  const first = await fromForm;
  expect(first.status()).toBe(200);
  expect(first.request().postDataJSON()).toMatchObject({
    kind: 'Join',
    representationEvidence: 'Asked in person at the parish office'
  });
  await page.locator('[data-person-record]').waitFor();
  expect(first.request().postDataJSON().personId).toBe(personIdFromUrl(page));
  await expect(page.getByText('Join requests created').first()).toBeVisible();
  await settle(page, state);

  // 2. the person page's "Edit memberships"
  await newPerson(page, state, false);
  await page.locator('#person-save').click();
  await page.locator('[data-person-record]').waitFor();
  await settle(page, state);
  const second = personIdFromUrl(page);
  await page.evaluate(id => (location.hash = `#/person/${id}/groups`), second);
  await settle(page, state);
  await page.locator('#edit-person-groups').click();
  await page.locator(`[data-group-choice][value="${M.ministryId}"]`).check();
  await page.locator('#group-review').click();
  await page.locator('#group-confirm').click();
  await expect(page.getByText('Record the evidence').first()).toBeVisible();
  await page.locator('#group-join-evidence').fill('Signed the ministry form on 14 December');
  const fromPage = joinRequest(page, second);
  await page.locator('#group-confirm').click();
  expect((await fromPage).status()).toBe(200);
  await expect(page.getByText('Join requests created').first()).toBeVisible();
  await settle(page, state);

  // 3. the people list's bulk "Add to group"
  const family = await newPerson(page, state, false);
  await page.locator('#person-save').click();
  await page.locator('[data-person-record]').waitFor();
  const third = personIdFromUrl(page);
  await page.evaluate(() => (location.hash = '#/people'));
  await settle(page, state);
  await page.locator('#psearch').fill(family);
  const row = page.locator(`tr[data-ri-p="${third}"] input[data-row]`);
  await expect(page.locator('tr[data-ri-p]')).toHaveCount(1); // the search has filtered the register
  await settle(page, state);
  await row.check();
  await expect(page.locator('[data-act="bulk-group"]')).toBeVisible();
  await page.locator('[data-act="bulk-group"]').click();
  // the fixture parish has one ministry; joinRequest only matches a request to that ministry
  await expect(page.getByRole('menuitem')).toHaveCount(1);
  await page.getByRole('menuitem').click();
  await page.locator('#group-join-evidence').fill('Phoned the office to join');
  const fromList = joinRequest(page, third);
  await page.locator('#group-join-send').click();
  expect((await fromList).status()).toBe(200);
  await expect(page.getByText('Join requests created').first()).toBeVisible();

  expect(state.problems, state.problems.join('\n')).toEqual([]);
});
