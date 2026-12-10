/* Purpose: the Appointments tab of the workspace: bishop appointments, parish priests (with the head priest designation),
   archdiocese staff, and office access (grants), on ParishLife.Api's bishop-appointment, priest-appointment, staff-appointment
   and grant routes. Owner, 2 December 2026: nobody types an account or appointment reference. The person is found by name
   (AccountSearch), duties are grouped checkboxes with one optional restrictions note, the form has no accept-by or review date
   (the API gives 14 days to answer), evidence is Verbal, Document or Both with the document attached, actions start from the
   listed appointment, and only churches placed under the chosen archdiocese are offered for a priest.
   Main member: Appointments. */
import { useState } from 'react';
import { Pill, openDrawer } from '../../ui/ui.jsx';
import { Select } from '../../ui/components.jsx';
import { DrawerForm } from '../../ui/forms.jsx';
import { bareId, session } from '../../model/api.js';
import * as A from '../../model/modules/administration-api.js';
import { useLoad } from './use-load.js';
import { L, Row, Rows, Section, Fields, openForm, startOfDay, shortDay } from './workspace-forms.jsx';
import { proofFields } from '../../ui/proof-box.jsx';
import { PRIEST_DUTY_GROUPS, ARCHDIOCESE_DUTY_GROUPS } from './permission-picker.jsx';
import { AccountSearch, EvidenceField, evidenceBody, pickedAccount } from './appointment-fields.jsx';
import { OfficeAccess } from './office-access.jsx';
import { ClergyTitles } from './clergy-titles.jsx';
import { showStaffInviteLink } from './staff-invite-link.jsx';
import { todayIso } from '../../../lib/dates.js';

const yesNo = [
  ['true', L('Accept', 'قبول')],
  ['false', L('Decline', 'رفض')]
];
const STATUS = {
  Invited: [L('Invited', 'مدعوّ'), 'warning'],
  PendingReview: [L('Awaiting review', 'بانتظار المراجعة'), 'warning'],
  Active: [L('Active', 'فعّال'), 'success'],
  Accepted: [L('Accepted', 'مقبول'), 'success'],
  Scheduled: [L('Scheduled', 'مجدول'), 'info'],
  Suspended: [L('Suspended', 'معلّق'), 'danger'],
  Revoked: [L('Revoked', 'مسحوب'), ''],
  Declined: [L('Declined', 'مرفوض'), ''],
  Rejected: [L('Rejected', 'مرفوض'), ''],
  Expired: [L('Expired', 'منتهٍ'), '']
};
const StatusPill = ({ status }) => (
  <Pill label={(STATUS[status] || [status])[0]} tone={(STATUS[status] || [])[1] || ''} />
);
const ROLE = { Priest: L('Priest', 'كاهن'), ArchdioceseAdmin: L('Archdiocese staff', 'موظف أبرشية') };
const EVIDENCE = {
  Verbal: L('Made verbally', 'تمّ شفهياً'),
  Document: L('By a document', 'بوثيقة'),
  Both: L('Verbally and by a document', 'شفهياً وبوثيقة')
};
const own = a => !!session.user?.id && bareId(a.accountId) === bareId(session.user.id);

/* What the appointment rests on, with a link to the private document for those who may open it. */
const evidenceLine = (archdioceseId, a) =>
  a.evidenceKind ? (
    <>
      {EVIDENCE[a.evidenceKind] || a.evidenceKind}
      {a.evidenceFileId ? (
        <>
          {' · '}
          <a
            className="text-link"
            href={A.appointmentEvidenceURL(archdioceseId, a.evidenceFileId)}
            target="_blank"
            rel="noopener"
            data-evidence-file=""
          >
            {L('Open the document', 'فتح الوثيقة')}
          </a>
        </>
      ) : null}
    </>
  ) : a.evidenceReference ? (
    `${L('Evidence', 'الإثبات')}: ${a.evidenceReference}`
  ) : null;

function List({ archdioceseId, parishId, canInvite }) {
  const { data, error, reload } = useLoad(
    () => A.orEmpty(A.listAppointments(archdioceseId, parishId)),
    [archdioceseId, parishId]
  );
  const invite = async () => {
    const scope = await A.appointmentScope(archdioceseId, parishId);
    let created = null; // an email invitation's answer carries its private link, shown once after saving
    openDrawer({
      title: parishId ? L('Appoint a priest', 'تعيين كاهن') : L('Appoint archdiocese staff', 'تعيين موظف أبرشية'),
      sub: scope.value.name,
      body: (
        <DrawerForm
          saved={L('Invitation sent', 'أُرسلت الدعوة')}
          done={() => {
            reload();
            if (created?.claimToken) showStaffInviteLink(created);
          }}
          save={async (v, form) => {
            const accountId = pickedAccount(v);
            const allows = new FormData(form).getAll('allow');
            if (!allows.length) throw new Error(L('Tick at least one duty.', 'اختر مهمة واحدة على الأقل.'));
            const evidence = await evidenceBody(archdioceseId, v);
            created = await A.inviteAppointment(archdioceseId, parishId, {
              scopeVersion: scope.version,
              accountId,
              inviteeName: accountId ? null : v.inviteeName?.trim() || null,
              inviteeEmail: accountId ? null : v.inviteeEmail?.trim() || null,
              role: parishId ? 'Priest' : 'ArchdioceseAdmin',
              allows,
              denies: [],
              restrictions: v.restrictions?.trim() || null,
              startsAt: startOfDay(v.startsAt),
              endsAt: startOfDay(v.endsAt),
              isHead: !!v.isHead,
              reason: v.reason,
              ...evidence,
              currentPassword: v.currentPassword,
              currentCode: v.currentCode
            });
          }}
        >
          <p className="help">
            {L(
              'The person must accept within 14 days. This needs your password and authenticator code.',
              'على الشخص أن يقبل خلال 14 يوماً. يتطلب ذلك كلمة مرورك ورمز المصادقة.'
            )}
          </p>
          <AccountSearch archdioceseId={archdioceseId} byEmail />
          <Fields
            fields={[
              {
                name: 'allow',
                label: L('Duties', 'المهام'),
                type: 'checks',
                groups: parishId ? PRIEST_DUTY_GROUPS : ARCHDIOCESE_DUTY_GROUPS
              },
              {
                name: 'restrictions',
                label: L('Restrictions, if any', 'القيود، إن وُجدت'),
                type: 'textarea',
                required: false,
                help: L(
                  'Anything this person may not do. Unticked duties are not given in any case.',
                  'ما لا يحقّ لهذا الشخص فعله. المهام غير المختارة لا تُعطى أصلاً.'
                )
              },
              { name: 'startsAt', label: L('Starts', 'يبدأ'), type: 'date', value: todayIso() },
              { name: 'endsAt', label: L('Ends (optional)', 'ينتهي (اختياري)'), type: 'date', required: false },
              ...(parishId
                ? [{ name: 'isHead', label: L('Head priest of this parish', 'كاهن رئيسي لهذه الرعية'), type: 'check' }]
                : []),
              { name: 'reason', label: L('Reason', 'السبب'), type: 'textarea' }
            ]}
          />
          <EvidenceField />
          <Fields fields={proofFields()} />
        </DrawerForm>
      )
    });
  };
  const respond = ({ value: a, version }) =>
    openForm({
      title: L('Answer the invitation', 'الردّ على الدعوة') + ' · ' + a.scopeName,
      fields: [
        { name: 'accept', label: L('Decision', 'القرار'), type: 'select', options: yesNo },
        { name: 'reason', label: L('Reason (optional)', 'السبب (اختياري)'), required: false }
      ],
      save: v =>
        A.respondAppointment(archdioceseId, parishId, a.id, {
          version,
          accept: v.accept === 'true',
          reason: v.reason || null
        }),
      done: reload
    });
  const act = ({ value: a, version }) =>
    openForm({
      title: L('Change the appointment', 'تغيير التعيين'),
      sub: `${a.accountName || ROLE[a.role]} · ${a.scopeName}`,
      fields: [
        {
          name: 'action',
          label: L('Action', 'الإجراء'),
          type: 'select',
          options: [
            ...(a.status === 'Suspended' ? [['Resume', L('Resume', 'استئناف')]] : [['Suspend', L('Suspend', 'تعليق')]]),
            ['Revoke', L('Revoke', 'سحب')],
            ['Review', L('Record a review', 'تسجيل مراجعة')]
          ]
        },
        { name: 'reason', label: L('Reason', 'السبب'), type: 'textarea' },
        ...proofFields()
      ],
      save: v =>
        A.actAppointment(archdioceseId, parishId, a.id, {
          version,
          action: v.action,
          reason: v.reason,
          reviewDueAt: null,
          currentPassword: v.currentPassword,
          currentCode: v.currentCode
        }),
      done: reload
    });
  const head = ({ value: a, version }, ending) =>
    openDrawer({
      title: ending
        ? L('End the head priest period', 'إنهاء فترة الكاهن الرئيسي')
        : L('Designate head priest', 'تعيين كاهن رئيسي'),
      sub: `${a.accountName || ''} · ${a.scopeName}`,
      body: (
        <DrawerForm
          saved={L('Saved', 'حُفظ')}
          done={reload}
          save={async v => {
            const evidence = await evidenceBody(archdioceseId, v);
            const common = {
              version,
              reason: v.reason,
              ...evidence,
              currentPassword: v.currentPassword,
              currentCode: v.currentCode
            };
            return ending
              ? A.endHead(archdioceseId, parishId, a.id, { ...common, endsAt: startOfDay(v.date) })
              : A.designateHead(archdioceseId, parishId, a.id, {
                  ...common,
                  startsAt: startOfDay(v.date),
                  endsAt: startOfDay(v.endsAt)
                });
          }}
        >
          <Fields
            fields={[
              {
                name: 'date',
                label: ending ? L('Ends', 'تنتهي') : L('Starts', 'تبدأ'),
                type: 'date',
                value: todayIso()
              },
              ...(ending
                ? []
                : [{ name: 'endsAt', label: L('Ends (optional)', 'تنتهي (اختياري)'), type: 'date', required: false }]),
              { name: 'reason', label: L('Reason', 'السبب'), type: 'textarea' }
            ]}
          />
          <EvidenceField />
          <Fields fields={proofFields()} />
        </DrawerForm>
      )
    });
  return (
    <>
      {canInvite ? (
        <div className="toolbar ws-bar">
          <button className="btn btn-primary" data-appoint="" onClick={invite}>
            {parishId ? L('Appoint a priest', 'تعيين كاهن') : L('Appoint staff', 'تعيين موظف')}
          </button>
        </div>
      ) : null}
      {error ? <p className="alert alert-danger">{error}</p> : null}
      <Rows
        head={[L('Person', 'الشخص'), L('Appointment', 'التعيين'), '']}
        empty={data && L('No appointments to show.', 'لا تعيينات لعرضها.')}
      >
        {(data || []).map(row => {
          const a = row.value;
          return (
            <Row
              key={a.id}
              data-appointment={a.id}
              title={
                <>
                  {a.accountName || L('Name not shown', 'الاسم غير معروض')} <StatusPill status={a.status} />
                  {a.pendingEmail ? (
                    <small className="dim" data-pending-email="">
                      {' '}
                      {L('Invited by email', 'مدعوّ بالبريد')} · {a.pendingEmail}
                    </small>
                  ) : null}
                  {a.head ? <Pill label={L('Head priest', 'كاهن رئيسي')} tone="info" /> : null}
                </>
              }
              lines={[
                `${ROLE[a.role] || a.role} · ${a.scopeName}`,
                `${shortDay(a.startsAt)} → ${a.endsAt ? shortDay(a.endsAt) : L('no end', 'بلا نهاية')}${
                  a.status === 'Invited' ? ' · ' + L('answer by', 'الردّ قبل') + ' ' + shortDay(a.acceptBy) : ''
                }${a.reviewOverdue ? ' · ' + L('review overdue', 'المراجعة متأخرة') : ''}`,
                a.restrictions ? `${L('Restrictions', 'القيود')}: ${a.restrictions}` : null,
                evidenceLine(archdioceseId, a),
                a.reason
              ]}
              actions={
                <>
                  {a.status === 'Invited' && own(a) ? (
                    <button className="btn btn-primary btn-dense" onClick={() => respond(row)}>
                      {L('Answer', 'ردّ')}
                    </button>
                  ) : null}
                  {canInvite && ['Active', 'Scheduled', 'Suspended'].includes(a.status) ? (
                    <button className="btn btn-secondary btn-dense" data-appointment-change="" onClick={() => act(row)}>
                      {L('Change', 'تغيير')}
                    </button>
                  ) : null}
                  {canInvite && a.status === 'Invited' ? (
                    <button
                      className="btn btn-secondary btn-dense"
                      onClick={() =>
                        openForm({
                          title: L('Withdraw the invitation', 'سحب الدعوة'),
                          sub: a.accountName || '',
                          fields: [{ name: 'reason', label: L('Reason', 'السبب'), type: 'textarea' }, ...proofFields()],
                          save: v =>
                            A.actAppointment(archdioceseId, parishId, a.id, {
                              version: row.version,
                              action: 'Revoke',
                              reason: v.reason,
                              reviewDueAt: null,
                              currentPassword: v.currentPassword,
                              currentCode: v.currentCode
                            }),
                          done: reload
                        })
                      }
                    >
                      {L('Withdraw', 'سحب')}
                    </button>
                  ) : null}
                  {canInvite && parishId && ['Active', 'Scheduled'].includes(a.status) ? (
                    <button className="btn btn-secondary btn-dense" onClick={() => head(row, a.head)}>
                      {a.head ? L('End head period', 'إنهاء فترة الرئيس') : L('Designate head', 'تعيين رئيس')}
                    </button>
                  ) : null}
                </>
              }
            />
          );
        })}
      </Rows>
    </>
  );
}

/* First bishops: a super admin proposes, a second super admin reviews, then the nominee accepts. Super admins see the list. */
function Bishop({ archdioceseId, operator }) {
  const { data, error, reload } = useLoad(
    () =>
      operator
        ? A.listBishopAppointments(archdioceseId).catch(e => ([403, 404].includes(e.status) ? [] : Promise.reject(e)))
        : Promise.resolve(null),
    [archdioceseId, operator]
  );
  const propose = () =>
    openDrawer({
      title: L('Propose a bishop appointment', 'اقتراح تعيين مطران'),
      body: (
        <DrawerForm
          saved={L('Proposal recorded', 'سُجّل الاقتراح')}
          done={reload}
          save={async v => {
            const accountId = pickedAccount(v);
            const evidence = await evidenceBody(archdioceseId, v);
            const org = await A.getArchdiocese(archdioceseId);
            return A.proposeBishop(archdioceseId, {
              organizationVersion: org.version,
              accountId,
              startsAt: startOfDay(v.startsAt),
              endsAt: startOfDay(v.endsAt),
              ...evidence,
              reason: v.reason
            });
          }}
        >
          <p className="help">
            {L(
              'A second ParishLife administrator reviews it; the nominee then has 14 days to accept.',
              'يراجعه مشرف ثانٍ في ParishLife، ثم يكون أمام المرشّح 14 يوماً للقبول.'
            )}
          </p>
          <AccountSearch archdioceseId={archdioceseId} label={L('Nominee', 'المرشّح')} />
          <Fields
            fields={[
              { name: 'startsAt', label: L('Starts', 'يبدأ'), type: 'date', value: todayIso() },
              { name: 'endsAt', label: L('Ends (optional)', 'ينتهي (اختياري)'), type: 'date', required: false }
            ]}
          />
          <EvidenceField />
          <Fields fields={[{ name: 'reason', label: L('Reason', 'السبب'), type: 'textarea' }]} />
        </DrawerForm>
      )
    });
  const decide = ({ value: a, version }, step) =>
    openForm({
      title:
        step === 'review'
          ? L('Review the bishop proposal', 'مراجعة اقتراح المطران')
          : L('Answer the bishop invitation', 'الردّ على دعوة المطران'),
      sub: a.accountName || '',
      fields: [
        { name: 'accept', label: L('Decision', 'القرار'), type: 'select', options: yesNo },
        { name: 'reason', label: L('Reason', 'السبب'), type: 'textarea' }
      ],
      save: v =>
        step === 'review'
          ? A.reviewBishop(archdioceseId, a.id, { version, approve: v.accept === 'true', reason: v.reason })
          : A.respondBishop(archdioceseId, a.id, { version, accept: v.accept === 'true', reason: v.reason }),
      done: reload
    });
  return (
    <Section
      title={L('Bishop appointments', 'تعيينات المطارنة')}
      actions={
        operator ? (
          <button className="btn btn-secondary btn-dense" data-bishop-propose="" onClick={propose}>
            {L('Propose', 'اقتراح')}
          </button>
        ) : null
      }
    >
      {error ? <p className="alert alert-danger">{error}</p> : null}
      {operator ? (
        <>
          <Rows
            head={[L('Nominee', 'المرشّح'), L('Appointment', 'التعيين'), '']}
            empty={data && L('No bishop appointment yet.', 'لا تعيين مطران بعد.')}
          >
            {(data || []).map(row => {
              const a = row.value;
              return (
                <Row
                  key={a.id}
                  data-bishop-appointment={a.id}
                  title={
                    <>
                      {a.accountName || L('Name not shown', 'الاسم غير معروض')} <StatusPill status={a.status} />
                    </>
                  }
                  lines={[
                    `${shortDay(a.startsAt)} → ${a.endsAt ? shortDay(a.endsAt) : L('no end', 'بلا نهاية')} · ${L(
                      'answer by',
                      'الردّ قبل'
                    )} ${shortDay(a.acceptBy)}`,
                    evidenceLine(archdioceseId, a),
                    a.reason
                  ]}
                  actions={
                    a.status === 'PendingReview' ? (
                      <button className="btn btn-primary btn-dense" onClick={() => decide(row, 'review')}>
                        {L('Review', 'مراجعة')}
                      </button>
                    ) : a.status === 'Invited' && own(a) ? (
                      <button className="btn btn-primary btn-dense" onClick={() => decide(row, 'response')}>
                        {L('Answer', 'ردّ')}
                      </button>
                    ) : null
                  }
                />
              );
            })}
          </Rows>
        </>
      ) : (
        <p className="help">
          {L('ParishLife administrators record bishop appointments.', 'يسجّل مشرفو ParishLife تعيينات المطارنة.')}
        </p>
      )}
    </Section>
  );
}

/* parishId: a church named in the address (#/workspace/appointments/<id>), for its priests and office access.
   Layout (owner, 10 December 2026): the archdiocese and parish are chosen together at the top; the sections sit two to a row,
   clergy titles first, so the page needs less scrolling. */
export function Appointments({ data, parishId: routeParish = '' }) {
  const arch = data.archdioceses;
  // A super admin works with every church (the platform list), not only those opened in this browser.
  const everyChurch = useLoad(
    () => (data.scopes.operator ? A.platformParishes().catch(() => data.parishes) : Promise.resolve(data.parishes)),
    [data]
  );
  const parishes = everyChurch.data || data.parishes;
  const start = parishes.find(p => p.id === routeParish) || parishes.find(p => p.id === session.parishId);
  const [archId, setArch] = useState(
    (start && arch.some(a => a.id === start.jurisdictionArchdioceseId) && start.jurisdictionArchdioceseId) ||
      arch[0]?.id ||
      ''
  );
  // Only a church placed under this archdiocese can receive its priest (the API refused others as "unavailable"); a church under
  // no archdiocese in reach still has its office access, so it is listed after them.
  const placed = parishes.filter(p => p.jurisdictionArchdioceseId === archId);
  const others = parishes.filter(p => !arch.some(a => a.id === p.jurisdictionArchdioceseId));
  const choices = [...placed, ...others];
  const [picked, setParish] = useState(start?.id || '');
  const parishId = choices.some(p => p.id === picked) ? picked : choices[0]?.id || '';
  const isPlaced = placed.some(p => p.id === parishId);
  // The bishop, or a ParishLife super admin in his place (owner decision, 23 November 2026), appoints priests and archdiocese staff.
  const canInvite = a =>
    data.scopes.operator || data.scopes.archdioceses.some(x => x.id === a && x.kinds.includes('Bishop'));
  const option = p => (
    <option key={p.id} value={p.id}>
      {p.name}
    </option>
  );
  return (
    <>
      <div className="toolbar u-mx-0 u-mt-12 u-mb-12">
        {arch.length ? (
          <label>
            {L('Archdiocese', 'الأبرشية')}{' '}
            <Select data-appointments-archdiocese="" value={archId} onChange={e => setArch(e.target.value)}>
              {arch.map(a => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </label>
        ) : null}
        {choices.length ? (
          <label>
            {L('Parish', 'الرعية')}{' '}
            <Select data-appointments-parish="" value={parishId} onChange={e => setParish(e.target.value)}>
              {placed.map(option)}
              {placed.length && others.length ? (
                <optgroup label={L('Not under this archdiocese', 'غير تابعة لهذه الأبرشية')}>
                  {others.map(option)}
                </optgroup>
              ) : (
                others.map(option)
              )}
            </Select>
          </label>
        ) : null}
      </div>
      <div className="ws-grid-2">
        {/* clergy titles first, then the bishop, the parish priests and office access, then the archdiocese staff */}
        {data.scopes.operator ? <ClergyTitles /> : null}
        {archId && (data.scopes.operator || canInvite(archId)) ? (
          <Bishop key={'b' + archId} archdioceseId={archId} operator={!!data.scopes.operator} />
        ) : null}
        {archId ? (
          <Section title={L('Parish priests', 'كهنة الرعايا')}>
            {isPlaced ? (
              <List key={archId + parishId} archdioceseId={archId} parishId={parishId} canInvite={canInvite(archId)} />
            ) : (
              <p className="help">
                {L(
                  'Choose a church placed under this archdiocese. A church is placed under it in Organizations.',
                  'اختر كنيسة تابعة لهذه الأبرشية. توضع الكنيسة تحتها في المؤسسات.'
                )}
              </p>
            )}
          </Section>
        ) : null}
        <OfficeAccess
          parishes={parishes}
          parishId={parishId}
          search={data.scopes.operator ? {} : archId && canInvite(archId) ? { archdioceseId: archId } : null}
        />
        {archId ? (
          <Section title={L('Archdiocese staff', 'موظفو الأبرشية')}>
            <List key={archId} archdioceseId={archId} canInvite={canInvite(archId)} />
          </Section>
        ) : (
          <p>
            {L(
              'No archdiocese in reach. Open one by its reference in Organizations.',
              'لا أبرشية في النطاق. افتح واحدة بمرجعها في المؤسسات.'
            )}
          </p>
        )}
      </div>
    </>
  );
}
