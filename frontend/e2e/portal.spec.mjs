/* Purpose: the signed-in end-to-end tests. Against the real API (test-only host, isolated storage), each
   fixture role signs in through the real sign-in screen and opens every screen its menu offers, first in
   English and then in Arabic (right to left); the public pages are opened signed out.
   Then the visitor and the priest sign out from the user menu, and the session must be gone. Google sign-up with a
   stand-in client posts once for a double press and reaches Google; a failed check comes back to the sign-in screen.
   Main checks: no page errors, no 5xx or 400 API responses, no "not connected" screen, the expected
   menu entries for each role, and dir="rtl" in Arabic. 403/404 answers are listed, not failed: the API
   answers 404 for records a role may not see. */
import { expect } from '@playwright/test';
import { NOT_CONNECTED, manifest, settle, signIn, test, turnstileToken, watch } from './support.mjs';

const M = manifest();

/* Boxes stacked with no space between them (owner, 1 December 2026: "fix all those spacing issues in the whole project"): an
   alert, card or panel flush against the visible box above or below it, or spaced twice (its container's gap plus its own
   margin). Returns one line per finding. */
const spacing = page =>
  page.evaluate(() => {
    const shown = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const near = (el, step) => {
      for (let x = el[step]; x; x = x[step]) if (shown(x)) return x;
      return null;
    };
    const name = el => (el.innerText || el.className || el.tagName).replace(/\s+/g, ' ').trim().slice(0, 50);
    const out = [];
    for (const box of document.querySelectorAll('.alert, .card, .panel')) {
      if (!shown(box) || !box.parentElement) continue;
      const r = box.getBoundingClientRect(),
        parent = getComputedStyle(box.parentElement),
        gap = /flex|grid/.test(parent.display) ? parseFloat(parent.rowGap) || 0 : 0;
      for (const [other, above] of [
        [near(box, 'previousElementSibling'), true],
        [near(box, 'nextElementSibling'), false]
      ]) {
        if (!other) continue;
        const o = other.getBoundingClientRect();
        if (o.right <= r.left || o.left >= r.right || o.height === 0) continue; // side by side, or empty
        const space = Math.round(above ? r.top - o.bottom : o.top - r.bottom);
        if (space < 0) continue; // overlapping layouts (grids, sticky bars) are not this check's business
        if (space < 6) out.push(`"${name(box)}" is ${space}px from "${name(other)}" ${above ? 'above' : 'below'} it`);
        else if (gap && space >= gap + 10) out.push(`"${name(box)}" has its container's gap and a margin (${space}px)`);
      }
    }
    return [...new Set(out)];
  });

/* Screens each role's menu must offer (a subset; the test opens everything the menu shows). */
const EXPECTED = {
  operator: ['#/workspace', '#/account'],
  bishop: ['#/oversight', '#/account'],
  priest: ['#/dashboard', '#/people', '#/sacraments', '#/account'],
  secretary: ['#/people', '#/account'],
  treasurer: ['#/finance', '#/account'],
  leader: ['#/account'],
  member: ['#/activity', '#/account'],
  visitor: ['#/account']
};

/* Each test is its own client for the API's per-address rate limits (the test host reads X-E2E-Client),
   as separate people on separate devices would be. Only requests to the host carry it: fonts and other
   third-party requests would reject the unknown header. */
const client = (page, n) =>
  page.context().route(
    url => url.origin === M.baseUrl,
    route => route.continue({ headers: { ...route.request().headers(), 'x-e2e-client': '10.0.0.' + n } })
  );

test('public pages load signed out', async ({ page }) => {
  await client(page, 2);
  const state = watch(page);
  const legal = ['/privacy.html', '/terms.html', '/privacy.html?lang=ar', '/terms.html?lang=ar'];
  for (const path of ['/', '/public.html', '/landing.html', ...legal, '/index.html']) {
    state.where = path;
    const response = await page.goto(M.baseUrl + path);
    // served by the API's own hosting (UseParishLifeFrontend), as in production; a blocked resource is a console error
    expect(response.headers()['content-security-policy'], path).toContain("default-src 'self'");
    expect(response.headers()['cache-control'], path).toBe('no-cache');
    await settle(page, state);
    if (legal.includes(path)) {
      // approved text (no placeholder left); one language shows at a time
      const ar = path.endsWith('lang=ar');
      await expect(page.locator('html')).toHaveAttribute('dir', ar ? 'rtl' : 'ltr');
      await expect(page.locator(`main section[lang="${ar ? 'ar' : 'en'}"]`)).toBeVisible();
      await expect(page.locator(`main section[lang="${ar ? 'en' : 'ar'}"]`)).toBeHidden();
      expect(await page.locator('body').innerText()).not.toContain('[OWNER');
    }
  }
  await expect(page.locator('input[name="username"]')).toBeVisible();
  // With Turnstile on, the widget loads under the page policy and gives the sign-in form a token.
  if (M.turnstile) await turnstileToken(page);
  expect(state.problems, state.problems.join('\n')).toEqual([]);
});

for (const role of Object.keys(EXPECTED)) {
  test(`${role}: signs in and opens every screen in English and Arabic`, async ({ page }, info) => {
    const account = M.accounts[role];
    await client(page, 10 + Object.keys(EXPECTED).indexOf(role));
    const state = watch(page);
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('e2e-lang-set')) {
        localStorage.setItem('pl-lang', 'en');
        sessionStorage.setItem('e2e-lang-set', '1');
      }
    });
    await page.goto(M.baseUrl + '/index.html');
    await signIn(page, state, account, M.totpSecret, M.password, M.turnstile);

    const hrefs = [
      ...new Set(await page.locator('nav.rail-nav a[href^="#/"]').evaluateAll(a => a.map(x => x.getAttribute('href'))))
    ];
    info.annotations.push({ type: 'menu', description: hrefs.join(' ') });
    for (const wanted of EXPECTED[role]) expect(hrefs, `${role} menu`).toContain(wanted);

    for (const lang of ['en', 'ar']) {
      if (lang === 'ar') {
        await page.evaluate(() => localStorage.setItem('pl-lang', 'ar'));
        await page.reload();
        await page.locator('nav.rail-nav').waitFor();
        await settle(page, state);
      }
      await expect(page.locator('html')).toHaveAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
      for (const href of hrefs) {
        state.where = `${role} ${lang} ${href}`;
        await page.evaluate(h => (location.hash = h), href);
        await settle(page, state);
        for (const finding of await spacing(page)) state.problems.push(`[${state.where}] spacing: ${finding}`);
        const text = await page.locator('body').innerText();
        const at = text.indexOf(NOT_CONNECTED);
        if (at >= 0)
          state.problems.push(
            `[${state.where}] shows "not connected": …${text.slice(Math.max(0, at - 200), at + 80).replace(/\s+/g, ' ')}…`
          );
      }
    }

    await info.attach('api-403-404.txt', { body: state.notes.join('\n') || 'none', contentType: 'text/plain' });
    expect(state.problems, state.problems.join('\n')).toEqual([]);
  });
}

/* Google sign-up with a stand-in client (the test host's): pressing the button twice in a row sends one form post, and
   the page policy lets the API's redirect reach Google (form-action once blocked it, so a press did nothing). The trip
   ends at Google, which rejects the made-up client; nothing is signed in. */
test('Google sign-up: a double press posts once and reaches Google', async ({ page }) => {
  await client(page, 40);
  const posts = [];
  page.on('request', r => {
    if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/auth/external/google/sign-up') posts.push(r);
  });
  await page.goto(M.baseUrl + '/index.html?signup');
  const googleButton = page.locator('[data-external="google"]');
  await expect(googleButton).toBeVisible();
  // Passkey (sign-in only), Google and Microsoft sit on one row, logo and name only.
  await expect(googleButton).toHaveText('Google');
  await expect(googleButton).toHaveAccessibleName('Sign up with Google');
  // Without the email form's box ticked, Google asks the 13+ question once, in one tap (the API refuses sign-up without it).
  await googleButton.click();
  const button = page.locator('[data-age-confirm]');
  await expect(button).toBeFocused();
  if (M.turnstile) await turnstileToken(page);
  const google = page.waitForRequest(r => new URL(r.url()).host === 'accounts.google.com', { timeout: 30000 });
  await button.dblclick();
  await button.click({ force: true, timeout: 2000 }).catch(() => {}); // a third, impatient press: disabled or already gone
  const authorize = new URL((await google).url());
  expect(authorize.searchParams.get('client_id')).toBe('e2e-stand-in-client');
  expect(posts).toHaveLength(1);
});

/* "Last used" (lib/last-signin.js): the way this device signed in last time is tagged on its button, kept on this device
   only, and a password sign-in that really entered the portal becomes the new last used (owner, 16 December 2026). */
test('the sign-in screen tags the way this device last signed in', async ({ page }) => {
  await client(page, 42);
  const state = watch(page);
  await page.addInitScript(() => localStorage.setItem('pl-lang', 'en'));
  await page.goto(M.baseUrl + '/index.html');
  await page.evaluate(() => localStorage.setItem('pl-last-signin', 'google'));
  await page.reload();
  const googleButton = page.locator('[data-external="google"]');
  await expect(googleButton.locator('[data-last-used]')).toHaveText('Last used');
  await expect(googleButton).toHaveAccessibleName('Sign in with Google (last used)');
  await expect(page.locator('[data-last-used]')).toHaveCount(1);
  await signIn(page, state, M.accounts.visitor, M.totpSecret, M.password, M.turnstile);
  expect(await page.evaluate(() => localStorage.getItem('pl-last-signin'))).toBe('password');
  expect(state.problems, state.problems.join('\n')).toEqual([]);
});

/* A failed check on that form post comes back to the sign-in screen with a plain message, not a JSON page. */
test('a failed check on a provider form post shows the sign-in screen with a message', async ({ page }) => {
  await client(page, 41);
  const state = watch(page);
  await page.goto(M.baseUrl + '/index.html?external=check-failed');
  await expect(page.locator('[data-error]')).toContainText('security check did not go through');
  await expect(page.locator('input[name="username"]')).toBeVisible();
  expect(new URL(page.url()).searchParams.has('external')).toBe(false);
  expect(state.problems, state.problems.join('\n')).toEqual([]);
});

/* Signing out from the user menu ends the session on the API. Both menus are covered: the member menu
   (visitor) and the staff menu (priest). A sign-out that never sent auth/logout once froze the tab. */
for (const [role, n] of [
  ['visitor', 30],
  ['priest', 31]
]) {
  test(`${role}: signs out from the user menu and the session is gone`, async ({ page }) => {
    await client(page, n);
    const state = watch(page);
    await page.goto(M.baseUrl + '/index.html');
    await signIn(page, state, M.accounts[role], M.totpSecret, M.password, M.turnstile);

    state.where = `${role} sign-out`;
    await page.locator('#userbtn').click();
    const logout = page.waitForResponse(r => new URL(r.url()).pathname === '/api/auth/logout', { timeout: 15000 });
    await page.locator('[data-u="signout"]').click();
    expect((await logout).status()).toBe(204);
    await expect(page.locator('input[name="username"]')).toBeVisible();

    // The cookie no longer signs anything in, even after a reload.
    expect(await page.evaluate(() => fetch('/api/auth/me').then(r => r.status))).toBe(401);
    await page.reload();
    await expect(page.locator('input[name="username"]')).toBeVisible();
    await expect(page.locator('nav.rail-nav')).toHaveCount(0);
    expect(state.problems, state.problems.join('\n')).toEqual([]);
  });
}
