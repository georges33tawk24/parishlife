/* Purpose: checks that an ended session is never silent (owner, 30 November 2026: after the session expired, the page still
   looked signed in and "Create event" did nothing).
   Main checks: a 401 answer announces "session-ended" once and clears the signed-in user; a save attempted while signed out
   reports why instead of returning quietly; a 401 to the sign-in request itself announces nothing. */
import assert from 'node:assert/strict';
import { mockApi, json, signedIn } from '../mock-api.mjs';

let expired = false,
  operator = false;
const { events } = mockApi(async (method, path) => {
  if (operator && path === 'auth/me') return json(200, { id: 'a1', displayName: 'Operator' });
  if (operator && path === 'me/parishes') return json(200, []);
  if (operator && path === 'me/capacities')
    return json(200, [
      { kind: 'PlatformOperator', parishId: 'P2', scopeName: 'Saint Elias Parish', capabilities: [] },
      { kind: 'PlatformOperator', parishId: 'P3', scopeName: 'Test Parish', capabilities: [] }
    ]);
  if (path === 'auth/login') return json(401, { status: 401, title: 'invalid_credentials', detail: 'No.' });
  if (expired) return json(401, { status: 401, title: 'unauthorized', detail: 'Signed out.' });
  return json(200, { items: [], continuationToken: null });
});

const { session, api, loadSession, selectParish, forgetAccountStorage } = await import('../../src/portal/model/api.js');
const { persist } = await import('../../src/portal/model/persist.js');

signedIn(session, { roles: ['priest'] });
await api('parishes/P/people').catch(() => {});
assert.equal(events.filter(e => e.type === 'session-ended').length, 0, 'a working session announces nothing');

await api('auth/login', 'POST', {}).catch(() => {});
assert.equal(events.filter(e => e.type === 'session-ended').length, 0, 'a refused sign-in is not an ended session');

expired = true;
await api('parishes/P/people').catch(() => {});
await api('parishes/P/households').catch(() => {});
assert.equal(
  events.filter(e => e.type === 'session-ended').length,
  1,
  'the first 401 announces the ended session, once'
);
assert.equal(session.user, null);

const before = events.length;
assert.equal(await persist(), false);
assert.ok(
  events.slice(before).some(e => e.type === 'parish-save-error' && /signed out/i.test(e.detail)),
  'a save while signed out says why'
);
// a reload keeps the parish this tab was working in, a super admin's too (I-14: it went back to Administration); a parish the
// account no longer reaches is not reopened, and after signing out none is
{
  const kept = new Map();
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: k => kept.get(k) ?? null,
      setItem: (k, v) => kept.set(k, String(v)),
      removeItem: k => kept.delete(k)
    }
  });
  expired = false;
  operator = true;
  const reload = async () => {
    session.parishId = null; // the page starts again
    await loadSession();
    return session.parishId;
  };
  assert.equal(await reload(), null, 'a super admin starts in Administration');
  selectParish('P2');
  assert.equal(await reload(), 'P2', 'after a reload the parish is still open');
  selectParish(null);
  assert.equal(await reload(), null, 'back in Administration stays there');
  kept.set('pl-parish', 'P9');
  assert.equal(await reload(), null, 'a parish the account does not reach is not opened');
  selectParish('P3');
  forgetAccountStorage();
  assert.equal(await reload(), null, 'signing out forgets it');
}
console.log('session: all assertions passed');
