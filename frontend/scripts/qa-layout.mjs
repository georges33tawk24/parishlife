/* Purpose: a layout check for crowded screens (owner, 29 November 2026: "components are too close, colliding or overlapping").
   It opens the sign-in page, the public site and every portal page each test account may see, at phone, tablet and desktop
   widths, in the installed Chrome, and lists every pair of buttons, links, fields or tabs that overlap or touch (less than
   MIN_GAP pixels apart), text cut off inside its button, and pages wider than the window.
   Main parts: scan (runs in the page: finds the pairs), signIn (the e2e fixture accounts, with their authenticator code), run.
   Use: start the end-to-end host and its Vite server (the e2e-host and e2e-web launch entries), then
     QA_BASE=http://localhost:5175 QA_MANIFEST=/path/to/e2e-manifest.json npm run qa:layout
   It writes test-results/qa-layout.json and prints a summary grouped by the pair of elements, worst first. Nothing is changed. */
import { chromium } from '@playwright/test';
import { createHmac } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';

const BASE = process.env.QA_BASE || 'http://localhost:5175';
const MANIFEST = process.env.QA_MANIFEST ? JSON.parse(readFileSync(process.env.QA_MANIFEST, 'utf8')) : null;
const WIDTHS = (process.env.QA_WIDTHS || '390x844,820x1180,1366x900').split(',').map(x => x.split('x').map(Number));
const ROLES = (process.env.QA_ROLES || 'operator,priest,secretary,treasurer,leader,member').split(',');
const LANGS = (process.env.QA_LANGS || 'en,ar').split(',');
const MIN_GAP = Number(process.env.QA_MIN_GAP || 4); // between controls; two buttons always need 8
const TEXT_GAP = Number(process.env.QA_TEXT_GAP || 3); // between a control and text right under it

/* Runs in the page. Interactive leaves (no interactive child) on the same layer (fixed/sticky or not) are compared in pairs. */
function scan([minGap, textGap]) {
  const SELECTOR =
    'a[href],button,input:not([type=hidden]),select,textarea,[role=button],[role=tab],[role=switch],summary,label.check,label.switch';
  // groups whose parts touch on purpose: segmented controls, tab bars, a field with its prefix, chips, pagination
  // and lists that are rows on purpose: the rail's menu, the phone tab bar, menus, the sign-in/sign-up switch, split buttons
  const JOINED =
    '.seg,.tabs,[role=tablist],.field,.af-box,.chipfield,.pager,.pagination,.btn-group,.mail-folders,.input-group,' +
    'nav,.rail,.mobilebar,.menu,[role=menu],[role=listbox],.auth-tabs,.split,.langtoggle,.bgroup,.stepper,.cms-related-links';
  const visible = el => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false;
      if (n.hidden || n.getAttribute('aria-hidden') === 'true' || n.inert) return false;
    }
    // a closed <details> keeps its contents laid out (Chrome), but they are not shown
    const fold = el.closest('details:not([open])');
    if (fold && !fold.querySelector(':scope > summary')?.contains(el)) return false;
    return !el.closest('.sr-only,.sr,.skip-link');
  };
  const all = [...document.querySelectorAll(SELECTOR)].filter(el => !el.closest('svg') && visible(el));
  const leaves = all.filter(el => !all.some(o => o !== el && el.contains(o)));
  const layerOf = el => {
    for (let n = el; n; n = n.parentElement) {
      const p = getComputedStyle(n).position;
      if (p === 'fixed' || p === 'sticky') return n;
    }
    return null;
  };
  const inText = el =>
    el.tagName === 'A' &&
    getComputedStyle(el).display === 'inline' &&
    el.parentElement.closest('p,li,small,span,td,dd');
  const name = el => {
    const cls = [...el.classList].slice(0, 3).join('.');
    const text = (el.getAttribute('aria-label') || el.textContent || el.value || el.placeholder || '')
      .trim()
      .replace(/\s+/g, ' ');
    return `${el.tagName.toLowerCase()}${cls ? '.' + cls : ''} "${text.slice(0, 32)}"`;
  };
  /* the part of a box that can be seen: cut by every scrolling or clipping box around it (a drawer's body, the portal's
     scrolling area), so what is scrolled out of sight under a fixed bar is not counted as colliding with it */
  const seen = el => {
    let r = el.getBoundingClientRect();
    let [left, top, right, bottom] = [r.left, r.top, r.right, r.bottom];
    for (let n = el.parentElement; n && n !== document.documentElement; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.overflowX !== 'visible' || s.overflowY !== 'visible') {
        const c = n.getBoundingClientRect();
        [left, top, right, bottom] = [
          Math.max(left, c.left),
          Math.max(top, c.top),
          Math.min(right, c.right),
          Math.min(bottom, c.bottom)
        ];
      }
    }
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  };
  const items = leaves
    .map(el => ({ el, r: seen(el), layer: layerOf(el) }))
    .filter(x => x.r.width > 2 && x.r.height > 2);
  const found = [];
  for (let i = 0; i < items.length; i++)
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i],
        b = items[j];
      if (a.layer !== b.layer) continue;
      if (inText(a.el) && inText(b.el)) continue;
      const shared = a.el.parentElement && b.el.parentElement ? a.el.parentElement.closest(JOINED) : null;
      if (shared && shared.contains(b.el)) continue;
      const ix = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left),
        iy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      // two buttons need a clear gap between them (8 px); other controls at least minGap
      const buttons =
        a.el.matches('.btn,.auth-provider,.auth-submit') && b.el.matches('.btn,.auth-passkey,.auth-submit');
      const need = buttons ? Math.max(8, minGap) : minGap;
      let kind = '',
        gap = 0;
      if (ix > 2 && iy > 2) kind = 'overlap';
      else if (iy > Math.min(a.r.height, b.r.height) * 0.5 && -ix < need) [kind, gap] = ['too close side by side', -ix];
      else if (ix > Math.min(a.r.width, b.r.width) * 0.5 && -iy < need) [kind, gap] = ['too close above/below', -iy];
      if (kind)
        found.push({
          kind,
          gap: Math.round(gap * 10) / 10,
          a: name(a.el),
          b: name(b.el),
          y: Math.round(Math.min(a.r.top, b.r.top))
        });
    }
  // whether the middle of the box is what one actually sees there (not covered by a bar or a dialog)
  const onTop = (el, r) => {
    const x = (r.left + r.right) / 2,
      y = (r.top + r.bottom) / 2;
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return true;
    const hit = document.elementFromPoint(x, y);
    return !hit || el.contains(hit) || hit.contains(el);
  };
  // text (a heading, a label, help) drawn over a control
  const texts = [...document.querySelectorAll('h1,h2,h3,h4,p,label,small,.help,.pill,.badge,.label')].filter(
    el => visible(el) && !leaves.some(l => el.contains(l) || l.contains(el))
  );
  for (const t of texts) {
    const r = seen(t),
      layer = layerOf(t);
    for (const c of items)
      if (c.layer === layer) {
        const ix = Math.min(r.right, c.r.right) - Math.max(r.left, c.r.left),
          iy = Math.min(r.bottom, c.r.bottom) - Math.max(r.top, c.r.top);
        if (ix > 3 && iy > 3)
          found.push({ kind: 'text over a control', gap: 0, a: name(t), b: name(c.el), y: Math.round(r.top) });
        // text pressed right under a control (the next field's label, help, a heading)
        else if (
          ix > Math.min(r.width, c.r.width) * 0.5 &&
          r.top >= c.r.bottom - 1 &&
          r.top - c.r.bottom < textGap &&
          onTop(t, r) // text scrolled behind a fixed bar is hidden, not crowded
        )
          found.push({
            kind: 'text pressed under a control',
            gap: Math.round(r.top - c.r.bottom),
            a: name(c.el),
            b: name(t),
            y: Math.round(r.top)
          });
      }
  }
  // text cut off inside a button or pill
  for (const el of document.querySelectorAll('button,.btn,.pill,.tag,[role=tab]'))
    if (visible(el) && el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflow !== 'visible')
      found.push({
        kind: 'text cut off',
        gap: el.scrollWidth - el.clientWidth,
        a: name(el),
        b: '',
        y: Math.round(el.getBoundingClientRect().top)
      });
  // the page (or the portal's scrolling area) wider than the window
  const wide = [
    document.scrollingElement,
    document.querySelector('.well'),
    document.querySelector('.account-auth')
  ].filter(Boolean);
  for (const el of wide)
    if (el.scrollWidth > el.clientWidth + 2)
      found.push({
        kind: 'page wider than the window',
        gap: el.scrollWidth - el.clientWidth,
        a: name(el),
        b: '',
        y: 0
      });
  return found;
}

function totp(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of secret.replace(/=+$/, '').toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac('sha1', key).update(counter).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, '0');
}

async function signIn(page, who) {
  const account = MANIFEST.accounts[who];
  await page.goto(BASE + '/');
  const status = await page.evaluate(
    async ({ username, password, code }) => {
      const j = async (p, o = {}) => {
        const r = await fetch('/api/' + p, { credentials: 'same-origin', ...o });
        return [r.status, await r.json().catch(() => null)];
      };
      const [, c] = await j('auth/csrf');
      const H = { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': c.token };
      const [s, a] = await j('auth/login', {
        method: 'POST',
        headers: H,
        body: JSON.stringify({ username, password })
      });
      if (a?.challenge)
        await j('auth/login/mfa', {
          method: 'POST',
          headers: H,
          body: JSON.stringify({ accountId: a.challenge.accountId, challenge: a.challenge.challenge, code })
        });
      return s;
    },
    { username: account.username, password: MANIFEST.password, code: totp(MANIFEST.totpSecret) }
  );
  await page.goto(BASE + '/');
  await page.waitForTimeout(2500);
  // a super admin starts in Administration: open the test parish so its pages are listed
  await page.evaluate(async () => {
    const { session } = await import('/src/portal/model/api.js');
    const { bus } = await import('/src/portal/model/store.js');
    const parish = session.parishes.find(p => p.name === 'E2E Parish');
    if (parish && session.parishId !== parish.id) await bus.switchParish?.(parish.id);
  });
  await page.waitForTimeout(1500);
  return status;
}

const pagesOf = page =>
  page.evaluate(async () => {
    const { role } = await import('/src/portal/model/store.js');
    return role()
      .nav.filter(n => n[0] === 'l')
      .map(n => n[1]);
  });

async function run() {
  const browser = await chromium.launch({ channel: process.env.QA_CHANNEL || 'chrome' });
  const results = [];
  const look = async (page, where, width) => {
    await page.waitForTimeout(900);
    for (const f of await page.evaluate(scan, [MIN_GAP, TEXT_GAP])) results.push({ where, width, ...f });
  };
  for (const lang of LANGS)
    for (const [w, h] of WIDTHS) {
      const context = await browser.newContext({ viewport: { width: w, height: h }, ignoreHTTPSErrors: true });
      await context.addInitScript(l => localStorage.setItem('pl-lang', l), lang);
      const page = await context.newPage();
      await page.goto(BASE + '/');
      await page.waitForTimeout(1500);
      await look(page, `${lang} sign in`, w);
      await page.click('[data-tab=signup]').catch(() => {});
      await look(page, `${lang} sign up`, w);
      for (const path of ['/public.html', '/landing.html']) {
        await page.goto(BASE + path).catch(() => {});
        await page.waitForTimeout(1500);
        await look(page, `${lang} ${path}`, w);
      }
      await context.close();
    }
  if (MANIFEST)
    for (const who of ROLES) {
      // one sign-in per account; the language and the window size change in place
      const context = await browser.newContext({
        viewport: { width: WIDTHS[0][0], height: WIDTHS[0][1] },
        ignoreHTTPSErrors: true
      });
      const page = await context.newPage();
      await signIn(page, who);
      for (const lang of LANGS) {
        await page.evaluate(l => localStorage.setItem('pl-lang', l), lang);
        await page.reload();
        await page.waitForTimeout(2500);
        for (const [w, h] of WIDTHS) {
          await page.setViewportSize({ width: w, height: h });
          for (const id of await pagesOf(page)) {
            await page.evaluate(route => (location.hash = '#/' + route), id);
            await page.waitForTimeout(1100);
            await look(page, `${lang} ${who} #/${id}`, w);
            // the forms behind the page's own "New…/Add…" buttons (opening a form changes nothing)
            const opens = await page.evaluate(() =>
              [...document.querySelectorAll('.well button, .well a.btn')]
                .filter(
                  b =>
                    b.offsetParent &&
                    /^\s*(\+\s*)?(new|add|create|register|assign|invite|record|grant|جديد|إضافة|إنشاء|تسجيل|إسناد|دعوة|منح)/i.test(
                      b.textContent
                    )
                )
                .slice(0, 4)
                .map((b, i) => (b.dataset.qaOpen = String(i)))
            );
            for (const i of opens) {
              await page.click(`[data-qa-open="${i}"]`, { timeout: 2000 }).catch(() => {});
              await page.waitForTimeout(900);
              const title = await page.evaluate(
                () => document.querySelector('.drawer.open #drawer-title, .modal.open #modal-title')?.textContent || ''
              );
              if (title) await look(page, `${lang} ${who} #/${id} › ${title.trim().slice(0, 40)}`, w);
              await page.keyboard.press('Escape');
              await page.evaluate(() =>
                document.querySelectorAll('[data-close]').forEach(b => b.offsetParent && b.click())
              );
              await page.waitForTimeout(400);
            }
          }
        }
      }
      await context.close();
    }
  await browser.close();
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/qa-layout.json', JSON.stringify(results, null, 1));
  // worst first: the same pair of elements on many pages is one shared rule to fix
  const groups = new Map();
  for (const r of results) {
    const key = `${r.kind} | ${r.a} | ${r.b}`;
    const g = groups.get(key) || { key, n: 0, where: new Set(), widths: new Set() };
    g.n++;
    g.where.add(r.where);
    g.widths.add(r.width);
    groups.set(key, g);
  }
  const sorted = [...groups.values()].sort((a, b) => b.n - a.n);
  console.log(`qa-layout: ${results.length} findings in ${groups.size} kinds`);
  for (const g of sorted.slice(0, Number(process.env.QA_TOP || 80)))
    console.log(
      `${String(g.n).padStart(4)}  ${g.key}  [${[...g.widths].join(',')}]  ${[...g.where].slice(0, 3).join('; ')}`
    );
  process.exitCode = results.length ? 1 : 0;
}

run();
