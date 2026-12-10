/* Purpose: form parts of the appointment drawers (owner, 2 December 2026: no account or evidence references). AccountSearch
   finds the person by typing part of a name, username or email (at least 2 characters; the archdiocese's bishop searches with
   his archdioceseId, a super admin with or without one) and keeps the picked account in a hidden field. EvidenceField asks how the appointment was made
   (verbally, by a document, or both) and takes the document file; evidenceBody uploads it and returns what the API wants.
   The password-and-code confirmation and the duty tick boxes come from the shared ui/proof-box.jsx and ui/check-list.jsx.
   With byEmail (owner, 8 December 2026), a person not on ParishLife yet is named with their email instead: the API keeps the invitation
   and returns a private link (staff-invite-link.jsx) that they claim after signing up with that email.
   Main members: AccountSearch, EvidenceField, evidenceBody, pickedAccount. */
import { useEffect, useState } from 'react';
import * as A from '../../model/modules/administration-api.js';
import { L } from './workspace-forms.jsx';

const MAX_BYTES = 10 * 1024 * 1024;

/* The account picked in the search, read from the hidden field: the save refuses a form with nobody picked. */
export const pickedAccount = v => {
  if (v.accountId) return v.accountId;
  if (v.inviteeEmail?.trim()) return null; // invited by email
  throw new Error(L('Choose the person from the matches first.', 'اختر الشخص من النتائج أولاً.'));
};

/* The username beside the name. Someone who signed up themselves has their email as username (the API masks it for a bishop), so
   it is shown once, without an @ before it. */
const handleOf = c =>
  c.userName?.includes('@') ? c.userName : [c.userName && '@' + c.userName, c.maskedEmail].filter(Boolean).join(' · ');

/* onPick(account or null), for a form that shows more about the picked person. */
export function AccountSearch({
  archdioceseId = '',
  name = 'accountId',
  label = L('Person', 'الشخص'),
  byEmail = false,
  onPick
}) {
  const [email, setEmail] = useState(false);
  const [q, setQ] = useState(''),
    [matches, setMatches] = useState([]),
    [picked, setPicked] = useState(null),
    [status, setStatus] = useState('');
  useEffect(() => {
    const text = q.trim();
    if (picked || email || text.length < 2) {
      setMatches([]);
      setStatus('');
      return undefined;
    }
    let live = true;
    setStatus(L('Searching…', 'جارٍ البحث…'));
    const timer = setTimeout(() => {
      (archdioceseId ? A.searchCandidates(archdioceseId, text) : A.searchAccounts(text)).then(
        page => {
          if (!live) return;
          const items = page?.items || [];
          setMatches(items);
          setStatus(
            items.length
              ? ''
              : L(
                  'No matching account. They need an account with a verified email first.',
                  'لا حساب مطابق. يلزمه أولاً حساب ببريد موثّق.'
                )
          );
        },
        error => live && setStatus(error.message)
      );
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [q, picked, email, archdioceseId]);
  const pick = c => {
    setPicked(c);
    onPick?.(c);
  };
  const nameOf = c => c.displayName || c.userName;
  return (
    <div className="formrow" data-account-search="">
      <span className="label">{label}</span>
      <input type="hidden" name={name} value={picked?.accountId || ''} />
      {email ? (
        <div className="invite-by-email" data-invite-by-email="">
          <label className="formrow">
            <span className="label">{L('Full name', 'الاسم الكامل')}</span>
            <input className="input" name="inviteeName" required maxLength="120" autoComplete="off" />
          </label>
          <label className="formrow">
            <span className="label">{L('Email', 'البريد الإلكتروني')}</span>
            <input
              className="input"
              name="inviteeEmail"
              type="email"
              required
              maxLength="254"
              dir="ltr"
              autoComplete="off"
            />
            <span className="help">
              {L(
                'They receive a private link and sign up with this email. If it already belongs to a verified account, that account is invited directly.',
                'يصله رابط خاص ويسجّل بهذا البريد. إن كان لحساب موثّق، يُدعى ذلك الحساب مباشرة.'
              )}
            </span>
          </label>
          <button type="button" className="btn btn-ghost btn-dense" onClick={() => setEmail(false)}>
            {L('Search by name instead', 'البحث بالاسم بدلاً من ذلك')}
          </button>
        </div>
      ) : picked ? (
        <div className="toolbar">
          <span data-account-picked="">
            <b>{nameOf(picked)}</b> <small className="dim">{handleOf(picked)}</small>
          </span>
          <button type="button" className="btn btn-secondary btn-dense" onClick={() => pick(null)}>
            {L('Change', 'تغيير')}
          </button>
        </div>
      ) : (
        <>
          <input
            className="input"
            type="search"
            value={q}
            onChange={e => setQ(e.target.value)}
            onKeyDown={e => {
              // Enter takes the only match instead of sending the form with nobody picked
              if (e.key !== 'Enter') return;
              e.preventDefault();
              if (matches.length === 1) pick(matches[0]);
            }}
            placeholder={L('Type a name, username or email', 'اكتب اسماً أو اسم مستخدم أو بريداً')}
            aria-label={label}
            autoComplete="off"
          />
          <span className="help">
            {L(
              'At least 2 letters. Only active, verified accounts are shown.',
              'حرفان على الأقل. تظهر الحسابات الفعّالة والموثّقة فقط.'
            )}
          </span>
          {status ? (
            <span className="help" role="status">
              {status}
            </span>
          ) : null}
          {matches.length ? (
            <ul className="plain-list" data-account-matches="">
              {matches.map(c => (
                <li key={c.accountId}>
                  <button type="button" className="btn btn-ghost btn-dense" onClick={() => pick(c)}>
                    <b>{nameOf(c)}</b> <small className="dim">{handleOf(c)}</small>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {byEmail ? (
            <button
              type="button"
              className="btn btn-ghost btn-dense"
              data-invite-email-mode=""
              onClick={() => setEmail(true)}
            >
              {L('Not on ParishLife yet? Invite by email', 'ليس على ParishLife بعد؟ ادعُه بالبريد')}
            </button>
          ) : null}
        </>
      )}
    </div>
  );
}

export function EvidenceField() {
  const [kind, setKind] = useState('Verbal');
  const options = [
    ['Verbal', L('Verbally', 'شفهياً')],
    ['Document', L('By a document', 'بوثيقة')],
    ['Both', L('Both', 'الاثنان')]
  ];
  return (
    <fieldset className="formrow" data-evidence-field="">
      <legend className="label">{L('How was this appointment made?', 'كيف تمّ هذا التعيين؟')}</legend>
      <div className="toolbar">
        {options.map(([value, label]) => (
          <label key={value} className="check">
            <input
              type="radio"
              name="evidenceKind"
              value={value}
              checked={kind === value}
              onChange={() => setKind(value)}
            />
            {label}
          </label>
        ))}
      </div>
      {kind !== 'Verbal' ? (
        <label className="formrow">
          <span className="label">{L('The document', 'الوثيقة')}</span>
          <input
            className="input"
            type="file"
            name="evidenceFile"
            accept="application/pdf,image/jpeg,image/png"
            required
          />
          <span className="help">
            {L('PDF, JPEG or PNG, up to 10 MB. It stays private.', 'PDF أو JPEG أو PNG، حتى 10 ميغابايت. تبقى خاصة.')}
          </span>
        </label>
      ) : null}
    </fieldset>
  );
}

/* What the API takes for the evidence: the choice, and the uploaded document's id for Document or Both. */
export async function evidenceBody(archdioceseId, v) {
  const kind = ['Verbal', 'Document', 'Both'].includes(v.evidenceKind) ? v.evidenceKind : 'Verbal';
  if (kind === 'Verbal') return { evidenceKind: kind, evidenceFileId: null };
  const file = v.evidenceFile;
  if (!file || typeof file === 'string' || !file.size)
    throw new Error(L('Attach the appointment document.', 'أرفق وثيقة التعيين.'));
  if (file.size > MAX_BYTES) throw new Error(L('The document is larger than 10 MB.', 'الوثيقة أكبر من 10 ميغابايت.'));
  const uploaded = await A.uploadAppointmentEvidence(archdioceseId, file);
  return { evidenceKind: kind, evidenceFileId: uploaded.id };
}
