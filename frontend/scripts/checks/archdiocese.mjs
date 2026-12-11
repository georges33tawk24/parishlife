/* Purpose: checks the archdiocese page's calls (model/modules/archdiocese.js) against an in-memory stand-in: the routes and
   bodies of the calendar, delegates, checklist and billing representative calls, what an account with no duty sees, and the
   reading of calendar days pasted from a spreadsheet (day-first dates, column names, lines left out and why). */
import assert from 'node:assert/strict';
import { mockApi, json } from '../mock-api.mjs';

const A = '22222222-2222-4222-8222-222222222222',
  C = '33333333-3333-4333-8333-333333333333',
  U = '55555555-5555-4555-8555-555555555555';
let duties = [];
const { sent } = mockApi((method, path) => {
  if (path === 'me/archdiocese-duties')
    return duties ? json(200, duties) : json(403, { status: 403, title: 'forbidden' });
  if (path === `archdioceses/${A}/payer-transfers`)
    return json(404, { status: 404, title: 'not_found', detail: 'The requested resource is unavailable.' });
  return json(200, {});
});
const api = await import('../../src/portal/model/api.js');
const X = await import('../../src/portal/model/modules/archdiocese.js');
const last = () => sent.at(-1);

// the menu: no duty, a duty, and a refusal that must not break the sign-in
assert.equal(await X.loadDuties(), false);
duties = [{ archdioceseId: A, name: 'Test', calendarDelegate: true, billingRepresentative: false }];
assert.equal(await X.loadDuties(), true);
assert.equal(api.session.archDuties[0].archdioceseId, A);
duties = null;
assert.equal(await X.loadDuties(), false);

await X.listCalendars(A);
await X.saveCalendar(A, C, { version: null, entries: [] });
assert.deepEqual([last()[0], last()[1]], ['PUT', `archdioceses/${A}/liturgical-calendars/${C}`]);
assert.match(last()[2].operationId, /^[0-9a-f-]{36}$/);
await X.actCalendar(A, C, 'v1', 'approve', '  ');
assert.deepEqual(
  [last()[1], last()[2].version, last()[2].action, last()[2].reason],
  [`archdioceses/${A}/liturgical-calendars/${C}/actions`, 'v1', 'approve', null]
);
await X.getDelegates(A);
await X.saveDelegates(A, null, [U]);
assert.deepEqual(
  [last()[1], last()[2].version, last()[2].accounts, last()[2].accountIds],
  [`archdioceses/${A}/liturgical-calendars/delegates`, null, [], [U]]
);
await X.listChecklists(A);
await X.saveChecklist(A, {
  sacrament: 'Baptism',
  version: '',
  items: [{ key: 'k1', label: ' Class ', labelAr: '' }],
  block: true
});
assert.deepEqual(
  [last()[1], last()[2].version, last()[2].items, last()[2].blockSchedulingUntilMet],
  [`archdioceses/${A}/sacrament-requirements`, null, [{ key: 'k1', label: 'Class', labelAr: null }], true]
);
assert.match(X.newKey(), /^[A-Za-z0-9_]{1,60}$/);
await X.getRepresentative(A);
await X.setRepresentative(A, 'v2', U);
assert.deepEqual([last()[0], last()[1], last()[2].accountId], ['PUT', `archdioceses/${A}/billing-representative`, U]);
assert.equal(await X.waitingTransfers(A), null, 'anyone but the representative sees no list');

// pasted days
assert.deepEqual(['6/1/2027', '06.01.2027', '2027-1-6', '31/2/2027', 'Easter', ''].map(X.readDate), [
  '2027-01-06',
  '2027-01-06',
  '2027-01-06',
  '',
  '',
  ''
]);
const pasted = X.parseDays(
  [
    'Date\tEnglish\tArabic',
    '6/1/2027\tOne\tواحد\tRank\tرتبة\tSeason\tزمن\t#ffffff',
    '',
    '7/1/2027\t\tاثنان',
    '8/1/2027',
    '9/1/2028\tLate',
    'soon\tUnclear',
    '10/1/2027\tRed\t\t\t\t\t\tred'
  ].join('\r\n'),
  '2027-01-01',
  '2027-12-31'
);
assert.deepEqual(
  pasted.days.map(d => [d.date, d.en, d.ar, d.displayColor]),
  [
    ['2027-01-06', 'One', 'واحد', '#ffffff'],
    ['2027-01-07', '', 'اثنان', '']
  ]
);
assert.deepEqual(pasted.bad, [
  { line: 5, why: 'title' },
  { line: 6, why: 'period' },
  { line: 7, why: 'date' },
  { line: 8, why: 'color' }
]);
assert.deepEqual(X.parseDays('6/1/2027 | One | واحد').days[0].ar, 'واحد', 'columns may be separated by |');
// a day goes to the API and back unchanged
const flat = pasted.days[0];
assert.deepEqual(X.fromEntry(X.toEntry(flat)), flat);
assert.deepEqual(X.toEntry(pasted.days[1]).titles, { ar: 'اثنان' });

console.log('archdiocese: ok');
