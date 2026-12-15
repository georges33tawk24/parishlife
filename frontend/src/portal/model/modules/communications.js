/* Purpose: the Communications module's connection to ParishLife.Api: broadcasts and their templates,
   notices (announcements), the notification bell, the parish website's sections and prayer intentions,
   plus the inbox calls the inbox screens make directly.
   Main members: keys, routes, load, save (what the portal's data layer calls); SECTIONS (the website
   sections the editor offers); and the workflow calls the screens use (saveBroadcast, broadcastAction,
   scheduleBroadcast, saveTemplate, templateAction, saveNotice, noticeAction, the automation calls
   (automations, saveAutomation, automationAction), saveWebsiteDraft, websiteAction, decideIntention,
   listMinistries, the inbox calls, the call switches (parishCallSettings, saveParishCallSettings, chatCallSettings)
   and the exact-message review calls); toBell and inboxRoute, which the live
   updates (model/live.js) and the member pages share.
   People's names for the account ids these records carry come from model/names.js (loadNames in load,
   nameOf on the screens).

   What the portal calls each collection:
     MESSAGES       the parish's broadcasts (staff only), one per BroadcastDto
     TEMPLATES      broadcast templates (staff only)
     NOTICES        announcements (staff only)
     NOTIFICATIONS  the account's in-app notices, as the bell expects them:
                    [icon, [en, ar], [when, when], link, unread, id]
     CONTENT        the website sections by the editor's key: the live revision and the one being worked on
     PRAYERS        prayer intentions (priests only)
   Everything here only records what the API stored. External delivery (email, SMS, push, WhatsApp) has no
   provider behind the API, so nothing here says that anything was sent outside the app. Only the
   notification-read change goes through save(); every other change is a workflow call from a screen,
   followed by hydrate(). Any other edit to these collections is undone and reported. */
import { api, newOperationId } from '../api.js';
import { loadNames } from '../names.js';
import { t } from '../../../lib/i18n.js';

export const keys = ['MESSAGES', 'TEMPLATES', 'NOTICES', 'NOTIFICATIONS', 'CONTENT', 'PRAYERS'];
export const routes = ['inbox', 'mymessages', 'messaging', 'notices', 'portal'];

const enc = encodeURIComponent;
const base = id => `parishes/${enc(id)}`;

/* The sections of the parish website the editor offers: the editor's key and the API's section key.
   The public site reads the same keys (it ignores case and punctuation). */
export const SECTIONS = [
  ['welcome', 'welcome'],
  ['history', 'history'],
  ['massTimes', 'mass-times'],
  ['contact', 'contact'],
  ['sacraments', 'sacraments']
];
export const LANGUAGES = ['en', 'ar'];

/* The capability as the session holds it in this parish (a priest's appointment carries its duties, which do not include
   communications.manage). The API decides in the end. */
export const can = (parish, capability) => !!parish?.capabilities?.includes(capability);

/* "Not allowed here" and "not there" leave a collection empty. */
const soft = promise => promise.catch(e => (e.status === 403 || e.status === 404 ? null : Promise.reject(e)));

/* ---------- projections ---------- */

const lower = s => String(s || '').toLowerCase();

/* BroadcastDto (with its version) → the portal's message row */
const toMessage = ({ value: b, version }) => ({
  id: b.id,
  version,
  subject: b.title,
  /* the Arabic version is shown only when one was written (or the main text is Arabic) */
  subjectAr: b.titleAr || b.title,
  body: b.body,
  bodyAr: b.bodyAr || b.body,
  titleAr: b.titleAr || '',
  arabicBody: b.bodyAr || '',
  language: b.language,
  automationId: b.automationId || null,
  scheduledFor: b.scheduledFor || null,
  scheduledBy: b.scheduledBy || null,
  scheduleNote: b.scheduleNote || '',
  audience: b.audience,
  ministryId: b.ministryId || null,
  templateId: b.templateId || null,
  status: lower(b.status), // draft, approved, scheduled, sent, cancelled
  channels: b.channels || [],
  reach: b.recipientCount,
  skipped: b.skippedByPreferenceCount,
  when: b.sentAt || b.scheduledFor || b.approvedAt || '',
  updatedBy: b.updatedBy,
  approvedBy: b.approvedBy || null,
  sentBy: b.sentBy || null,
  cancelReason: b.cancelReason || null
});

/* BroadcastTemplateDto (with its version) → the portal's template */
const toTemplate = ({ value: t, version }) => ({
  id: t.id,
  version,
  name: t.name,
  ar: t.name,
  title: t.title,
  body: t.body,
  titleAr: t.titleAr || '',
  bodyAr: t.bodyAr || '',
  language: t.language,
  status: lower(t.status), // draft, approved, retired
  updatedBy: t.updatedBy,
  updatedAt: t.updatedAt,
  approvedBy: t.approvedBy || null
});

/* AnnouncementDto (with its version, when staff read it) → the portal's notice */
const toNotice = ({ value: a, version }) => ({
  id: a.id,
  version: version || null,
  title: a.title,
  ar: a.titleAr || a.title,
  body: a.body,
  bodyAr: a.bodyAr || a.body,
  titleAr: a.titleAr || '',
  arabicBody: a.bodyAr || '',
  category: a.category || '',
  language: a.language,
  priority: a.priority || 'Normal', // Normal or Urgent
  urgent: a.priority === 'Urgent',
  authorId: a.authorAccountId || null, // staff lists only
  publishedBy: a.publishedBy || null,
  visibility: a.visibility, // Public, Members or Ministry
  ministryId: a.ministryId || null,
  pinned: !!a.pinned,
  expiresAt: a.expiresAt || null,
  status: lower(a.status), // draft, published, withdrawn
  at: a.publishedAt ? a.publishedAt.slice(0, 10) : '',
  publishedAt: a.publishedAt || null
});

/* PrayerIntentionDto (with its version) → the portal's prayer request */
const INTENTION_STATUS = {
  Received: 'awaiting-approval',
  PublishedAnonymous: 'approved',
  PublishedIdentified: 'approved',
  KeptPrivate: 'private',
  Declined: 'declined'
};
const toPrayer = ({ value: p, version }) => ({
  id: p.id,
  version,
  body: p.text,
  bodyAr: p.text,
  displayName: p.displayName || '',
  requested: p.requestedVisibility || '', // ClergyPrivate, AnonymousPublic or IdentifiedPublic
  vis: p.requestedVisibility === 'ClergyPrivate' ? 'private' : 'moderated',
  status: INTENTION_STATUS[p.status] || lower(p.status),
  apiStatus: p.status,
  at: p.submittedAt ? p.submittedAt.slice(0, 10) : ''
});

/* WebsiteSectionDto → what the editor needs: the live revision, the one being worked on, and the text to show.
   `texts` is the working copy when there is one, otherwise the live text, by language ({ title, body }). */
const toSection = dto => {
  const live = dto.published || null,
    pending = dto.pending || null;
  return {
    key: dto.key,
    status: dto.status, // Draft, Published or Unpublished
    unpublishReason: dto.unpublishReason || null,
    live,
    pending,
    texts: (pending || live)?.texts || {}
  };
};

/* NotificationDto → the bell's tuple. A notice's link is an API path, not a portal page, so only the
   topics whose page is known get a link; the others show without one. A new-message notice links to its
   conversation: the API's link is /api/parishes/{parish}/inbox/{conversation}, and the inbox page opens
   #/inbox/{parish}/{conversation} (members: #/mymessages/...) with the whole thread and the reply box. */
const bellIcon = n => (n.topic === 'inbox.message' ? 'msg' : 'bell');
export const inboxRoute = (page, link) => {
  const m = String(link || '').match(/^\/api\/parishes\/([^/]+)\/inbox\/([^/?#]+)$/);
  return m ? `${page}/${m[1]}/${m[2]}` : page;
};
const bellLink = (n, parish) =>
  n.topic === 'inbox.message'
    ? '#/' + inboxRoute(parish?.effectiveRole === 'member' ? 'mymessages' : 'inbox', n.link)
    : '';
const when = iso => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return ['', ''];
  const at = locale =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Beirut' }).format(d);
  return [at('en-GB'), at('ar')];
};
export const toBell = (n, parish) => [
  bellIcon(n),
  [n.title, n.title],
  when(n.createdAt),
  bellLink(n, parish),
  n.status === 'Unread',
  n.id
];

/* Pages of the notifications feed ({ items, continuationToken }, asked for with size and cursor). */
async function notifications(limit = 200) {
  const items = [];
  let cursor = '';
  do {
    const page = await api(`notifications?size=50${cursor ? `&cursor=${enc(cursor)}` : ''}`);
    items.push(...(page?.items || []));
    cursor = page?.continuationToken || '';
  } while (cursor && items.length < limit);
  return items;
}

/* ---------- load ---------- */

export async function load(parish, d) {
  const staff = can(parish, 'communications.manage'),
    editor = can(parish, 'publishing.manage'),
    priest = !!parish.roles?.includes('priest');
  const p = base(parish.id);
  const [broadcasts, templates, notices, sections, intentions, feed] = await Promise.all([
    staff ? soft(api(`${p}/broadcasts`)) : null,
    staff ? soft(api(`${p}/broadcast-templates`)) : null,
    staff ? soft(api(`${p}/announcements`)) : null,
    editor ? soft(api(`${p}/website/sections`)) : null,
    priest ? soft(api(`${p}/prayer-intentions`)) : null,
    soft(notifications())
  ]);
  d.MESSAGES = (broadcasts || []).map(toMessage);
  d.TEMPLATES = (templates || []).map(toTemplate);
  d.NOTICES = (notices || []).map(toNotice);
  d.PRAYERS = (intentions || []).map(toPrayer);
  d.CONTENT = {};
  for (const [portalKey, apiKey] of SECTIONS) {
    const row = (sections || []).find(s => s.value.key === apiKey);
    if (row) d.CONTENT[portalKey] = toSection(row.value);
  }
  d.NOTIFICATIONS = (feed || [])
    .filter(n => n.status !== 'Archived' && (!n.parishId || n.parishId === parish.id))
    .map(n => toBell(n, parish));
  /* who wrote, approved, scheduled or stored each broadcast, template and notice (names are a courtesy) */
  await loadNames(parish.id, [
    ...d.MESSAGES.flatMap(m => [m.updatedBy, m.approvedBy, m.sentBy, m.scheduledBy]),
    ...d.TEMPLATES.flatMap(x => [x.updatedBy, x.approvedBy]),
    ...d.NOTICES.flatMap(n => [n.authorId, n.publishedBy])
  ]);
}

/* ---------- save ---------- */

/* Marking a notification read is the one change made by editing the collection. Everything else goes
   through the workflow calls below, so any other change to these collections cannot be saved. */
export async function save(before, now) {
  const changed = k => JSON.stringify(before[k]) !== JSON.stringify(now[k]);
  let unsupported = ['MESSAGES', 'TEMPLATES', 'NOTICES', 'CONTENT', 'PRAYERS'].some(changed),
    saved = false;
  if (changed('NOTIFICATIONS')) {
    const was = new Map((before.NOTIFICATIONS || []).map(n => [n[5], n]));
    if ((now.NOTIFICATIONS || []).length !== was.size) unsupported = true;
    for (const n of now.NOTIFICATIONS || []) {
      const old = was.get(n[5]);
      if (!old) unsupported = true;
      else if (old[4] && !n[4]) {
        await api(`notifications/${enc(n[5])}/state`, 'POST', { status: 'Read' });
        saved = true;
      } else if (JSON.stringify(old) !== JSON.stringify(n)) unsupported = true;
    }
  }
  return { unsupported, saved };
}

/* ---------- broadcasts and templates ---------- */

/* A new broadcast draft, or an edit of a draft (with the version the API returned). A template id copies
   an approved template's wording; otherwise the title, body and language are sent. */
export function saveBroadcast(parishId, b) {
  const body = {
    operationId: newOperationId(),
    version: b.id ? b.version : undefined,
    audience: b.audience,
    ministryId: b.audience === 'Ministry' ? b.ministryId : null,
    templateId: b.templateId || null,
    ...(b.templateId
      ? {}
      : {
          title: b.title,
          body: b.body,
          language: b.language,
          /* an Arabic version is saved as typed, never filled from the main text */
          titleAr: b.titleAr || null,
          bodyAr: b.bodyAr || null
        })
  };
  return b.id
    ? api(`${base(parishId)}/broadcasts/${enc(b.id)}`, 'PUT', body)
    : api(`${base(parishId)}/broadcasts`, 'POST', body);
}
/* approve, unschedule, send or cancel (a reason is required to cancel) against the exact version read */
export const broadcastAction = (parishId, id, version, action, reason, scheduledFor) =>
  api(`${base(parishId)}/broadcasts/${enc(id)}/actions`, 'POST', {
    operationId: newOperationId(),
    version,
    action,
    reason: reason || null,
    scheduledFor: scheduledFor || null
  });
/* Stores an approved broadcast in the app at a later time (an ISO UTC instant). Nothing is stored now; at
   that time the API checks the scheduler's access again and resolves the audience. */
export const scheduleBroadcast = (parishId, id, version, when) =>
  broadcastAction(parishId, id, version, 'schedule', null, new Date(when).toISOString());

/* ---------- broadcast automations ---------- */

/* Staff only: [{ version, value: BroadcastAutomationDto }]; an empty list when not allowed. */
export const automations = parishId => soft(api(`${base(parishId)}/broadcast-automations`)).then(r => r || []);
/* An automation drafts one broadcast from an approved template at each due time (weekly or monthly, at most
   maxRuns times). It never approves or sends: each draft is approved by someone else and stored by hand. */
export function saveAutomation(parishId, a) {
  const body = {
    operationId: newOperationId(),
    version: a.id ? a.version : undefined,
    name: a.name,
    nameAr: a.nameAr || null,
    templateId: a.templateId,
    audience: a.audience,
    ministryId: a.audience === 'Ministry' ? a.ministryId : null,
    recurrence: a.recurrence,
    firstRunAt: new Date(a.firstRunAt).toISOString(),
    maxRuns: Number(a.maxRuns)
  };
  return a.id
    ? api(`${base(parishId)}/broadcast-automations/${enc(a.id)}`, 'PUT', body)
    : api(`${base(parishId)}/broadcast-automations`, 'POST', body);
}
/* pause, resume or end */
export const automationAction = (parishId, id, version, action) =>
  api(`${base(parishId)}/broadcast-automations/${enc(id)}/actions`, 'POST', {
    operationId: newOperationId(),
    version,
    action
  });
export const audiencePreview = (parishId, id) => api(`${base(parishId)}/broadcasts/${enc(id)}/audience-preview`);

export function saveTemplate(parishId, t) {
  const body = {
    operationId: newOperationId(),
    version: t.id ? t.version : undefined,
    name: t.name,
    title: t.title,
    body: t.body,
    language: t.language,
    titleAr: t.titleAr || null,
    bodyAr: t.bodyAr || null
  };
  return t.id
    ? api(`${base(parishId)}/broadcast-templates/${enc(t.id)}`, 'PUT', body)
    : api(`${base(parishId)}/broadcast-templates`, 'POST', body);
}
/* approve (by someone other than the author) or retire */
export const templateAction = (parishId, id, version, action) =>
  api(`${base(parishId)}/broadcast-templates/${enc(id)}/actions`, 'POST', {
    operationId: newOperationId(),
    version,
    action
  });

/* The parish's ministries, for choosing an audience: [{ id, name }] */
export async function listMinistries(parishId) {
  const items = [];
  let cursor = '';
  do {
    const page = await soft(api(`${base(parishId)}/ministries?size=100${cursor ? `&cursor=${enc(cursor)}` : ''}`));
    items.push(...(page?.items || []).map(r => r.value));
    cursor = page?.continuationToken || '';
  } while (cursor && items.length < 500);
  return items.filter(m => !m.status || lower(m.status) !== 'closed').map(m => ({ id: m.id, name: m.name }));
}

/* ---------- notices (announcements) ---------- */

export function saveNotice(parishId, n) {
  const body = {
    operationId: newOperationId(),
    version: n.id ? n.version : undefined,
    visibility: n.visibility,
    ministryId: n.visibility === 'Ministry' ? n.ministryId : null,
    title: n.title,
    body: n.body,
    category: n.category || null,
    language: n.language,
    titleAr: n.titleAr || null,
    bodyAr: n.bodyAr || null,
    priority: n.priority === 'Urgent' ? 'Urgent' : 'Normal',
    pinned: !!n.pinned,
    expiresAt: n.expiresAt || null
  };
  return n.id
    ? api(`${base(parishId)}/announcements/${enc(n.id)}`, 'PUT', body)
    : api(`${base(parishId)}/announcements`, 'POST', body);
}
/* publish or withdraw (a reason is required to withdraw) */
export const noticeAction = (parishId, id, version, action, reason) =>
  api(`${base(parishId)}/announcements/${enc(id)}/actions`, 'POST', {
    operationId: newOperationId(),
    version,
    action,
    reason: reason || null
  });

/* ---------- prayer intentions ---------- */

/* publish-anonymous, publish-identified, keep-private or decline */
export const decideIntention = (parishId, id, version, decision) =>
  api(`${base(parishId)}/prayer-intentions/${enc(id)}/decision`, 'POST', {
    operationId: newOperationId(),
    version,
    decision
  });

/* ---------- website sections ---------- */

/* Saves the working draft. `texts` is { en, fr, ar } with { title, body }; a language may be left out until
   the section is submitted. `version` is the working revision's version, when there is one. */
export const saveWebsiteDraft = (parishId, apiKey, texts, version) =>
  api(`${base(parishId)}/website/sections/${enc(apiKey)}/draft`, 'PUT', {
    operationId: newOperationId(),
    version: version || undefined,
    texts
  });
/* submit, return, publish or unpublish a revision (a reason is required to return or unpublish) */
export const websiteAction = (parishId, apiKey, revisionId, version, action, reason) =>
  api(`${base(parishId)}/website/sections/${enc(apiKey)}/revisions/${enc(revisionId)}/actions`, 'POST', {
    operationId: newOperationId(),
    version,
    action,
    reason: reason || null
  });

/* ---------- inbox ---------- */

/* Super admins write to each other as themselves in an inbox of no church (owner, 11 December 2026): the parish inbox
   routes with this reserved id (AdministrationInbox in the API). superAdmins: the others, [{ accountId, displayName }]. */
export const ADMIN_INBOX = 'ad000000000040008000000000000001';
export const superAdmins = () => api('administration/super-admins');

export const conversations = parishId => soft(api(`${base(parishId)}/inbox`)).then(r => r || []);
export const receivedBroadcasts = parishId => soft(api(`${base(parishId)}/broadcasts/mine`)).then(r => r || []);
export const ownReports = parishId => soft(api(`${base(parishId)}/inbox/reports/mine`)).then(r => r || []);
/* Opening a conversation marks it read for this account. */
export const messages = (parishId, id) => api(`${base(parishId)}/inbox/${enc(id)}`);
/* A member writes to the parish office; office staff may write to a linked parishioner's account, or to a
   person from the people list (`{ personId }`, which needs people.read; the API finds the person's one
   linked account and refuses when there is none). One chat per person: when these people already have a
   chat, the API adds the message to it and answers with that chat. The subject is optional. */
export const startConversation = (parishId, subject, body, recipient) =>
  api(`${base(parishId)}/inbox`, 'POST', {
    operationId: newOperationId(),
    subject: subject || null,
    body,
    recipientAccountId: (typeof recipient === 'string' ? recipient : null) || null,
    recipientPersonId: recipient?.personId || null
  });
export const postMessage = (parishId, id, body) =>
  api(`${base(parishId)}/inbox/${enc(id)}/messages`, 'POST', { operationId: newOperationId(), body });
/* A voice note (the browser's recording, checked by the API by its content) and its audio, read with the session. */
export async function postVoice(parishId, id, blob, seconds) {
  const { token } = await api('auth/csrf');
  const form = new FormData();
  form.append('operationId', newOperationId());
  form.append('seconds', String(Math.max(1, Math.round(seconds))));
  form.append('file', blob, 'voice');
  const response = await fetch(`/api/${base(parishId)}/inbox/${enc(id)}/voice`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { Accept: 'application/json', 'X-CSRF-TOKEN': token },
    body: form
  }).catch(() => null);
  const data = await response?.json().catch(() => null);
  if (response?.ok) return data;
  throw new Error(data?.detail || t('The voice message was not sent.', 'لم تُرسل الرسالة الصوتية.'));
}
/* A photo, video or document with an optional caption (25 MB at most; the API checks what it really is). */
export async function postAttachment(parishId, id, file, caption) {
  const { token } = await api('auth/csrf');
  const form = new FormData();
  form.append('operationId', newOperationId());
  if (caption) form.append('caption', caption);
  form.append('file', file, file.name || 'file');
  const response = await fetch(`/api/${base(parishId)}/inbox/${enc(id)}/attachments`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { Accept: 'application/json', 'X-CSRF-TOKEN': token },
    body: form
  }).catch(() => null);
  const data = await response?.json().catch(() => null);
  if (response?.ok) return data;
  throw new Error(data?.detail || t('The file was not sent.', 'لم يُرسل الملف.'));
}
export const attachmentURL = (parishId, conversationId, id) =>
  `/api/${base(parishId)}/inbox/${enc(conversationId)}/messages/${enc(id)}/attachment`;
export const voiceURL = (parishId, conversationId, id) =>
  `/api/${base(parishId)}/inbox/${enc(conversationId)}/messages/${enc(id)}/voice`;
/* Calls: the API only passes the WebRTC offer and answer between the two portals (features/communicate/calls.jsx). */
export const callSettings = () => api('calls/settings');
export const placeCall = (parishId, conversationId, video, sdp) =>
  api(`${base(parishId)}/inbox/${enc(conversationId)}/calls`, 'POST', { video, sdp });
/* The parish's call switches (owner, 2 December 2026): its settings managers read and change them; the people of a chat read them
   for that chat, kept a minute per parish, so its call buttons show only what is on. The API refuses a call that is off anyway. */
export const parishCallSettings = parishId => api(`${base(parishId)}/call-settings`);
export const saveParishCallSettings = (parishId, version, videoCalls, voiceCalls) =>
  api(`${base(parishId)}/call-settings`, 'PUT', { operationId: newOperationId(), version, videoCalls, voiceCalls });
const chatSwitches = new Map();
export function chatCallSettings(parishId, conversationId) {
  const kept = chatSwitches.get(parishId);
  if (kept && Date.now() - kept.at < 60_000) return kept.load;
  const load = api(`${base(parishId)}/inbox/${enc(conversationId)}/call-settings`).catch(error => {
    chatSwitches.delete(parishId);
    throw error;
  });
  chatSwitches.set(parishId, { at: Date.now(), load });
  return load;
}
export const forgetCallSettings = parishId => chatSwitches.delete(parishId);
export const answerCall = (id, sdp) => api(`calls/${enc(id)}/answer`, 'POST', { sdp });
export const endCall = (id, reason) => api(`calls/${enc(id)}/end`, 'POST', { reason });
/* trickle ICE: this side's network candidates, as the browser finds them, for the other side */
export const sendCandidates = (id, candidates) => api(`calls/${enc(id)}/candidates`, 'POST', { candidates });
export const archiveConversation = (parishId, id, archived) =>
  api(`${base(parishId)}/inbox/${enc(id)}/archive?archived=${archived ? 'true' : 'false'}`, 'POST');
/* A super admin deletes a chat (owner, 15 December 2026): the API hides it from everyone in it and keeps it stored;
   it refuses anyone else, whatever the page shows. */
export const deleteConversation = (parishId, id) =>
  api(`${base(parishId)}/inbox/${enc(id)}/delete`, 'POST', { operationId: newOperationId() });
export const conversationOutcome = (parishId, id) => api(`${base(parishId)}/inbox/${enc(id)}/notification-outcome`);
export const messageOutcome = (parishId, conversationId, id) =>
  api(`${base(parishId)}/inbox/${enc(conversationId)}/messages/${enc(id)}/notification-outcome`);
export const reportMessage = (parishId, conversationId, id, explanation) =>
  api(`${base(parishId)}/inbox/${enc(conversationId)}/messages/${enc(id)}/reports`, 'POST', {
    operationId: newOperationId(),
    explanation
  });

/* ---------- exact-message review (platform operators only) ---------- */

export const reviewQueue = async parishId => {
  const [reports, reviews] = await Promise.all([
    soft(api(`${base(parishId)}/message-reports`)),
    soft(api(`${base(parishId)}/message-reviews`))
  ]);
  return { reports: reports || [], reviews: reviews || [] };
};
export const closeReport = (parishId, id, version, note, reporterOutcome) =>
  api(`${base(parishId)}/message-reports/${enc(id)}/close`, 'POST', {
    operationId: newOperationId(),
    version,
    note,
    reporterOutcome
  });
export const requestReview = (parishId, report, reason) =>
  api(`${base(parishId)}/message-reviews`, 'POST', {
    operationId: newOperationId(),
    conversationId: report.conversationId,
    messageId: report.messageId,
    reportId: report.id,
    reason
  });
export const decideReview = (parishId, id, version, approve, reason, accessMinutes) =>
  api(`${base(parishId)}/message-reviews/${enc(id)}/decision`, 'POST', {
    operationId: newOperationId(),
    version,
    approve,
    reason,
    accessMinutes: approve ? accessMinutes : null
  });
export const readReviewedMessage = (parishId, id) => api(`${base(parishId)}/message-reviews/${enc(id)}/message`);
export const closeReview = (parishId, id, version, note, reporterOutcome) =>
  api(`${base(parishId)}/message-reviews/${enc(id)}/close`, 'POST', {
    operationId: newOperationId(),
    version,
    note,
    reporterOutcome: reporterOutcome || null
  });
