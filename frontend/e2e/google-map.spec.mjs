/* Purpose: the Google map on a parish's public page (owner decision, OWNER-QUESTIONS 24), with Google answered locally.
   Main checks: nothing is asked of Google until "Show map" is pressed; then only Google's map frame opens, with the parish's recorded
   coordinates, the page's language and the site's address (never the page's) as referrer, in English and Arabic, on a phone and by
   keyboard; without a key, Google's keyless map address instead (owner decision, 15 December 2026); no button without recorded
   coordinates, where the plain Google Maps link stays. */
import AxeBuilder from '@axe-core/playwright';
import { expect } from '@playwright/test';
import { client, manifest, settle, test, watch } from './support.mjs';

const M = manifest();
test.use({ serviceWorkers: 'block' }); // the page's own requests are answered below, not a worker's

/* Opens the fixture parish's page as if it had recorded `at`; returns what the page asked of Google. */
async function visit(page, n, { lang = 'en', at = [33.8547, 35.8623], key = true } = {}) {
  await client(page, n);
  const state = watch(page),
    google = [];
  await page.route(/\/api\/public\/parishes(\?|$)/, async route => {
    const response = await route.fetch(),
      body = await response.json();
    for (const p of body.items) if (p.parishId === M.parishId) [p.latitude, p.longitude] = at;
    await route.fulfill({ response, json: body });
  });
  if (!key) await page.route('**/api/public/app/map', route => route.fulfill({ json: { googleMapsKey: null } }));
  await page.context().route(/^https:\/\/[^/]*google/, async route => {
    google.push({ url: new URL(route.request().url()), referer: (await route.request().allHeaders()).referer });
    await route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html lang="en"><title>Map</title><button>Zoom in</button></html>'
    });
  });
  state.where = lang;
  await page.goto(`${M.baseUrl}/public.html?parish=${M.parishId}&lang=${lang}`);
  await expect(page.locator('#contact')).toBeVisible({ timeout: 15000 });
  await settle(page, state);
  return { state, google };
}

for (const [lang, show, hide, n] of [
  ['en', 'Show map', 'Hide map', 211],
  ['ar', 'أظهر الخريطة', 'أخفِ الخريطة', 212]
])
  test(`the map opens only when asked, by keyboard, on a phone (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const { state, google } = await visit(page, n, { lang });
    const button = page.getByRole('button', { name: show });
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('iframe')).toHaveCount(0);
    expect(google).toEqual([]);

    await button.focus();
    await page.keyboard.press('Enter');
    const open = page.getByRole('button', { name: hide });
    await expect(open).toBeFocused();
    await expect(open).toHaveAttribute('aria-expanded', 'true');
    await expect(page.frameLocator('.gmap iframe').getByRole('button', { name: 'Zoom in' })).toBeVisible();
    expect(google.length).toBe(1);
    const [{ url, referer }] = google;
    expect(url.origin + url.pathname).toBe('https://www.google.com/maps/embed/v1/place');
    expect([url.searchParams.get('q'), url.searchParams.get('language')]).toEqual(['33.8547,35.8623', lang]);
    expect(url.searchParams.get('key')).toBeTruthy();
    expect(referer).toBe(M.baseUrl + '/'); // Google checks the key by this; it must not name the parish's page
    // the next Tab goes into the map
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement.tagName)).toBe('IFRAME');
    // the map fits the phone
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    const box = await page.locator('.gmap iframe').boundingBox();
    expect(box.x >= 0 && box.x + box.width <= 375 && box.height >= 250).toBe(true);
    // our part only: what is inside the frame is the stand-in's
    const axe = await new AxeBuilder({ page }).include('.gmap').options({ iframes: false }).analyze();
    expect(axe.violations.map(v => v.id)).toEqual([]);

    await open.press('Enter');
    await expect(page.locator('iframe')).toHaveCount(0);
    await expect(page.locator('#contact a[href^="https://www.google.com/maps/search/"]')).toBeVisible();
    expect(state.problems, state.problems.join('\n')).toEqual([]);
  });

test('without a key the keyless Google map opens instead', async ({ browser }) => {
  for (const [lang, show, n] of [
    ['en', 'Show map', 214],
    ['ar', 'أظهر الخريطة', 216]
  ]) {
    const context = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: 'block' });
    const page = await context.newPage();
    const { state, google } = await visit(page, n, { lang, key: false });
    expect(google).toEqual([]);
    await page.getByRole('button', { name: show }).click();
    await expect(page.frameLocator('.gmap iframe').getByRole('button', { name: 'Zoom in' })).toBeVisible();
    expect(google.length).toBe(1);
    const [{ url, referer }] = google;
    expect(url.origin + url.pathname).toBe('https://www.google.com/maps');
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: '33.8547,35.8623', z: '16', hl: lang, output: 'embed' });
    expect(referer).toBe(M.baseUrl + '/');
    await expect(page.locator('#contact a[href^="https://www.google.com/maps/search/"]')).toBeVisible();
    expect(state.problems, state.problems.join('\n')).toEqual([]);
    await context.close();
  }
});

test('without recorded coordinates only the plain link is there', async ({ page }) => {
  const { state, google } = await visit(page, 213, { at: [null, null] });
  await expect(page.locator('#contact a[href^="https://www.google.com/maps/search/"]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show map' })).toHaveCount(0);
  expect(google).toEqual([]);
  expect(state.problems, state.problems.join('\n')).toEqual([]);
});

/* Evidence for a person to look at, when asked for. */
test('pictures', async ({ page }) => {
  test.skip(!process.env.E2E_SHOTS, 'only when E2E_SHOTS names a folder');
  await page.setViewportSize({ width: 1200, height: 900 });
  await visit(page, 215);
  await page.locator('.gmap').scrollIntoViewIfNeeded();
  await page.locator('#contact').screenshot({ path: process.env.E2E_SHOTS + '/closed.png' });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole('button', { name: 'Show map' }).click();
  await page.locator('#contact').screenshot({ path: process.env.E2E_SHOTS + '/open-phone.png' });
});
