/* Purpose: the archdiocese page's calls to ParishLife.Api (features/administration/archdiocese.jsx): the liturgical calendar
   versions and their delegates, the sacrament checklists for every parish, and the billing representative; plus the reading of
   calendar days pasted from a spreadsheet. The API decides who may do what: the bishop (or a super admin in his place), a
   calendar delegate he named, or the billing representative he named.
   Main members: loadDuties, the calls, SACRAMENTS, newKey and parseDays. */
import { api, newOperationId, session } from '../api.js';

const e = encodeURIComponent;
const op = body => ({ operationId: newOperationId(), ...body });
const base = a => `archdioceses/${e(a)}`;

/* Archdioceses whose bishop named this account a calendar delegate or the billing representative: they decide whether the menu
   shows the Archdiocese page, so a failure only leaves it out. Returns true when there is any. */
export async function loadDuties() {
  session.archDuties = (await api('me/archdiocese-duties').catch(() => [])) || [];
  return session.archDuties.length > 0;
}

/* ---- the liturgical calendar: a list of { value, version } ---- */
export const listCalendars = a => api(`${base(a)}/liturgical-calendars`);
export const saveCalendar = (a, id, body) => api(`${base(a)}/liturgical-calendars/${e(id)}`, 'PUT', op(body));
/* action: approve (the bishop) | withdraw (the bishop, with a reason) */
export const actCalendar = (a, id, version, action, reason) =>
  api(
    `${base(a)}/liturgical-calendars/${e(id)}/actions`,
    'POST',
    op({ version, action, reason: reason?.trim() || null })
  );
export const getDelegates = a => api(`${base(a)}/liturgical-calendars/delegates`); // { version, delegates }
export const saveDelegates = (a, version, accountIds) =>
  api(`${base(a)}/liturgical-calendars/delegates`, 'PUT', op({ version, accounts: [], accountIds }));

/* ---- the sacrament checklists ---- */
export const SACRAMENTS = ['Baptism', 'FirstCommunion', 'Confirmation', 'Marriage', 'Funeral', 'Anointing', 'Other'];
export const listChecklists = a => api(`${base(a)}/sacrament-requirements`);
/* The saved list, or null when it was cleared (an empty list clears it). */
export const saveChecklist = (a, { sacrament, version, items, block }) =>
  api(
    `${base(a)}/sacrament-requirements`,
    'PUT',
    op({
      version: version || null,
      sacrament,
      items: items.map(i => ({ key: i.key, label: i.label.trim() || null, labelAr: i.labelAr.trim() || null })),
      blockSchedulingUntilMet: !!block
    })
  );
/* An item keeps its key when it is reworded, so what a parish already recorded for it stays. */
export const newKey = () => 'item_' + crypto.randomUUID().replaceAll('-', '').slice(0, 12);

/* ---- the billing representative ---- */
export const getRepresentative = a => api(`${base(a)}/billing-representative`);
export const setRepresentative = (a, version, accountId) =>
  api(`${base(a)}/billing-representative`, 'PUT', op({ version, accountId }));
/* The payer changes waiting for an answer; null for anyone but the representative. */
export const waitingTransfers = a =>
  api(`${base(a)}/payer-transfers`).catch(err => ([403, 404].includes(err.status) ? null : Promise.reject(err)));

/* ---- days pasted from a spreadsheet ---- */
/* The columns, in order. Only the date and one of the two names are needed. */
export const DAY_COLUMNS = ['date', 'en', 'ar', 'rank', 'rankAr', 'season', 'seasonAr', 'displayColor'];

/* 2027-01-06, or day first: 6/1/2027, 06.01.2027, 6-1-2027. Anything else, or a day that does not exist, gives ''. */
export function readDate(text) {
  const s = String(text || '').trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s),
    local = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  const [y, m, d] = iso ? iso.slice(1) : local ? [local[3], local[2], local[1]] : [];
  if (!y) return '';
  const date = new Date(Date.UTC(+y, +m - 1, +d));
  if (date.getUTCMonth() !== +m - 1 || date.getUTCDate() !== +d) return '';
  return date.toISOString().slice(0, 10);
}

/* One day per line, columns separated by tabs (as a spreadsheet copies them) or by |. The first line may be column names.
   Returns { days, bad }: bad lists the lines left out, as { line, why: 'date' | 'period' | 'title' | 'long' | 'color' }. */
export function parseDays(text, from = '', to = '') {
  const days = [],
    bad = [];
  const lines = String(text || '').split(/\r?\n/);
  let first = true;
  lines.forEach((raw, i) => {
    if (!raw.trim()) return;
    const cells = raw.split(raw.includes('\t') ? '\t' : '|').map(c => c.trim().replace(/^"(.*)"$/, '$1'));
    const day = Object.fromEntries(DAY_COLUMNS.map((k, n) => [k, cells[n] || '']));
    const header = first && !/\d/.test(day.date);
    first = false;
    if (header) return;
    const date = readDate(day.date);
    const why = !date
      ? 'date'
      : (from && date < from) || (to && date > to)
        ? 'period'
        : !day.en && !day.ar
          ? 'title'
          : day.en.length > 200 ||
              day.ar.length > 200 ||
              [day.rank, day.rankAr, day.season, day.seasonAr].some(x => x.length > 80)
            ? 'long'
            : day.displayColor && !/^#[0-9a-f]{6}$/i.test(day.displayColor)
              ? 'color'
              : '';
    if (why) bad.push({ line: i + 1, why });
    else days.push({ ...day, date });
  });
  return { days, bad };
}

/* A day as the screens hold it (flat) and as the API wants it. */
export const fromEntry = x => ({
  date: x.date,
  en: x.titles?.en || '',
  ar: x.titles?.ar || '',
  rank: x.rank || '',
  rankAr: x.rankAr || '',
  season: x.season || '',
  seasonAr: x.seasonAr || '',
  displayColor: x.displayColor || ''
});
export const toEntry = x => ({
  date: x.date,
  titles: { ...(x.en ? { en: x.en } : {}), ...(x.ar ? { ar: x.ar } : {}) },
  rank: x.rank || null,
  rankAr: x.rankAr || null,
  season: x.season || null,
  seasonAr: x.seasonAr || null,
  displayColor: x.displayColor || null
});
export const sameDay = (a, b) => a.date === b.date && a.en === b.en && a.ar === b.ar;
