/* Purpose: keeps the portal's shared view model (model/data.js) in step with ParishLife.Api.
   Main functions: hydrate (every connected module loads its collections at once; those that need People wait for it; progressive:
   the opened page first and the rest in the background, pendingRoutes until each arrives), persist (each module sends
   its changes; changes no module can save are undone and reported), applyData, replaceLoaded, workflow, savedAt,
   savedSize, backupJSON. The modules are in model/modules/.

   The screens still change plain objects in place and then call persist(). The .NET API has no
   whole-parish save, so persist() compares the view model with what was last loaded and gives each
   connected module (model/modules/) the changes to its own collections to send. Everything else is
   undone on screen and reported, so nothing looks saved that was not. The changed parts are then read again from the
   API (after a refusal without holding the form: I-31), so the screens always show what is actually stored. */
import * as D from './data.js';
import { session, notConnected } from './api.js';
import { t } from '../../lib/i18n.js';
import { MODULES } from './modules/index.js';

const KEYS = Object.keys(D).filter(k => D[k] && typeof D[k] === 'object' && !(D[k] instanceof Date));
const clone = value => JSON.parse(JSON.stringify(value));
const snapshot = () => clone(Object.fromEntries(KEYS.map(k => [k, D[k]])));
const shapes = snapshot(); // the empty records' shapes, taken before anything replaces them
let baseline = {},
  running = null,
  again = false,
  lastSaved = null;
export let saveFailed = false;

function applyKey(k, value) {
  if (Array.isArray(D[k])) {
    const existing = new Map(D[k].filter(x => x && typeof x === 'object' && x.id != null).map(x => [x.id, x]));
    D[k].splice(
      0,
      D[k].length,
      ...value.map(x => {
        const old = x && typeof x === 'object' ? existing.get(x.id) : null;
        if (!old || old === x) return x; // the same object on both sides: clearing it would erase it
        Object.keys(old).forEach(field => delete old[field]);
        Object.assign(old, x);
        return old;
      })
    );
  } else {
    Object.keys(D[k]).forEach(x => delete D[k][x]);
    Object.assign(D[k], value);
  }
}
/* A collection read again from the API outside hydrate (the live updates, model/live.js): it becomes what was
   loaded, so persist() does not take the fresher rows for an edit to undo. */
export function replaceLoaded(k, value) {
  if (!KEYS.includes(k)) return;
  applyKey(k, value);
  baseline[k] = clone(D[k]);
}
function applyData(data) {
  for (const k of KEYS) applyKey(k, data[k] ?? (Array.isArray(D[k]) ? [] : {}));
  if (typeof D.RATE.setOn === 'string') D.RATE.setOn = new Date(D.RATE.setOn);
}

/* An empty parish with the structure the views expect (the same defaults the old server gave a new
   parish). A collection the API does not provide yet is simply empty. */
function emptyParish(parish) {
  const d = Object.fromEntries(KEYS.map(k => [k, Array.isArray(shapes[k]) ? [] : {}]));
  for (const k of ['SERVICE', 'ROTA', 'CHECKIN', 'BATCH', 'REG_FORM', 'EVACUATION', 'PREP_REQUIREMENTS'])
    if (shapes[k] && !Array.isArray(shapes[k])) d[k] = clone(shapes[k]);
  Object.assign(d.SERVICE, { order: [], celebrant: null, coordinator: null, venue: null });
  if (d.ROTA) d.ROTA.teams = [];
  Object.assign(d.CHECKIN, { rows: [], sessions: {}, present: 0, expected: 0, awaitingGuardian: 0, room: null });
  Object.assign(d.BATCH, { lines: [], counters: [] });
  if (d.REG_FORM) Object.assign(d.REG_FORM, { fields: [], discounts: [], installments: [] });
  if (d.EVACUATION) d.EVACUATION.rooms = [];
  d.RATE = { value: 0, setOn: null, setBy: '' }; // the API's exchange rate is not connected yet
  d.PARISH = {
    name: parish?.name || 'ParishLife',
    nameAr: parish?.nameAr || parish?.name || 'حياة الرعية',
    town: '',
    townAr: '',
    rite: '',
    riteAr: ''
  };
  d.PARISHES = session.parishes;
  return d;
}

/* A module whose data cannot load (an error, a route not deployed yet) leaves its own pages empty with
   the reason, instead of stopping the whole portal. An ended session (401) still stops it. */
export const loadFailures = new Map(); // portal page → why its module did not load

/* How far a parish has loaded, for the switching screen (shell/Portal.jsx): a page signal after each module. */
const progress = (done, total) =>
  typeof window !== 'undefined' &&
  document.dispatchEvent(new CustomEvent('parish-loading', { detail: { done, total } }));

/* Opening a parish (owner, 29 November 2026: "draw the church right away with placeholders and fill each section as its
   data arrives"; "load the screen you're opening first, the other modules quietly in the background"). With progressive,
   the empty parish goes on screen at once; People and the modules of the page being opened (route) load first and hydrate
   returns when they have; the other modules then load in the background. Each module's collections go on screen, and
   become what was loaded (so persist never takes them for an edit), the moment it answers; until then its pages are in
   pendingRoutes and show a placeholder. A newer hydrate (another parish, a reload after a save) makes the older run's
   late answers be ignored. */
let generation = 0;
export const pendingRoutes = new Set();
const ready = routes =>
  typeof window !== 'undefined' &&
  document.dispatchEvent(new CustomEvent('parish-module-ready', { detail: { routes } }));

export async function hydrate({ progressive = false, route = '' } = {}) {
  const gen = ++generation;
  behind = null; // everything is read again here
  const parish = session.parishes.find(p => p.id === session.parishId);
  const d = emptyParish(parish);
  loadFailures.clear();
  pendingRoutes.clear();
  let done = 0;
  const total = parish ? MODULES.length : MODULES.filter(m => !m.keys.length).length;
  progress(0, total);
  const load = async (m, ready) => {
    try {
      await m.load(parish, d, ready);
    } catch (error) {
      if (error.status === 401) throw error;
      const fresh = emptyParish(parish);
      for (const k of m.keys) d[k] = fresh[k];
      for (const r of m.routes) loadFailures.set(r, error.message);
    } finally {
      progress(++done, total);
    }
  };
  /* Every module at once: each fills only its own collections, so they need not wait for each other. A module
     that names people from d.PEOPLE while loading says so (`needs = ['PEOPLE']`) and gets `ready.people`, which
     it awaits only where it reads them, so its own requests still start at once. One after another, a reload
     took the sum of twelve modules' round trips; People first, the sum of two. */
  if (parish && progressive) {
    applyData(d); // nothing of the previous parish stays on screen
    baseline = snapshot();
    saveFailed = false;
    for (const m of MODULES) if (m.keys.length) m.routes.forEach(r => pendingRoutes.add(r));
    const owned = new Set(MODULES.flatMap(m => m.keys));
    const settle = m => {
      if (gen !== generation) return; // a newer load has taken over
      for (const k of [...m.keys, ...DERIVED])
        if (KEYS.includes(k)) {
          applyKey(k, d[k]);
          baseline[k] = clone(D[k]);
        }
      m.routes.forEach(r => pendingRoutes.delete(r));
      ready(m.routes);
    };
    const people = MODULES.filter(m => m.keys.includes('PEOPLE'));
    const peopleReady = Promise.all(people.map(m => load(m).then(() => settle(m))));
    // with the opened page: the account's own colours (no collections, one small request), so the first paint is in them
    const opened = MODULES.filter(m => !people.includes(m) && (m.routes.includes(route) || !m.keys.length));
    const start = m => load(m, m.needs?.includes('PEOPLE') ? { people: peopleReady } : {}).then(() => settle(m));
    await Promise.all([peopleReady, ...opened.map(start)]);
    const rest = MODULES.filter(m => !people.includes(m) && !opened.includes(m));
    Promise.all(rest.map(start))
      .then(() => {
        if (gen !== generation) return;
        // what a module wrote outside its own collections (nothing saves those) becomes what was loaded too
        for (const k of KEYS)
          if (!owned.has(k)) {
            applyKey(k, d[k]);
            baseline[k] = clone(D[k]);
          }
        ready([]);
      })
      .catch(() => {}); // a signed-out session (401) is handled by the next request and the live updates
    return true;
  }
  if (parish) {
    const first = MODULES.filter(m => m.keys.includes('PEOPLE'));
    const people = Promise.all(first.map(m => load(m)));
    await Promise.all([
      people,
      ...MODULES.filter(m => !first.includes(m)).map(m => load(m, m.needs?.includes('PEOPLE') ? { people } : {}))
    ]);
  } else await Promise.all(MODULES.filter(m => !m.keys.length).map(m => load(m))); // the account's own appearance needs no parish
  if (gen !== generation) return true; // a newer load has taken over
  applyData(d);
  baseline = snapshot();
  saveFailed = false;
  return true;
}

/* Collections a module may change in passing (counts on the parish record) without that being a save. */
// PHOTOS: person photos are saved straight away by their own calls (modules/people.js savePhoto/removePhoto), never by a save.
// PREFS: a few display choices kept in this browser (shell/Portal.jsx savePref).
const DERIVED = ['PARISH', 'PARISHES', 'PHOTOS', 'PREFS'];
/* Plain names for the collections a screen may still change without an API behind them. */
const PART_NAMES = {
  ROTA: 'volunteer rota',
  SETLISTS: 'music set lists',
  FEASTS: 'feast days',
  SERVICE_REQUESTS: 'service requests',
  SESSIONS: 'sessions',
  AUTOMATIONS: 'automations',
  PORTAL_REQUESTS: 'portal requests',
  REQUEST_HISTORY: 'request history',
  ACCOUNTS: 'accounts'
};
const owned = () => new Set([...MODULES.flatMap(m => m.keys), ...DERIVED]);

/* The button that started a save shows it is working until the API answers (portal/ui/ui.jsx). A page
   signal only: the module checks run without a window and keep their own event list. */
const saving = busy =>
  typeof window !== 'undefined' && document.dispatchEvent(new CustomEvent('parish-saving', { detail: busy }));

/* After a save only the modules whose collections changed are read again, with the modules that need a changed one; the
   rest of the parish stays as loaded (owner, 30 November 2026: every save reloaded every module, about 70 requests, so a third
   save within a minute reached the API's 200-a-minute limit and the form hung). A change no module owns reloads everything. */
/* A people save frees the form after the people and households alone are read again; the slow parts (the duplicate check, every
   person's facts, the photos, the groups that show people's names) follow in the background (I-05: each took one to three seconds
   and the form waited for all of them). What a background read brings is dropped when something else was loaded or is being
   edited meanwhile, and read again after the next save. */
const QUICK = ['PEOPLE', 'ARCHIVED', 'PERSON_EXTRA', 'HOUSEHOLDS'];
let behind = null; // the collections still to be read again in full
async function catchUp() {
  if (!behind || running) return;
  const keys = behind;
  if ((await reload(keys, undefined, true)) && behind === keys) behind = null;
}

/* After a workflow call (I-30): read again only the modules that own these collections, with the modules that need them,
   not the whole parish (about 130 requests). One collection of a module reads that whole module again. */
export const refreshParts = (...keys) => reload(keys);

export async function reload(changed, scope, background = false) {
  const parish = session.parishes.find(p => p.id === session.parishId);
  const touched = MODULES.filter(m => m.keys.some(k => changed.includes(k)));
  if (!parish || !touched.length || changed.some(k => !owned().has(k))) return hydrate();
  const mods = scope?.quick
    ? touched
    : MODULES.filter(m => touched.includes(m) || m.needs?.some(k => changed.includes(k))); // a household role leaves PEOPLE as it was
  const gen = ++generation;
  const d = emptyParish(parish);
  for (const k of KEYS) if (!mods.some(m => m.keys.includes(k))) d[k] = clone(D[k]); // what is not read again stays
  if (scope?.quick) for (const k of ['DUPLICATES', 'ACCOUNTS']) d[k] = clone(D[k]);
  const load = async (m, ready) => {
    try {
      await m.load(parish, d, ready, scope); // scope: what a module may read again alone (ministries: one group)
      for (const r of m.routes) loadFailures.delete(r);
    } catch (error) {
      if (error.status === 401) throw error;
      for (const r of m.routes) loadFailures.set(r, error.message);
    }
  };
  const first = mods.filter(m => m.keys.includes('PEOPLE'));
  const people = Promise.all(first.map(m => load(m)));
  await Promise.all([
    people,
    ...mods.filter(m => !first.includes(m)).map(m => load(m, m.needs?.includes('PEOPLE') ? { people } : {}))
  ]);
  if (gen !== generation) return !background; // a newer load has taken over
  if (background && (running || KEYS.some(k => JSON.stringify(D[k]) !== JSON.stringify(baseline[k])))) return false;
  for (const k of [...new Set([...mods.flatMap(m => m.keys), ...DERIVED])])
    if (KEYS.includes(k)) {
      applyKey(k, d[k]);
      baseline[k] = clone(D[k]);
    }
  if (background) ready(mods.flatMap(m => m.routes));
  return true;
}

export function persist() {
  if (!session.user) {
    // never a silent "not saved": the shell is showing the sign-in page by now (session-ended)
    if (typeof document !== 'undefined')
      document.dispatchEvent(
        new CustomEvent('parish-save-error', {
          detail: t(
            "You're signed out, so this wasn't saved. Sign in again.",
            'خرجت من حسابك، فلم يُحفظ هذا. سجّل الدخول مجدداً.'
          )
        })
      );
    return Promise.resolve(false);
  }
  again = true;
  saving(true);
  if (running) return running;
  running = Promise.resolve().then(async () => {
    let ok = true,
      changed = [];
    try {
      while (again) {
        again = false;
        const now = snapshot();
        changed = KEYS.filter(k => JSON.stringify(now[k]) !== JSON.stringify(baseline[k]));
        if (!changed.length) continue;
        const parish = session.parishes.find(p => p.id === session.parishId);
        let unsupported = changed.some(k => !owned().has(k)),
          saved = false;
        for (const m of MODULES.filter(m => m.keys.some(k => changed.includes(k)))) {
          const result = (await m.save(baseline, now, parish)) || {};
          unsupported ||= !!result.unsupported;
          saved ||= !!result.saved;
        }
        if (unsupported) {
          ok = false;
          /* say which part, so "not connected" is never a mystery (owner, 28 November 2026) */
          const parts = changed
            .filter(k => !owned().has(k))
            .map(k => PART_NAMES[k] || k.toLowerCase().replace(/_/g, ' '));
          document.dispatchEvent(
            new CustomEvent('parish-save-error', {
              detail: parts.length ? `${notConnected} (${parts.join(', ')})` : notConnected
            })
          );
        }
        if (changed.every(k => QUICK.includes(k) || DERIVED.includes(k))) {
          await reload(changed, { quick: true });
          behind = [...new Set([...(behind || []), ...changed])];
        } else await reload(changed); // the screens show what the API stored, and nothing it did not
        if (saved) lastSaved = new Date().toISOString();
      }
      saveFailed = !ok;
      return ok;
    } catch (error) {
      again = false;
      saveFailed = true;
      // say so at once, and free the form at once: the screens go back to what was last loaded, and what the API did
      // store comes back with a reload of the changed parts, not awaited here (I-31: after "Too many attempts" a
      // whole-parish reload here was refused too and retried for minutes, and the form's button stayed disabled)
      document.dispatchEvent(new CustomEvent('parish-save-error', { detail: error.message }));
      applyData(clone(baseline));
      if (changed.length)
        reload(changed).then(
          () => ready(MODULES.filter(m => m.keys.some(k => changed.includes(k))).flatMap(m => m.routes)),
          () => {}
        );
      return false;
    } finally {
      running = null;
      saving(false);
      catchUp().catch(() => {}); // a signed-out session (401) is handled by the next request and the live updates
    }
  });
  return running;
}
export const savedAt = () => lastSaved;
const savedSize = () => JSON.stringify(baseline).length;
export const backupJSON = () =>
  JSON.stringify({ v: 2, parish: session.parishId, at: new Date().toISOString(), d: snapshot() }, null, 2);
/* The old server's record workflow (sign, issue, approve) has no single API equivalent: each module's
   own routes replace it as that module is connected. */
export async function workflow() {
  throw new Error(notConnected);
}
