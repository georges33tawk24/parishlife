/* Purpose: the administration module's calls to ParishLife.Api, one small function per route, so the
   screens in features/administration and features/oversight never build a URL themselves.
   Main members: listAll (every page of a list that pages with size and cursor), myScopes (the
   organizations and parishes the signed-in account has a capacity in), organization and parish calls,
   appointments, billing, reporting, workflows, the platform homepage, platform lists and account status
   (suspend, reinstate, delete a never-verified account), clergy titles and the parish audit trail. Reasons
   are optional: a blank one is sent as null and the API records a default.

   Routes, DTOs and permissions are those of ParishLife.Api/Controllers (Organizations, Administration,
   Billing, Reporting, Workflows, Publishing/HomepageController). Property names are camelCase and enums
   are strings. Creates carry an operationId; a versioned write sends the version the API returned.
   Only platform operators get the lists of every parish, archdiocese and account; everyone else sees
   what the account reaches through its capacities (GET /api/me/capacities), or opens by reference. */
import { api, newOperationId, notConnected } from '../api.js';
import { multipart } from './requests.js';

const e = encodeURIComponent;
const op = body => ({ operationId: newOperationId(), ...body });
/* an optional reason (owner, 2 December 2026): left blank, none is sent and the API records a default one */
const why = reason => (typeof reason === 'string' && reason.trim()) || null;
const query = params =>
  Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k}=${e(v)}`)
    .join('&');
const withQuery = (path, params) => {
  const q = query(params);
  return q ? `${path}?${q}` : path;
};

/* Every page of a list that pages with size and cursor (Page<T> is { items, continuationToken }). */
async function listAll(path, { limit = 1000, size = 50, params = {} } = {}) {
  const items = [];
  let cursor = '';
  do {
    const page = await api(withQuery(path, { ...params, size, cursor }));
    items.push(...(page?.items || []));
    cursor = page?.continuationToken || '';
  } while (cursor && items.length < limit);
  return items;
}
/* A 403 means "not allowed here"; a route the API does not answer means not connected: either way the list is empty. */
export const orEmpty = (promise, empty = []) =>
  promise.catch(error => (error.status === 403 || error.message === notConnected ? empty : Promise.reject(error)));

/* What the account may reach: GET /api/me/capacities lists Priest, ParishGrant, MinistryLeader (a parish),
   Bishop and ArchdioceseAdmin (an archdiocese) and PlatformOperator (the platform). */
export async function myScopes() {
  const capacities = (await api('me/capacities').catch(() => [])) || [];
  const archdioceses = new Map(),
    parishes = new Map();
  let operator = false;
  for (const c of capacities) {
    /* The operator's per-parish capacities (every verified parish) are not organizations the account itself holds;
       the Platform tab lists every parish instead. */
    if (c.kind === 'PlatformOperator') {
      operator = true;
      continue;
    }
    if (c.archdioceseId) {
      const a = archdioceses.get(c.archdioceseId) || { id: c.archdioceseId, name: '', kinds: [], appointmentIds: [] };
      if (['Bishop', 'ArchdioceseAdmin'].includes(c.kind)) {
        a.name = c.scopeName || a.name;
        a.kinds = [...new Set([...a.kinds, c.kind])];
        if (c.appointmentId) a.appointmentIds.push(c.appointmentId);
      }
      archdioceses.set(c.archdioceseId, a);
    }
    if (c.parishId) {
      const p = parishes.get(c.parishId) || { id: c.parishId, name: c.scopeName || '', kinds: [], archdioceseId: null };
      p.kinds = [...new Set([...p.kinds, c.kind])];
      p.archdioceseId ||= c.archdioceseId || null;
      parishes.set(c.parishId, p);
    }
  }
  return {
    operator,
    bishop: [...archdioceses.values()].some(a => a.kinds.includes('Bishop')),
    archdioceses: [...archdioceses.values()].filter(a => a.kinds.length),
    parishes: [...parishes.values()]
  };
}

/* ---- Organizations ---- */
export const getArchdiocese = id => api(`archdioceses/${e(id)}`); // Versioned<ArchdioceseDto>
export const getParish = id => api(`parishes/${e(id)}`); // Versioned<ParishDto>
export const registerArchdiocese = ({ name, locality }) => api('archdioceses', 'POST', op({ name, locality }));
export const registerParish = ({ name, locality, contact, declaredArchdiocese, archdioceseId }) =>
  api(
    'parishes',
    'POST',
    op({
      name,
      locality,
      contact,
      declaredArchdiocese: declaredArchdiocese || null,
      archdioceseId: archdioceseId || null
    })
  );
/* Hands the parish's control to its appointed priest (username or email). */
/* who: { accountId } picked in the search, or { account } typed (username or email). */
export const handOverControl = (parishId, version, who) =>
  api(`parishes/${e(parishId)}/control`, 'POST', op({ version, ...who }));
/* Verification needs the version the operator inspected (GET /api/administration/...-verifications/{id}). */
export const inspectParishVerification = id => api(`administration/parish-verifications/${e(id)}`);
export const inspectArchdioceseVerification = id => api(`administration/archdiocese-verifications/${e(id)}`);
export const verifyParish = (id, version, evidenceReference) =>
  api(`parishes/${e(id)}/verify`, 'POST', op({ version, evidenceReference }));
export const verifyArchdiocese = (id, version, evidenceReference) =>
  api(`archdioceses/${e(id)}/verify`, 'POST', op({ version, evidenceReference }));
/* a super admin corrects the details, or deletes a registration that was never verified (owner, 29 November 2026) */
export const updateParish = (id, version, details) => api(`parishes/${e(id)}`, 'PUT', op({ version, ...details }));
export const removeParish = (id, version, reason) =>
  api(`parishes/${e(id)}/remove`, 'POST', op({ version, reason: why(reason) }));
export const updateArchdiocese = (id, version, details) =>
  api(`archdioceses/${e(id)}`, 'PUT', op({ version, ...details }));
export const removeArchdiocese = (id, version, reason) =>
  api(`archdioceses/${e(id)}/remove`, 'POST', op({ version, reason: why(reason) }));
/* action: suspend | reinstate | close (the jurisdiction bishop) */
export const changeParishStatus = (id, version, action, reason) =>
  api(`parishes/${e(id)}/status`, 'POST', op({ version, action, reason: why(reason) }));
/* the parish and its version for its bishop or a super admin, before a status change (the ordinary parish read refuses them) */
export const parishStatus = id => api(`parishes/${e(id)}/status`); // Versioned<ParishDto>
export const parishStatusHistory = id => api(`parishes/${e(id)}/status/history`);
export const parishOfficeCoverage = id => api(`parishes/${e(id)}/office/coverage`);
export const getParishLocation = id => api(`parishes/${e(id)}/location`);
export const setParishLocation = (id, body) => api(`parishes/${e(id)}/location`, 'PUT', op(body));
export const proposeAssociation = (id, version, archdioceseId) =>
  api(`parishes/${e(id)}/association-requests`, 'POST', op({ version, archdioceseId }));
export const getAssociation = (id, requestId) => api(`parishes/${e(id)}/association-requests/${e(requestId)}`);
export const decideAssociation = (id, requestId, version, accept) =>
  api(`parishes/${e(id)}/association-requests/${e(requestId)}/decision`, 'POST', op({ version, accept }));
export const proposeJurisdiction = (id, body) => api(`parishes/${e(id)}/jurisdiction-proposals`, 'POST', op(body));
/* the proposals still waiting (Versioned list); 404 when none is addressed to this account */
export const pendingJurisdiction = id =>
  api(`parishes/${e(id)}/jurisdiction-proposals`).catch(err => (err.status === 404 ? [] : Promise.reject(err)));
/* the billing requests still waiting (AssociationDto list); 404 when none is addressed to this account */
export const pendingAssociations = id =>
  api(`parishes/${e(id)}/association-requests`).catch(err => (err.status === 404 ? [] : Promise.reject(err)));
/* how far the church's setup has come (ParishSetupDto: one yes/no per step, and complete) */
export const parishSetup = id => api(`parishes/${e(id)}/setup`);
export const getJurisdiction = (id, proposalId) => api(`parishes/${e(id)}/jurisdiction-proposals/${e(proposalId)}`);
/* A super admin moves a placed church to another archdiocese in one step (MoveParishJurisdictionDto: version,
   archdioceseId, reason, currentPassword, currentCode). */
export const moveJurisdiction = (id, body) => api(`parishes/${e(id)}/jurisdiction/move`, 'POST', op(body));
export const decideJurisdiction = (id, proposalId, body) =>
  api(`parishes/${e(id)}/jurisdiction-proposals/${e(proposalId)}/decision`, 'POST', op(body));

/* Parish office grants (GrantAccessDto, RevokeAccessDto): the parish version is required. */
export const grantAccess = (parishId, body) => api(`parishes/${e(parishId)}/grants`, 'PUT', op(body));
export const revokeAccess = (parishId, body) => api(`parishes/${e(parishId)}/grants/revoke`, 'POST', op(body));

/* ---- Appointments ---- */
/* Staff appointments in an archdiocese; priest appointments in a parish of it (with the head designation). */
const staffBase = (archdioceseId, parishId) =>
  parishId
    ? `archdioceses/${e(archdioceseId)}/parishes/${e(parishId)}/priest-appointments`
    : `archdioceses/${e(archdioceseId)}/staff-appointments`;
export const appointmentScope = (a, p) => api(`${staffBase(a, p)}/scope`);
export const listAppointments = (a, p) => listAll(staffBase(a, p));
export const inviteAppointment = (a, p, body) => api(staffBase(a, p), 'POST', op(body));
export const respondAppointment = (a, p, id, body) => api(`${staffBase(a, p)}/${e(id)}/response`, 'POST', op(body));
export const actAppointment = (a, p, id, body) => api(`${staffBase(a, p)}/${e(id)}/actions`, 'POST', op(body));
export const designateHead = (a, p, id, body) => api(`${staffBase(a, p)}/${e(id)}/head-designation`, 'PUT', op(body));
export const endHead = (a, p, id, body) => api(`${staffBase(a, p)}/${e(id)}/head-designation/end`, 'POST', op(body));
/* Who to appoint is found by typing part of a name, username or email (at least 2 characters): only the archdiocese's
   bishop or a super admin may search; the email comes back masked (owner, 2 December 2026: no account references). */
export const searchCandidates = (a, q, size = 8) =>
  api(withQuery(`archdioceses/${e(a)}/appointment-candidates`, { q: String(q || '').trim(), size }));
/* The same search over every account, for super admins (office access, parish control, clergy titles). */
export const searchAccounts = (q, size = 8) =>
  api(withQuery('administration/account-candidates', { q: String(q || '').trim(), size }));
/* The appointment document (PDF, JPEG or PNG, up to 10 MB), uploaded before the appointment that names it; private. */
export const uploadAppointmentEvidence = (a, file) => multipart(`/api/archdioceses/${e(a)}/appointment-evidence`, file);
export const appointmentEvidenceURL = (a, id) => `/api/archdioceses/${e(a)}/appointment-evidence/${e(id)}`;
/* Bishop appointments: super admins list them; the nominee and super admins read one. */
export const listBishopAppointments = a => listAll(`archdioceses/${e(a)}/bishop-appointments`);
export const proposeBishop = (a, body) => api(`archdioceses/${e(a)}/bishop-appointments`, 'POST', op(body));
export const reviewBishop = (a, id, body) =>
  api(`archdioceses/${e(a)}/bishop-appointments/${e(id)}/review`, 'POST', op(body));
export const respondBishop = (a, id, body) =>
  api(`archdioceses/${e(a)}/bishop-appointments/${e(id)}/response`, 'POST', op(body));

/* ---- Plans and billing ---- */
export const listPlans = () => api('plans');
export const publishPlan = body => api('plans', 'POST', op(body));
export const parishCoverage = parishId => api(`parishes/${e(parishId)}/billing/coverage`);
/* Operator only: free coverage with no invoice (owner decision, 23 November 2026). */
export const grantFreeCoverage = (parishId, body) =>
  api(`parishes/${e(parishId)}/billing/free-coverage`, 'POST', op(body));
export const createInvoice = (parishId, body) => api(`parishes/${e(parishId)}/billing/invoices`, 'POST', op(body));
export const getInvoice = (parishId, id) => api(`parishes/${e(parishId)}/billing/invoices/${e(id)}`);
export const recordCash = (parishId, id, body) =>
  api(`parishes/${e(parishId)}/billing/invoices/${e(id)}/cash-receipts`, 'POST', op(body));
export const payerSchedule = parishId => api(`parishes/${e(parishId)}/payer-schedule`);
export const listPayerTransfers = parishId => listAll(`parishes/${e(parishId)}/payer-transfers`);
export const getPayerTransfer = (parishId, id) => api(`parishes/${e(parishId)}/payer-transfers/${e(id)}`);
/* The direction the API takes (ToArchdiocese or ToParish): away from whoever pays now. "Take over this parish's
   billing" moves it to the archdiocese; the screen once sent ArchdioceseToParish, which the API refused (2 December 2026). */
export const payerDirection = (currentAccountId, parishId) =>
  !currentAccountId || currentAccountId === parishId ? 'ToArchdiocese' : 'ToParish';
/* A plan's decimal places follow its currency (the API derives them); the price field shows an example. */
export const PLAN_CURRENCIES = [
  ['USD', '120.00'],
  ['LBP', '1500000'],
  ['EUR', '110.00']
];
/* Who proposes: the parish's side (first function) or the archdiocese's side (second); the body names the direction. */
export const proposeTransferToArchdiocese = (parishId, archdioceseId, body) =>
  api(`parishes/${e(parishId)}/payer-transfers/archdioceses/${e(archdioceseId)}`, 'POST', op(body));
export const proposeTransferToParish = (archdioceseId, parishId, body) =>
  api(`archdioceses/${e(archdioceseId)}/payer-transfers/parishes/${e(parishId)}`, 'POST', op(body));
export const decideTransfer = (parishId, id, body) =>
  api(`parishes/${e(parishId)}/payer-transfers/${e(id)}/decision`, 'POST', op(body));
export const cancelTransfer = (parishId, id, body) =>
  api(`parishes/${e(parishId)}/payer-transfers/${e(id)}/cancel`, 'POST', op(body));

/* ---- Reporting ---- */
export const platformInsights = (from, to) => api(withQuery('administration/insights', { from, to }));
export const bishopOverview = (archdioceseId, from, to) =>
  api(withQuery(`archdioceses/${e(archdioceseId)}/overview`, { from, to }));
export const bishopMap = archdioceseId => api(`archdioceses/${e(archdioceseId)}/overview/map`);
export const workOverview = parishId => api(`parishes/${e(parishId)}/work-overview`);
export const crmWorklist = (params = {}) => listAll('administration/parish-crm/worklist', { params });
export const getCrm = parishId => api(`administration/parishes/${e(parishId)}/crm`);
export const saveCrm = (parishId, body) => api(`administration/parishes/${e(parishId)}/crm`, 'PUT', op(body));
export const addCrmNote = (parishId, body) => api(`administration/parishes/${e(parishId)}/crm/notes`, 'POST', op(body));
export const crmHistory = parishId => listAll(`administration/parishes/${e(parishId)}/crm/history`);
export const listReportSchedules = () => listAll('report-schedules');
export const createReportSchedule = body => api('report-schedules', 'POST', op(body));
export const actReportSchedule = (id, version, action, reason) =>
  api(`report-schedules/${e(id)}/actions`, 'POST', op({ version, action, reason: reason || null }));
export const listReportDeliveries = () => listAll('report-deliveries');

/* ---- Custom workflows (forms and runs) ---- */
const wf = parishId => `parishes/${e(parishId)}/workflows`;
const runs = parishId => `parishes/${e(parishId)}/workflow-runs`;
export const listWorkflows = parishId => listAll(wf(parishId));
export const createWorkflow = (parishId, body) => api(wf(parishId), 'POST', op(body));
export const saveWorkflowDraft = (parishId, id, body) => api(`${wf(parishId)}/${e(id)}`, 'PUT', op(body));
export const publishWorkflow = (parishId, id, version) =>
  api(`${wf(parishId)}/${e(id)}/publish`, 'POST', op({ version }));
export const setWorkflowMode = (parishId, id, body) => api(`${wf(parishId)}/${e(id)}/mode`, 'POST', op(body));
export const listRuns = (parishId, params = {}) => listAll(runs(parishId), { params });
export const runWorklist = parishId => listAll(`${runs(parishId)}/worklist`);
export const startRun = (parishId, definitionId, body) =>
  api(`parishes/${e(parishId)}/workflows/${e(definitionId)}/runs`, 'POST', op(body));
export const recordRunStep = (parishId, id, body) => api(`${runs(parishId)}/${e(id)}/steps`, 'POST', op(body));
export const actRun = (parishId, id, body) => api(`${runs(parishId)}/${e(id)}/actions`, 'POST', op(body));
export const runHistory = (parishId, id) => listAll(`${runs(parishId)}/${e(id)}/history`, { limit: 200 });

/* ---- The platform homepage (platform operators) ---- */
export const homepageDraft = () => api('administration/homepage/draft');
export const saveHomepageDraft = body => api('administration/homepage/draft', 'PUT', op(body));
export const publishHomepage = body => api('administration/homepage/publish', 'POST', op(body));

/* ---- Accounts and identity ---- */
/* An account's MFA recovery request, opened by account and request reference. */
export const getMfaRecoveryRequest = (accountId, id) =>
  api(`administration/accounts/${e(accountId)}/mfa-recovery-requests/${e(id)}`);
export const reviewMfaRecovery = (accountId, id, body) =>
  api(`administration/accounts/${e(accountId)}/mfa-recovery-requests/${e(id)}/review`, 'POST', op(body));

/* ---- Platform lists and account status (platform operators with MFA; every read is audited) ---- */
/* q searches names, places, usernames and e-mail; status filters (parish: PendingVerification, Verified,
   Closed, Suspended; account: Active, Suspended, Pending). The cursor is the offset the API returned. */
export const platformParishes = (params = {}) => listAll('administration/parishes', { params, limit: 2000, size: 100 });
export const platformArchdioceses = (params = {}) =>
  listAll('administration/archdioceses', { params, limit: 2000, size: 100 });
export const platformAccounts = (params = {}) => listAll('administration/accounts', { params, limit: 2000, size: 100 });
export const platformAccount = accountId => api(`administration/accounts/${e(accountId)}`); // Versioned<PlatformAccountDto>
/* Suspension keeps every record; it ends the account's sessions and stops sign-in until reinstated. */
/* Another verified account with an authenticator becomes a super admin, or stops being one (never one's own). */
export const makeSuperAdmin = (accountId, version, reason) =>
  api(`administration/accounts/${e(accountId)}/super-admin`, 'POST', op({ version, reason: why(reason) }));
export const removeSuperAdmin = (accountId, version, reason) =>
  api(`administration/accounts/${e(accountId)}/super-admin/remove`, 'POST', op({ version, reason: why(reason) }));
export const suspendAccount = (accountId, version, reason) =>
  api(`administration/accounts/${e(accountId)}/suspend`, 'POST', op({ version, reason: why(reason) }));
export const reinstateAccount = (accountId, version, reason) =>
  api(`administration/accounts/${e(accountId)}/reinstate`, 'POST', op({ version, reason: why(reason) }));
/* Closes a verified account for good; proof: { currentPassword, currentCode }, the super admin's own. */
export const closeAccount = (accountId, version, reason, proof) =>
  api(
    `administration/accounts/${e(accountId)}/close`,
    'POST',
    op({ version, reason: why(reason), confirmation: 'CLOSE', ...proof })
  );
/* Gives a locked-out person a way back in: body { newPassword, newEmail (optional), removeAuthenticator }; proof: the super admin's own
   { currentPassword, currentCode }. Refused for one's own account, other super admins, deleted and never-verified accounts. */
export const resetSignIn = (accountId, version, reason, body, proof) =>
  api(
    `administration/accounts/${e(accountId)}/reset-sign-in`,
    'POST',
    op({ version, reason: why(reason), ...body, ...proof })
  );
/* Only an account that never verified is deleted (nothing in a parish can refer to it); a verified one is suspended or closed. */
export const deleteAccount = (accountId, version, reason) =>
  api(`administration/accounts/${e(accountId)}/delete`, 'POST', op({ version, reason: why(reason) }));
export const accountStatusHistory = accountId =>
  listAll(`administration/accounts/${e(accountId)}/status-history`, { limit: 200, size: 25 });

/* ---- Clergy titles: an operator-kept list (empty until an operator types titles in) ---- */
export const listClergyTitles = (includeRetired = false) => api(withQuery('clergy-titles', { includeRetired }));
export const createClergyTitle = body => api('clergy-titles', 'POST', op(body));
export const updateClergyTitle = (id, body) => api(`clergy-titles/${e(id)}`, 'PUT', op(body));
export const clergyTitleOf = accountId => api(`clergy-titles/accounts/${e(accountId)}`);
/* clergyTitleId null removes the title; version is the assignment's ('' before the first one). */
export const assignClergyTitle = (accountId, version, clergyTitleId) =>
  api(`administration/accounts/${e(accountId)}/clergy-title`, 'PUT', op({ version: version || null, clergyTitleId }));

/* ---- The parish audit trail (audit.read): who did which recorded action, when; no reasons ---- */
export const parishAudit = (parishId, limit = 200) => listAll(`parishes/${e(parishId)}/audit`, { limit, size: 100 });
