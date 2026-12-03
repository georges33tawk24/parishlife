/* Purpose: one step to invite a person to complete their account and, for the parish's controller, give them a role at the same time
   (owner decision, 23 November 2026). The person opens the private link, signs up or signs in with their own password, and the role
   applies when they accept. Priests and ministry leaders are appointed elsewhere (the bishop; the priest).
   Main members: ROLE_PRESETS, InvitationLink (the link, copied to the clipboard when shown, with short instructions),
   inviteWithRole (opens the form, then shows the link), unlinkAccount (the office undoes a wrong link). */
import { useEffect, useRef, useState } from 'react';
import { openDrawer, openModal, toast } from '../../ui/ui.jsx';
import { Icon } from '../../ui/icons.jsx';
import { bus } from '../../model/store.js';
import { DrawerForm } from '../../ui/forms.jsx';
import * as D from '../../model/data.js';
import { t } from '../../../lib/i18n.js';
import { api, loadSession, session, newOperationId } from '../../model/api.js';
import { PermissionPicker } from '../administration/permission-picker.jsx';

export const ROLE_PRESETS = {
  none: [],
  secretary: [
    'people.read',
    'people.write',
    'requests.manage',
    'sacraments.record',
    'documents.release',
    'schedule.read',
    'schedule.manage',
    'registrations.manage',
    'registrations.checkin',
    'communications.manage',
    'facilities.manage'
  ],
  treasurer: ['finance.read', 'finance.enter', 'finance.approve', 'finance.post', 'people.read', 'reports.read']
};

const showLink = (p, result) => {
  const link = new URL('index.html', location.href);
  link.hash = 'invite=' + new URLSearchParams({ p: session.parishId, i: result.id, t: result.token });
  openModal({
    title: t('Account invitation', 'دعوة الحساب'),
    body: <InvitationLink p={p} href={link.href} withRole={!!result.roleAllows?.length} />,
    // "Done" sits at the end of the footer (the right in English, the left in Arabic).
    foot: (
      <button className="btn btn-primary" data-close="" style={{ marginInlineStart: 'auto' }}>
        {t('Done', 'تم')}
      </button>
    )
  });
};

/* The link the office sends. It is copied to the clipboard as soon as it is shown; a browser that refuses (no permission,
   or the press that created it was too long ago) leaves the link selected and the copy button at the end of the field. */
function InvitationLink({ p, href, withRole }) {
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
        <b>{p.lat}</b>
      </p>
      <ul style={{ margin: '0 0 16px', paddingInlineStart: 20, display: 'grid', gap: 4 }}>
        <li>
          {t('Send', 'أرسل')} <b>{t('this private link', 'هذا الرابط الخاص')}</b>{' '}
          {t('to the person by WhatsApp or email.', 'إلى الشخص عبر واتساب أو البريد.')}
        </li>
        <li>
          {t('They open it and', 'يفتحه ثم')} <b>{t('sign up or sign in', 'يسجّل أو يدخل')}</b>{' '}
          {t('with their own password.', 'بكلمة مروره الخاصة.')}
        </li>
        <li>
          {t('Their account is then', 'يُربط حسابه عندها')} <b>{t('linked to this record', 'بهذا السجل')}</b>.
        </li>
        <li>
          {t('The link', 'ينتهي الرابط')} <b>{t('expires after seven days', 'بعد سبعة أيام')}</b>.
        </li>
        {withRole ? (
          <li>
            {t('Their', 'يُطبَّق')} <b>{t('role applies when they accept', 'دوره عند القبول')}</b>
            {t('; staff also turn on the', '، وعلى الموظفين تفعيل')} <b>{t('authenticator', 'المصادِق')}</b>{' '}
            {t('in My account.', 'في حسابي.')}
          </li>
        ) : null}
      </ul>
      <div className="formrow">
        <label className="label" htmlFor="invite-link">
          {t('Private invitation link', 'رابط الدعوة الخاص')}
        </label>
        <div className="field">
          <input
            ref={field}
            id="invite-link"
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
            aria-label={t('Copy the link', 'نسخ الرابط')}
            title={t('Copy the link', 'نسخ الرابط')}
            onClick={copy}
          >
            <Icon name={copied ? 'check' : 'copy'} size={16} />
          </button>
        </div>
        <span className="help" role="status" aria-live="polite">
          {copied === true
            ? t('Copied to the clipboard.', 'نُسخ إلى الحافظة.')
            : copied === false
              ? t(
                  'The browser did not allow copying: press the copy button, or copy the selected link.',
                  'لم يسمح المتصفح بالنسخ: اضغط زر النسخ، أو انسخ الرابط المحدَّد.'
                )
              : null}
        </span>
      </div>
    </>
  );
}

function InviteForm({ p }) {
  const [kind, setKind] = useState('none');
  const issued = useRef(null);
  return (
    <DrawerForm
      label={t('Create the link', 'إنشاء الرابط')}
      save={async (v, form) => {
        const allows = kind === 'custom' ? new FormData(form).getAll('allow') : ROLE_PRESETS[kind];
        if (kind === 'custom' && !allows.length)
          throw new Error(t('Tick at least one permission.', 'اختر صلاحية واحدة على الأقل.'));
        issued.current = await api(
          `parishes/${encodeURIComponent(session.parishId)}/people/${encodeURIComponent(p.id)}/invitations`,
          'POST',
          { operationId: newOperationId(), allows }
        );
      }}
      // DrawerForm closes the drawer after saving; then the link is shown.
      done={() => showLink(p, issued.current)}
    >
      <label className="formrow">
        <span className="label">{t('Role in the parish', 'الدور في الرعية')}</span>
        <select className="select" value={kind} onChange={e => setKind(e.target.value)}>
          <option value="none">{t('Parishioner (no office access)', 'من أبناء الرعية (بلا صلاحيات مكتب)')}</option>
          <option value="secretary">{t('Secretary', 'أمين السرّ')}</option>
          <option value="treasurer">{t('Treasurer', 'أمين الصندوق')}</option>
          <option value="custom">{t('Choose permissions…', 'اختيار الصلاحيات…')}</option>
        </select>
        <span className="help">
          {t(
            'Priests are appointed by the bishop, and ministry leaders by the priest.',
            'يعيّن المطران الكهنة، ويعيّن الكاهن قادة الأخويات.'
          )}
        </span>
      </label>
      {kind === 'custom' ? <PermissionPicker /> : null}
    </DrawerForm>
  );
}

export function inviteWithRole(p) {
  openDrawer({ title: t('Invite to complete account', 'دعوة لإكمال الحساب'), sub: p.lat, body: <InviteForm p={p} /> });
}

/* The office undoes a person record's link to a sign-in account (for example one accepted by the wrong account). The record and the
   account both stay; a new invitation can then be sent to the right person. */
export function unlinkAccount(p) {
  openDrawer({
    title: t('Unlink account', 'فكّ ربط الحساب'),
    sub: p.lat,
    body: (
      <DrawerForm
        label={t('Unlink', 'فكّ الربط')}
        saved={t('Account unlinked', 'فُكّ ربط الحساب')}
        save={v =>
          api(
            `parishes/${encodeURIComponent(session.parishId)}/people/${encodeURIComponent(p.id)}/account-link/remove`,
            'POST',
            { operationId: newOperationId(), reason: v.reason }
          )
        }
        // The record is no longer linked: the menu offers an invitation again, and the account's own name returns at the
        // top right without signing out.
        done={async () => {
          p.accountLinked = false;
          delete D.ACCOUNTS[p.id];
          await loadSession().catch(() => {});
          bus.refresh();
        }}
      >
        <p className="help">
          {t(
            'The sign-in account is no longer linked to this record. Nothing is deleted. Send a new invitation to the right person afterwards.',
            'لا يعود حساب الدخول مرتبطاً بهذا السجل. لا يُحذف شيء. أرسل بعدها دعوة جديدة إلى الشخص الصحيح.'
          )}
        </p>
        <label className="formrow">
          <span className="label">{t('Reason', 'السبب')}</span>
          <textarea className="textarea" name="reason" required maxLength="500" />
        </label>
      </DrawerForm>
    )
  });
}
