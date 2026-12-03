/* Purpose: "Invitations to serve" on My account (owner, 3 December 2026): a person the bishop invited as a priest or as
   archdiocese staff sees the invitation here and accepts or declines it. Nominees hold no appointment yet, so they cannot
   reach the Administration lists where such invitations are shown.
   Routes: GET auth/staff-appointments (the account's own appointments, a safe page) and POST …/staff-appointments/{id}/response
   or …/parishes/{p}/priest-appointments/{id}/response (respondAppointment). Answering needs the authenticator on; the API refuses
   otherwise and its message is shown.
   Main member: StaffInvitations (renders nothing when no invitation is pending). */
import { useEffect, useState } from 'react';
import { api } from '../../model/api.js';
import { respondAppointment } from '../../model/modules/administration-api.js';
import { t } from '../../../lib/i18n.js';
import { Panel } from '../../ui/ui.jsx';
import { openForm } from '../administration/workspace-forms.jsx';

const ROLE = () => ({ Priest: t('Priest', 'كاهن'), ArchdioceseAdmin: t('Archdiocese staff', 'موظف أبرشية') });
const day = value => (value ? new Date(value).toLocaleDateString(t('en-GB', 'ar-LB')) : '');

export function StaffInvitations() {
  const [rows, setRows] = useState([]);
  const load = () =>
    api('auth/staff-appointments?size=25')
      .then(page => setRows((page.items || []).filter(row => row.value.status === 'Invited')))
      .catch(() => setRows([]));
  useEffect(() => {
    load();
  }, []);
  if (!rows.length) return null;
  const answer = ({ value: a, version }) =>
    openForm({
      title: t('Answer the invitation', 'الردّ على الدعوة'),
      sub: `${ROLE()[a.role] || a.role} · ${a.scopeName}`,
      fields: [
        {
          name: 'accept',
          label: t('Decision', 'القرار'),
          type: 'select',
          options: [
            ['true', t('Accept', 'قبول')],
            ['false', t('Decline', 'رفض')]
          ]
        },
        { name: 'reason', label: t('Reason (optional)', 'السبب (اختياري)'), required: false }
      ],
      saved: t('Answer sent', 'أُرسل الردّ'),
      save: v =>
        respondAppointment(a.archdioceseId, a.role === 'Priest' ? a.parishId : null, a.id, {
          version,
          accept: v.accept === 'true',
          reason: v.reason || null
        }),
      done: load
    });
  return (
    <Panel title={t('Invitations to serve', 'دعوات للخدمة')}>
      <p className="help">
        {t(
          'The bishop invited you. Accepting needs the authenticator turned on in Sign-in and security below.',
          'دعاك المطران. يتطلّب القبول تفعيل المصادِق في الدخول والأمان أدناه.'
        )}
      </p>
      <ul className="staff-invites" data-staff-invitations="">
        {rows.map(row => (
          <li key={row.value.id} className="staff-invite">
            <span>
              <strong>{ROLE()[row.value.role] || row.value.role}</strong> · {row.value.scopeName}
              <span className="help">
                {' '}
                {t('Answer by', 'الردّ قبل')} {day(row.value.acceptBy)}
                {row.value.restrictions ? ' · ' + row.value.restrictions : ''}
              </span>
            </span>
            <button type="button" className="btn btn-primary btn-dense" onClick={() => answer(row)}>
              {t('Answer', 'ردّ')}
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
