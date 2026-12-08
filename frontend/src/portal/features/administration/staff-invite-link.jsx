/* Purpose: after inviting a priest or archdiocese staff member who is not on ParishLife yet (owner, 8 December 2026), shows the
   private link once: copied to the clipboard at once, with a copy button, and whether the invitation email went out. The person opens
   it, signs up with that email and their own password, and finds the invitation in My account (Portal.jsx claims it).
   Main members: staffInviteHref (the link the API also emails) and showStaffInviteLink. */
import { useEffect, useRef, useState } from 'react';
import { Icon, openModal } from '../../ui/ui.jsx';
import { L } from './workspace-forms.jsx';

export const staffInviteHref = result => {
  const link = new URL('index.html', location.href);
  const query = new URLSearchParams({ a: result.archdioceseId, ...(result.parishId ? { p: result.parishId } : {}) });
  query.set('i', result.id);
  query.set('t', result.claimToken);
  link.hash = 'staff-invite=' + encodeURIComponent(query.toString());
  return link.href;
};

function LinkBody({ result, href }) {
  const [copied, setCopied] = useState(null);
  const field = useRef(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(href);
      setCopied(true);
    } catch {
      field.current?.select();
      setCopied(false);
    }
  };
  useEffect(() => {
    copy();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <p>
        <b>{result.accountName}</b> · {result.pendingEmail}
      </p>
      <p className="help" data-invite-email-sent={result.inviteEmailSent ? 'yes' : 'no'}>
        {result.inviteEmailSent
          ? L(
              'The invitation was emailed to them. You can also send this link yourself.',
              'أُرسلت الدعوة إليه بالبريد. يمكنك أيضاً إرسال هذا الرابط بنفسك.'
            )
          : L(
              'No email was sent from here: send them this link yourself (WhatsApp or email).',
              'لم يُرسل بريد من هنا: أرسل إليه هذا الرابط بنفسك (واتساب أو بريد).'
            )}
      </p>
      <ul style={{ margin: '0 0 16px', paddingInlineStart: 20, display: 'grid', gap: 4 }}>
        <li>
          {L(
            'They open the link and sign up with this email and their own password.',
            'يفتح الرابط ويسجّل بهذا البريد وبكلمة مروره الخاصة.'
          )}
        </li>
        <li>{L('The invitation then waits in their My account.', 'تنتظره الدعوة بعدها في حسابي.')}</li>
        <li>{L('They turn on the authenticator and accept within 14 days.', 'يفعّل المصادِق ويقبل خلال 14 يوماً.')}</li>
      </ul>
      <div className="formrow">
        <label className="label" htmlFor="staff-invite-link">
          {L('Private invitation link', 'رابط الدعوة الخاص')}
        </label>
        <div className="field">
          <input
            ref={field}
            id="staff-invite-link"
            className="value"
            readOnly
            dir="ltr"
            value={href}
            onClick={e => e.target.select()}
            style={{ border: 0, background: 'none', minWidth: 0, font: '400 13px/1 var(--mono)' }}
          />
          <button
            type="button"
            className="iconbtn"
            style={{ alignSelf: 'center', marginInlineEnd: 4 }}
            aria-label={L('Copy the link', 'نسخ الرابط')}
            title={L('Copy the link', 'نسخ الرابط')}
            onClick={copy}
          >
            <Icon name={copied ? 'check' : 'copy'} size={16} />
          </button>
        </div>
        <span className="help" role="status" aria-live="polite">
          {copied === true
            ? L('Copied to the clipboard.', 'نُسخ إلى الحافظة.')
            : copied === false
              ? L('Press the copy button to copy it.', 'اضغط زر النسخ لنسخه.')
              : ''}
        </span>
      </div>
    </>
  );
}

export function showStaffInviteLink(result) {
  openModal({
    title: L('Invitation by email', 'دعوة بالبريد'),
    body: <LinkBody result={result} href={staffInviteHref(result)} />,
    foot: (
      <button className="btn btn-primary" data-close="" style={{ marginInlineStart: 'auto' }}>
        {L('Done', 'تم')}
      </button>
    )
  });
}
