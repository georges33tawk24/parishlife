/* Purpose: checks that identical reads in flight at the same moment share one request (owner, 9 December 2026: two overlapping
   parish loads read every sacrament register twice).
   Main checks: two identical GETs at once send one request and each caller gets its own copy (editing one leaves the other as
   the API sent it); once the answer is in, the same GET is sent again (nothing is cached); different paths, writes and a
   failure are not merged wrongly, and a failure reaches every caller; a caller behind a request that never answers still gets
   its own answer. */
import assert from 'node:assert/strict';
import { mockApi, json, signedIn } from '../mock-api.mjs';

const sent = [];
let fail = false,
  stuck = false;
mockApi(async (method, path) => {
  sent.push(`${method} ${path}`);
  if (stuck && method === 'GET') await new Promise(resolve => setTimeout(resolve, 6000)); // a request stuck past STALL
  await new Promise(resolve => setTimeout(resolve, 10)); // still in flight when the second caller asks
  if (fail) return json(500, { status: 500, title: 'server_error', detail: 'No.' });
  return json(200, { items: [{ id: 'r1', name: 'Baptism register' }], continuationToken: null });
});

const { session, api } = await import('../../src/portal/model/api.js');
signedIn(session, { roles: ['priest'] });
const count = path => sent.filter(s => s === `GET ${path}`).length;

const [a, b] = await Promise.all([
  api('parishes/P/sacraments?sacrament=Baptism'),
  api('parishes/P/sacraments?sacrament=Baptism')
]);
assert.equal(count('parishes/P/sacraments?sacrament=Baptism'), 1, 'two identical reads at once send one request');
a.items[0].name = 'edited on one screen';
assert.equal(b.items[0].name, 'Baptism register', 'each caller has its own copy');

await api('parishes/P/sacraments?sacrament=Baptism');
assert.equal(
  count('parishes/P/sacraments?sacrament=Baptism'),
  2,
  'a later read goes to the API again: nothing is cached'
);

await Promise.all([api('parishes/P/sacraments?sacrament=Marriage'), api('parishes/P/sacraments?sacrament=Funeral')]);
assert.equal(
  count('parishes/P/sacraments?sacrament=Marriage') + count('parishes/P/sacraments?sacrament=Funeral'),
  2,
  'different paths are separate'
);

const writes = sent.length;
await Promise.all([api('parishes/P/people', 'POST', { given: 'a' }), api('parishes/P/people', 'POST', { given: 'a' })]);
assert.equal(sent.length - writes, 2, 'writes are never merged');

fail = true;
const results = await Promise.allSettled([api('parishes/P/people'), api('parishes/P/people')]);
assert.equal(count('parishes/P/people'), 1, 'a failing read is still sent once');
assert.ok(
  results.every(r => r.status === 'rejected'),
  'the failure reaches every caller'
);

// a stuck request never holds the next caller: a joined caller still unanswered after STALL (4 s) asks again on its own
fail = false;
stuck = true;
api('parishes/P/households').catch(() => {}); // stuck for 6 s
stuck = false;
const own = await api('parishes/P/households');
assert.equal(own.items.length, 1, 'a caller behind a stuck request still gets its answer');
assert.equal(count('parishes/P/households'), 2, 'by sending its own request');

console.log('api-shared: all assertions passed');
