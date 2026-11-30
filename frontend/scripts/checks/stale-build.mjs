/* Purpose: checks the one reload after a deploy removed the script files an open tab still names (owner, 30 November
   2026: "This page could not open … could not be downloaded" happened a lot).
   Main checks: the first failure reloads; a second within a minute does not (no loop); offline never reloads;
   a tab that cannot remember the reload never reloads. */
import assert from 'node:assert/strict';

let reloads = 0,
  store = new Map(),
  blocked = false;
globalThis.window = new EventTarget();
globalThis.location = { reload: () => reloads++ };
globalThis.sessionStorage = {
  getItem: k => {
    if (blocked) throw new Error('blocked');
    return store.get(k) ?? null;
  },
  setItem: (k, v) => {
    if (blocked) throw new Error('blocked');
    store.set(k, v);
  }
};
const online = value =>
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: value }, configurable: true });
online(true);

await import('../../src/lib/stale-build.js');
const fail = () => window.dispatchEvent(new Event('vite:preloadError'));

fail();
assert.equal(reloads, 1, 'the first missing file reloads the tab');
fail();
assert.equal(reloads, 1, 'a second failure within a minute does not reload again');

store = new Map();
online(false);
fail();
assert.equal(reloads, 1, 'offline, it does not reload');

online(true);
blocked = true;
fail();
assert.equal(reloads, 1, 'a tab that cannot remember the reload never reloads');
console.log('stale-build: all assertions passed');
