/* Purpose: checks that an ended session is never silent (owner, 30 November 2026: after the session expired, the page still
   looked signed in and "Create event" did nothing).
   Main checks: a 401 answer announces "session-ended" once and clears the signed-in user; a save attempted while signed out
   reports why instead of returning quietly; a 401 to the sign-in request itself announces nothing. */
import assert from 'node:assert/strict';
import { mockApi, json, signedIn } from '../mock-api.mjs';

let expired = false;
const { events } = mockApi(async (method, path) => {
  if (path === 'auth/login') return json(401, { status: 401, title: 'invalid_credentials', detail: 'No.' });
  if (expired) return json(401, { status: 401, title: 'unauthorized', detail: 'Signed out.' });
  return json(200, { items: [], continuationToken: null });
});

const { session, api } = await import('../../src/portal/model/api.js');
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
console.log('session: all assertions passed');
