/* Purpose: office access (grants) for a parish's secretary, treasurer or other helper, now a section of the Appointments tab
   (owner, 2 December 2026: it moved out of Access and billing). The person is named by username or email; what they may do is
   ticked in grouped boxes, and what is refused even if a role allows it is ticked in a second group shown openly (no "Advanced",
   nothing comma separated). Holders are listed by name, each with its own Revoke action.
   Routes: GET parishes/{id}/office/coverage, PUT parishes/{id}/grants, POST parishes/{id}/grants/revoke.
   Main member: OfficeAccess (with a parish chooser). */
import { useEffect, useState } from 'react';
import { openDrawer } from '../../ui/ui.jsx';
import { DrawerForm } from '../../ui/forms.jsx';
import { Select } from '../../ui/components.jsx';
import { session } from '../../model/api.js';
import { loadNames, nameOf } from '../../model/names.js';
import * as A from '../../model/modules/administration-api.js';
import { PermissionPicker, PERMISSION_GROUPS } from './permission-picker.jsx';
import { useLoad } from './use-load.js';
import { L, Row, Rows, Section, Fields, openForm, startOfDay, shortDay } from './workspace-forms.jsx';

function Holders({ parish }) {
  const { data, error, reload } = useLoad(async () => {
    const coverage = await A.orEmpty(A.parishOfficeCoverage(parish.id), null);
    if (coverage?.holders?.length)
      await loadNames(
        parish.id,
        coverage.holders.map(h => h.accountId)
      );
    return coverage;
  }, [parish.id]);
  const grant = () =>
    openDrawer({
      title: L('Grant office access', 'منح صلاحية مكتب'),
      sub: parish.name,
      body: (
        <DrawerForm
          saved={L('Access granted', 'مُنحت الصلاحية')}
          save={async (v, form) => {
            const fd = new FormData(form);
            const allows = fd.getAll('allow');
            if (!allows.length) throw new Error(L('Tick at least one permission.', 'اختر صلاحية واحدة على الأقل.'));
            return A.grantAccess(parish.id, {
              version: (await A.getParish(parish.id)).version,
              account: v.account.trim(),
              allows,
              denies: fd.getAll('deny'),
              startsAt: startOfDay(v.startsAt),
              endsAt: startOfDay(v.endsAt)
            });
          }}
          done={reload}
        >
          <Fields
            fields={[
              {
                name: 'account',
                label: L('Username or email', 'اسم المستخدم أو البريد'),
                help: L(
                  'The person must already have a verified ParishLife account.',
                  'يجب أن يكون لدى الشخص حساب ParishLife موثّق.'
                )
              }
            ]}
          />
          <PermissionPicker />
          <Fields
            fields={[
              {
                name: 'deny',
                label: L('Refused, even if another role allows it (optional)', 'ممنوع حتى لو سمح به دور آخر (اختياري)'),
                type: 'checks',
                groups: PERMISSION_GROUPS,
                help: L('Usually leave these unticked.', 'اتركها عادةً بلا اختيار.')
              }
            ]}
          />
          <Fields
            fields={[
              {
                name: 'startsAt',
                label: L('Starts', 'يبدأ'),
                type: 'date',
                value: new Date().toISOString().slice(0, 10)
              },
              { name: 'endsAt', label: L('Ends (optional)', 'ينتهي (اختياري)'), type: 'date', required: false }
            ]}
          />
        </DrawerForm>
      )
    });
  const revoke = h =>
    openForm({
      title: L('Revoke office access', 'سحب صلاحية مكتب'),
      sub: `${nameOf(parish.id, h.accountId) || L('This person', 'هذا الشخص')} · ${parish.name}`,
      fields: [{ name: 'reason', label: L('Reason', 'السبب'), type: 'textarea' }],
      save: async v =>
        A.revokeAccess(parish.id, {
          version: (await A.getParish(parish.id)).version,
          accountId: h.accountId,
          reason: v.reason
        }),
      done: reload,
      saved: L('Access revoked', 'سُحبت الصلاحية')
    });
  return (
    <>
      <div className="toolbar ws-bar">
        <button className="btn btn-primary btn-dense" data-grant="" onClick={grant}>
          {L('Grant office access', 'منح صلاحية مكتب')}
        </button>
      </div>
      {error ? <p className="alert alert-danger">{error}</p> : null}
      {data ? (
        <>
          {data.noOfficeHolder ? (
            <p className="alert alert-info">
              {L('Nobody holds the office now.', 'لا أحد يشغل المكتب الآن.')} {data.fallback}
            </p>
          ) : null}
          <Rows head={[L('Person', 'الشخص'), L('Access', 'الصلاحيات'), '']}>
            {data.holders.map(h => (
              <Row
                key={h.accountId}
                data-holder={h.accountId}
                title={nameOf(parish.id, h.accountId) || L('Name not shown', 'الاسم غير معروض')}
                lines={[
                  h.endsAt ? `${L('Until', 'حتى')} ${shortDay(h.endsAt)}` : L('No end date', 'بلا تاريخ انتهاء'),
                  h.duties.join(', '),
                  `${h.openRequests} ${L('open requests', 'طلبات مفتوحة')} · ${h.openIncidents} ${L('open incidents', 'حوادث مفتوحة')}`
                ]}
                actions={
                  <button className="btn btn-secondary btn-dense" data-revoke="" onClick={() => revoke(h)}>
                    {L('Revoke', 'سحب')}
                  </button>
                }
              />
            ))}
          </Rows>
        </>
      ) : (
        <p>{L('Office coverage is not available to this account.', 'تغطية المكتب غير متاحة لهذا الحساب.')}</p>
      )}
    </>
  );
}

/* parishId: the church named in the address (#/workspace/appointments/<id>), else the one being worked in, else the first. */
export function OfficeAccess({ parishes, parishId = '' }) {
  const known = x => (parishes.some(p => p.id === x) ? x : '');
  const [id, setId] = useState(() => known(parishId) || known(session.parishId) || parishes[0]?.id || '');
  useEffect(() => {
    if (parishes.some(p => p.id === parishId)) setId(parishId);
  }, [parishId, parishes]);
  const parish = parishes.find(p => p.id === id);
  return (
    <Section title={L('Office access', 'صلاحيات المكتب')}>
      {parishes.length ? (
        <>
          <div className="toolbar ws-bar">
            <Select
              data-office-parish=""
              value={id}
              onChange={e => setId(e.target.value)}
              aria-label={L('Parish', 'الرعية')}
            >
              {parishes.map(p => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>
          {parish ? <Holders key={parish.id} parish={parish} /> : null}
        </>
      ) : (
        <p>{L('No parish in reach.', 'لا رعية في النطاق.')}</p>
      )}
    </Section>
  );
}
