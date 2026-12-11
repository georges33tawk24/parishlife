/* Purpose: live updates (owner, 27 November 2026: when a new message or something new happens, show it without a
   reload). While the portal is open and visible, it asks the API every 30 seconds, and again when the tab comes back
   into view or the window gets focus (never more often than every 10 seconds): the first page of the account's
   notifications (GET notifications?size=50) and, with a parish open, that parish's conversations (GET
   parishes/{id}/inbox). That is two light requests every 30 seconds, well inside the API's limit of 200 a minute;
   a hidden tab asks nothing. What changed is put where the bell reads it (the NOTIFICATIONS collection for staff,
   M.notifications for members) as freshly loaded data, and every listener is told, so the bell and the inbox draw
   the news without reloading the page.
   The API also pushes over a live channel (GET api/me/live, server-sent events): a conversation that changed or was
   read polls at once, so a new message or a read tick shows within a second, and calls are handed to their listener.
   The 30-second poll stays as the fallback (a proxy that drops the stream, or several API instances).
   Main members: startLive, stopLive, pollNow, subscribe and snapshot (for useSyncExternalStore), onLive
   (called after each poll with { changed }), markRead (notices, for the bell), onPush (each pushed inbox event), onCall (each call event), live
   (feed: the account's newest notices, from every church; the counts: unread notices, unread conversations). */
import { api, session } from './api.js';
import { replaceLoaded } from './persist.js';
import * as D from './data.js';
import { M, noticeOf } from './member-data.js';
import { ADMIN_INBOX, toBell } from './modules/communications.js';

const EVERY = 30000,
  GAP = 10000;
export const live = { feed: [], notices: 0, conversations: 0, round: 0, inbox: '' };
const listeners = new Set();
let timer = 0,
  last = 0,
  busy = false,
  feed = '';

export const subscribe = fn => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const snapshot = () => live.round;
const hooks = new Set();
/* fn({ changed, inboxChanged }) after each poll */
export const onLive = fn => {
  hooks.add(fn);
  return () => hooks.delete(fn);
};

const pushes = new Set(),
  calls = new Set();
/* fn({ type: 'inbox' | 'inbox-read', parishId, conversationId }) as the API pushes it */
export const onPush = fn => {
  pushes.add(fn);
  return () => pushes.delete(fn);
};
/* fn({ type: 'call' | 'call-answer' | 'call-candidate' | 'call-taken' | 'call-end', callId, … }) */
/* A call event that comes before the call screen is listening (a tab just opened from a "call" notice, the ring sent first)
   is held for it, for at most a minute. */
let held = [];
export const onCall = fn => {
  calls.add(fn);
  const waiting = held.filter(item => Date.now() - item.at < 60000);
  held = [];
  waiting.forEach(item => fn(item.event));
  return () => calls.delete(fn);
};
let stream = null;
function connect() {
  if (stream || typeof EventSource === 'undefined') return;
  stream = new EventSource('/api/me/live'); // the browser reconnects on its own; a refusal (signed out) closes it
  stream.onmessage = e => {
    let event;
    try {
      event = JSON.parse(e.data);
    } catch {
      return;
    }
    if (String(event.type).startsWith('call')) {
      if (calls.size) calls.forEach(fn => fn(event));
      else held = [...held, { event, at: Date.now() }].slice(-60);
    } else {
      pushes.forEach(fn => fn(event));
      pollNow(true);
    }
  };
}

const visible = () => typeof document === 'undefined' || !document.hidden;

/* The newest notices replace their older copies; older ones the first page no longer carries are kept. */
function merge(previous, fresh, idOf) {
  const ids = new Set(fresh.map(idOf));
  return [...fresh, ...previous.filter(x => !ids.has(idOf(x)))];
}

export async function pollNow(force = false) {
  if (!session.user || busy || !visible()) return;
  if (!force && Date.now() - last < GAP) return;
  busy = true;
  last = Date.now();
  try {
    const parish = session.parishes.find(p => p.id === session.parishId);
    // in Administration (no church open) a super admin's own inbox
    const inboxId = parish ? parish.id : session.accountUser?.role === 'super_admin' ? ADMIN_INBOX : '';
    const [page, conversations] = await Promise.all([
      api('notifications?size=50'),
      inboxId ? api(`parishes/${encodeURIComponent(inboxId)}/inbox`).catch(() => null) : null
    ]);
    if (!session.user) return;
    const items = (page?.items || []).filter(n => n.status !== 'Archived');
    const signature = items.map(n => n.id + ':' + n.status).join('|');
    const inbox = (conversations || []).map(c => `${c.id}:${c.lastMessageAt}:${c.unread}`).join('|');
    const changed = signature !== feed,
      inboxChanged = inbox !== live.inbox;
    feed = signature;
    live.inbox = inbox;
    live.feed = items;
    live.notices = items.filter(n => n.status === 'Unread').length;
    live.conversations = (conversations || []).filter(c => c.unread && !c.archived).length;
    if (changed) {
      if (parish)
        replaceLoaded(
          'NOTIFICATIONS',
          merge(
            D.NOTIFICATIONS,
            items.filter(n => !n.parishId || n.parishId === parish.id).map(n => toBell(n, parish)),
            n => n[5]
          )
        );
      M.notifications = merge(M.notifications, items.map(noticeOf), n => n.id);
    }
    live.round++;
    listeners.forEach(fn => fn());
    hooks.forEach(fn => fn({ changed, inboxChanged }));
  } catch (error) {
    if (error?.status === 401) stopLive(); // signed out elsewhere: the next action shows the sign-in page
  } finally {
    busy = false;
  }
}

/* Marks these notices read, whichever church they are about (the bell also shows them in Administration, with no church open). */
export async function markRead(ids) {
  for (const id of ids) await api(`notifications/${encodeURIComponent(id)}/state`, 'POST', { status: 'Read' });
  const read = new Set(ids);
  live.feed = live.feed.map(n => (read.has(n.id) ? { ...n, status: 'Read' } : n));
  live.notices = live.feed.filter(n => n.status === 'Unread').length;
  feed = live.feed.map(n => n.id + ':' + n.status).join('|');
  if (session.parishId)
    replaceLoaded(
      'NOTIFICATIONS',
      D.NOTIFICATIONS.map(n => (read.has(n[5]) ? [...n.slice(0, 4), false, n[5]] : n))
    );
  live.round++;
  listeners.forEach(fn => fn());
}

const wake = () => {
  if (visible()) pollNow();
};

export function startLive() {
  stopLive();
  feed = '';
  live.inbox = '';
  timer = setInterval(() => pollNow(true), EVERY);
  document.addEventListener('visibilitychange', wake);
  addEventListener('focus', wake);
  pollNow(true);
  connect();
}

export function stopLive() {
  clearInterval(timer);
  timer = 0;
  stream?.close();
  stream = null;
  if (typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', wake);
    removeEventListener('focus', wake);
  }
  Object.assign(live, { feed: [], notices: 0, conversations: 0, inbox: '' });
}
