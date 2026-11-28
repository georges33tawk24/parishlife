/* Administration workspace for platform operators, bishops and archdiocese administrators, on
   ParishLife.Api. Tabs: Organizations (archdioceses and parishes: register, verify, operating status,
   location, association, jurisdiction, handing control to the priest, homepage), Appointments (workspace-appointments.jsx),
   Access and billing (workspace-billing.jsx), and for platform operators an overview on the main tab (the parish CRM
   worklist and site analytics, workspace-overview.jsx) and Platform (workspace-platform.jsx:
   every parish, archdiocese and account, account status, clergy titles).
   Organizations shows what the account reaches through its capacities (GET /api/me/capacities), plus any
   parish or archdiocese opened by its reference or from the Platform lists (kept for this browser
   session); for a platform operator it lists every archdiocese and parish (the Platform lists).
   Main member: WorkspacePage. */
import { useState } from 'react';
import { PageHead, TabBar, Pill, Empty, openDrawer, toast } from '../../ui/ui.jsx';
import { S, bus } from '../../model/store.js';
import { loadSession } from '../../model/api.js';
import * as A from '../../model/modules/administration-api.js';
import { editHomepage } from '../communicate/homepage-editor.jsx';
import { useLoad } from './use-load.js';
import { Select } from '../../ui/components.jsx';
import { L, Row, Section, ReferenceBox, openForm, shortDay } from './workspace-forms.jsx';
import { Appointments } from './workspace-appointments.jsx';
import { AccessAndBilling } from './workspace-billing.jsx';
import { Platform } from './workspace-platform.jsx';
import { PlatformOverview } from './workspace-overview.jsx';

/* References opened by hand, kept for this browser session only. */
const opened = (() => {
  try {
    const stored = JSON.parse(sessionStorage.getItem('pl-admin-opened') || '{}');
    return { parishes: new Set(stored.parishes || []), archdioceses: new Set(stored.archdioceses || []) };
  } catch {
    return { parishes: new Set(), archdioceses: new Set() };
  }
})();
const remember = () => {
  try {
    sessionStorage.setItem(
      'pl-admin-opened',
      JSON.stringify({ parishes: [...opened.parishes], archdioceses: [...opened.archdioceses] })
    );
  } catch {
    /* private mode */
  }
};

const STATUS = {
  PendingVerification: [L('Pending verification', 'بانتظار التوثيق'), 'warning'],
  Verified: [L('Verified', 'موثّقة'), 'success'],
  Suspended: [L('Suspended', 'معلّقة'), 'danger'],
  Closed: [L('Closed', 'مقفلة'), '']
};
const StatusPill = ({ status }) => (
  <Pill label={(STATUS[status] || [status])[0]} tone={(STATUS[status] || [])[1] || ''} />
);

/* The organizations in reach: from capacities, then any opened by reference. Each is read with its version.
   A super admin sees every archdiocese and church, straight from the platform lists (writes read the version
   fresh). */
async function loadOrganizations() {
  const scopes = await A.myScopes();
  if (scopes.operator) {
    const [archdioceses, parishes] = await Promise.all([A.platformArchdioceses(), A.platformParishes()]);
    return { scopes, archdioceses, parishes };
  }
  const archIds = new Set([...scopes.archdioceses.map(a => a.id), ...opened.archdioceses]),
    parishIds = new Set([...scopes.parishes.map(p => p.id), ...opened.parishes]);
  const read = (ids, get) =>
    Promise.all(
      [...ids].map(id =>
        get(id).then(
          r => ({ ...r.value, version: r.version }),
          () => null
        )
      )
    ).then(list => list.filter(Boolean));
  const [archdioceses, parishes] = await Promise.all([read(archIds, A.getArchdiocese), read(parishIds, A.getParish)]);
  return { scopes, archdioceses, parishes };
}

/* "Set up this church": where each part of a new church is filled in, in order. */
function setupDrawer(parish, actions) {
  const step = (title, text, button) => (
    <li className="setup-step">
      <strong>{title}</strong>
      <p className="help">{text}</p>
      {button || null}
    </li>
  );
  const go = hash => () => {
    location.hash = hash;
  };
  openDrawer({
    large: true,
    title: L('Set up this church', 'إعداد هذه الكنيسة'),
    sub: parish.name,
    body: (
      <ol className="setup-list">
        {step(
          L('1. Modules', '١. الوحدات'),
          L(
            'Give the church its modules: free coverage, or a plan and invoice. Without them its menu stays empty.',
            'امنح الكنيسة وحداتها: تغطية مجانية أو باقة وفاتورة. من دونها تبقى قائمتها فارغة.'
          ),
          <button className="btn btn-secondary btn-dense" onClick={go('#/workspace/access')}>
            {L('Open Access and billing', 'فتح الصلاحيات والفوترة')}
          </button>
        )}
        {step(
          L('2. Location', '٢. الموقع'),
          L('Where the church is on the map.', 'موقع الكنيسة على الخريطة.'),
          <button className="btn btn-secondary btn-dense" onClick={() => actions.location(parish)}>
            {L('Set the location', 'تحديد الموقع')}
          </button>
        )}
        {step(
          L('3. Details, Mass times and public page', '٣. التفاصيل ومواعيد القداديس والصفحة العامة'),
          L(
            'Pick this church in the parish switcher at the top left, then open Parish settings (your name menu): contact details, Mass and office times, photos, then Publish.',
            'اختر هذه الكنيسة من مبدّل الرعايا أعلى اليسار، ثم افتح إعدادات الرعية (قائمة اسمك): بيانات الاتصال ومواعيد القداديس والمكتب والصور، ثم انشر.'
          )
        )}
        {step(
          L('4. Secretary, treasurer and other helpers', '٤. السكرتير وأمين الصندوق وسواهم'),
          L(
            'Each person signs up first. Then give them office access by username or email, ticking what they may do.',
            'يسجّل كل شخص أولاً. ثم امنحه صلاحية المكتب باسم المستخدم أو البريد، مع اختيار ما يمكنه فعله.'
          ),
          <button className="btn btn-secondary btn-dense" onClick={go('#/workspace/access')}>
            {L('Grant office access', 'منح صلاحية مكتب')}
          </button>
        )}
        {step(
          L('5. The priest', '٥. الكاهن'),
          L(
            "The bishop of the church's archdiocese, or a ParishLife administrator, appoints the priest (Appointments tab); the church must be under a verified archdiocese. Then hand the priest control of the church.",
            'يعيّن مطران أبرشية الكنيسة الكاهن (تبويب التعيينات). ثم سلّم الكاهن إدارة الكنيسة. الكنيسة بلا أبرشية يسلّمها مشرف ParishLife.'
          ),
          <>
            <button className="btn btn-secondary btn-dense" onClick={go('#/workspace/appointments')}>
              {L('Open Appointments', 'فتح التعيينات')}
            </button>{' '}
            <button className="btn btn-secondary btn-dense" onClick={() => actions.handControl(parish)}>
              {L('Hand control to the priest', 'تسليم الإدارة للكاهن')}
            </button>
          </>
        )}
        {step(
          L('6. Ministries and their leaders', '٦. الأخويات وقادتها'),
          L(
            'The priest, or a ParishLife administrator, creates the ministries and names their leaders from the Ministries menu.',
            'بعد تعيين الكاهن، ينشئ الأخويات ويسمّي قادتها من قائمة الأخويات.'
          )
        )}
        {step(
          L('7. Parishioners', '٧. أبناء الرعية'),
          L(
            'Parishioners sign up on parish-life.org. The office records them in People as Members and links their account, so they see their own page.',
            'يسجّل أبناء الرعية على parish-life.org. يسجّلهم المكتب في الأشخاص كأعضاء ويربط حساباتهم، فيرون صفحتهم.'
          )
        )}
      </ol>
    )
  });
}

function historyDrawer(parish) {
  A.parishStatusHistory(parish.id).then(
    list =>
      openDrawer({
        title: L('Operating status history', 'سجل الحالة التشغيلية'),
        sub: parish.name,
        body: list.length ? (
          <ol className="ins-notes">
            {list.map(c => (
              <li key={c.id}>
                <span className="ins-note-kind">
                  {c.from} → {c.to}
                </span>
                <p>{c.reason}</p>
                <small>{new Date(c.at).toLocaleString()}</small>
              </li>
            ))}
          </ol>
        ) : (
          <p>{L('No status changes yet.', 'لا تغييرات في الحالة بعد.')}</p>
        )
      }),
    e => toast(L('Could not load the history', 'تعذّر تحميل السجل'), e.message, 'danger')
  );
}

function Organizations({ data, reload, mode = 'lists' }) {
  const { scopes, archdioceses, parishes } = data;
  const bishopOf = new Set(scopes.archdioceses.filter(a => a.kinds.includes('Bishop')).map(a => a.id));
  const archOptions = scopes.archdioceses.map(a => [a.id, a.name || a.id]);

  const registerArchdiocese = () =>
    openForm({
      title: L('Register an archdiocese', 'تسجيل أبرشية'),
      intro: L('A platform operator verifies it afterwards.', 'يوثّقها مشغّل المنصة بعد ذلك.'),
      fields: [
        { name: 'name', label: L('Name', 'الاسم') },
        { name: 'locality', label: L('Locality', 'البلدة') }
      ],
      save: A.registerArchdiocese,
      done: reload
    });
  let created = null;
  const registerParish = () =>
    openForm({
      title: L('Register a parish', 'تسجيل رعية'),
      intro: L(
        'Only ParishLife administrators, the bishop or his archdiocese administrators register a church. A church registered under its archdiocese is verified at once; then appoint its priest and hand him control.',
        'لا يسجّل الكنيسة إلا مشرفو ParishLife أو المطران أو مشرفو أبرشيته. الكنيسة المسجّلة تحت أبرشيتها موثّقة فوراً؛ ثم عيّن كاهنها وسلّمه الإدارة.'
      ),
      fields: [
        {
          name: 'archdioceseId',
          label: L('Archdiocese (registered in ParishLife)', 'الأبرشية (المسجّلة في ParishLife)'),
          type: 'select',
          required: false,
          value: archdioceses[0]?.id || '',
          options: [
            ...archdioceses.map(a => [a.id, a.name || a.id]),
            ['', L('None (ParishLife administrators only)', 'بلا أبرشية (لمشرفي ParishLife فقط)')]
          ]
        },
        { name: 'name', label: L('Name', 'الاسم') },
        { name: 'locality', label: L('Locality', 'البلدة') },
        { name: 'contact', label: L('Church phone', 'هاتف الكنيسة'), type: 'phone' },
        {
          name: 'declaredArchdiocese',
          label: L(
            'Not in the list above? Type the archdiocese name (optional)',
            'غير موجودة في القائمة؟ اكتب اسم الأبرشية (اختياري)'
          ),
          required: false
        }
      ],
      // A new church appears at once and opens its setup checklist.
      save: async v => {
        created = await A.registerParish(v);
        opened.parishes.add(created.id);
        remember();
        return created;
      },
      done: async () => {
        await reload();
        // The church switcher shows the new church at once: the account's churches are read again.
        await loadSession().catch(() => {});
        bus.renderAll?.();
        if (created?.id) setupDrawer(created, { location, handControl });
      }
    });
  const verify = async (org, kind) => {
    try {
      const inspected = await (kind === 'parish'
        ? A.inspectParishVerification(org.id)
        : A.inspectArchdioceseVerification(org.id));
      openForm({
        title: L('Verify', 'توثيق') + ' · ' + org.name,
        intro: L(
          'Record the evidence you checked. Verification is recorded with your name.',
          'سجّل الإثبات الذي راجعته. يُسجَّل التوثيق باسمك.'
        ),
        fields: [{ name: 'evidenceReference', label: L('Evidence reference', 'مرجع الإثبات') }],
        save: v =>
          (kind === 'parish' ? A.verifyParish : A.verifyArchdiocese)(org.id, inspected.version, v.evidenceReference),
        done: reload
      });
    } catch (e) {
      toast(L('Could not open verification', 'تعذّر فتح التوثيق'), e.message, 'danger');
    }
  };
  const changeStatus = p =>
    openForm({
      title: L('Operating status', 'الحالة التشغيلية') + ' · ' + p.name,
      fields: [
        {
          name: 'action',
          label: L('Change', 'التغيير'),
          type: 'select',
          options: [
            ['suspend', L('Suspend', 'تعليق')],
            ['reinstate', L('Reinstate', 'إعادة تفعيل')],
            ['close', L('Close', 'إقفال')]
          ]
        },
        { name: 'reason', label: L('Reason', 'السبب'), type: 'textarea' }
      ],
      save: async v => A.changeParishStatus(p.id, (await A.getParish(p.id)).version, v.action, v.reason),
      done: reload
    });
  const location = async p => {
    const current = await A.getParishLocation(p.id).catch(e => (e.status === 404 ? null : Promise.reject(e)));
    const loc = current?.value;
    openForm({
      title: L('Location', 'الموقع') + ' · ' + p.name,
      fields: [
        {
          name: 'latitude',
          label: L('Latitude', 'خط العرض'),
          type: 'number',
          step: 'any',
          value: loc?.latitude ?? '',
          required: false
        },
        {
          name: 'longitude',
          label: L('Longitude', 'خط الطول'),
          type: 'number',
          step: 'any',
          value: loc?.longitude ?? '',
          required: false
        },
        {
          name: 'sourceReference',
          label: L('Source of the coordinates', 'مصدر الإحداثيات'),
          type: 'select',
          value: loc?.sourceReference || 'Google Maps',
          required: false,
          options: [
            ...['Google Maps', 'Apple Maps', 'OpenStreetMap', 'GPS on site'].map(o => [o, o]),
            ...(loc?.sourceReference &&
            !['Google Maps', 'Apple Maps', 'OpenStreetMap', 'GPS on site'].includes(loc.sourceReference)
              ? [[loc.sourceReference, loc.sourceReference]]
              : []),
            ['Other', L('Other', 'غير ذلك')]
          ]
        }
      ],
      save: v =>
        A.setParishLocation(p.id, {
          version: current?.version || null,
          latitude: v.latitude === '' ? null : Number(v.latitude),
          longitude: v.longitude === '' ? null : Number(v.longitude),
          sourceReference: v.sourceReference || null
        }),
      done: reload
    });
  };
  const handControl = p =>
    openForm({
      title: L('Hand control to the priest', 'تسليم الإدارة للكاهن') + ' · ' + p.name,
      intro: L(
        'The priest must already be appointed to this parish. Your own access to the parish ends.',
        'يجب أن يكون الكاهن معيّناً في هذه الرعية. ينتهي وصولك أنت إلى الرعية.'
      ),
      fields: [{ name: 'account', label: L("Priest's username or email", 'اسم مستخدم الكاهن أو بريده') }],
      save: async v => A.handOverControl(p.id, (await A.getParish(p.id)).version, v.account.trim()),
      done: reload
    });
  const associate = p =>
    openForm({
      title: L('Associate with an archdiocese', 'ربط بأبرشية') + ' · ' + p.name,
      intro: L('The archdiocese then accepts or declines.', 'تقبل الأبرشية بعد ذلك أو ترفض.'),
      fields: [
        { name: 'archdioceseId', label: L('Archdiocese reference', 'مرجع الأبرشية'), value: archOptions[0]?.[0] || '' }
      ],
      save: async v => A.proposeAssociation(p.id, (await A.getParish(p.id)).version, v.archdioceseId.trim()),
      done: reload
    });
  const jurisdiction = p =>
    openForm({
      title: L('Propose jurisdiction', 'اقتراح الولاية') + ' · ' + p.name,
      fields: [
        { name: 'archdioceseId', label: L('Archdiocese reference', 'مرجع الأبرشية'), value: archOptions[0]?.[0] || '' },
        { name: 'reason', label: L('Reason', 'السبب'), type: 'textarea' },
        { name: 'evidenceReference', label: L('Evidence reference', 'مرجع الإثبات') }
      ],
      save: async v => {
        const r = await A.proposeJurisdiction(p.id, {
          version: (await A.getParish(p.id)).version,
          archdioceseId: v.archdioceseId.trim(),
          reason: v.reason,
          evidenceReference: v.evidenceReference
        });
        toast(L('Proposal recorded', 'سُجّل الاقتراح'), `${L('Reference', 'المرجع')}: ${r.id}`, 'success');
      },
      done: reload
    });
  const decideJurisdiction = p => {
    openForm({
      title: L('Decide a jurisdiction proposal', 'البتّ في اقتراح ولاية') + ' · ' + p.name,
      intro: L(
        'Open the proposal by its reference. Deciding needs your password and authenticator code.',
        'افتح الاقتراح بمرجعه. يتطلّب البتّ كلمة مرورك ورمز المصادقة.'
      ),
      fields: [
        { name: 'proposalId', label: L('Proposal reference', 'مرجع الاقتراح') },
        {
          name: 'accept',
          label: L('Decision', 'القرار'),
          type: 'select',
          options: [
            ['true', L('Accept', 'قبول')],
            ['false', L('Decline', 'رفض')]
          ]
        },
        { name: 'reason', label: L('Reason', 'السبب'), type: 'textarea' },
        { name: 'currentPassword', label: L('Your password', 'كلمة مرورك'), type: 'password' },
        { name: 'currentCode', label: L('Authenticator code', 'رمز المصادقة') }
      ],
      save: async v => {
        const fresh = await A.getJurisdiction(p.id, v.proposalId.trim());
        return A.decideJurisdiction(p.id, v.proposalId.trim(), {
          version: fresh.version,
          accept: v.accept === 'true',
          reason: v.reason,
          currentPassword: v.currentPassword,
          currentCode: v.currentCode
        });
      },
      done: reload
    });
  };
  const open = (kind, id) => {
    (kind === 'parish' ? opened.parishes : opened.archdioceses).add(id);
    remember();
    return reload();
  };
  const operator = scopes.operator;
  if (mode === 'register')
    return <Registration data={data} registerArchdiocese={registerArchdiocese} registerParish={registerParish} />;
  return (
    <>
      <Section title={L('Archdioceses', 'الأبرشيات')}>
        {archdioceses.length ? (
          archdioceses.map(a => (
            <Row
              key={a.id}
              data-archdiocese={a.id}
              title={a.name}
              lines={[
                a.locality,
                a.verified ? L('Verified', 'موثّقة') : L('Not verified yet', 'غير موثّقة بعد'),
                `${L('Reference', 'المرجع')}: ${a.id}`
              ]}
              actions={
                operator && !a.verified ? (
                  <button
                    className="btn btn-primary btn-dense"
                    data-verify={a.id}
                    onClick={() => verify(a, 'archdiocese')}
                  >
                    {L('Verify', 'توثيق')}
                  </button>
                ) : null
              }
            />
          ))
        ) : (
          <p>{L('No archdiocese in reach.', 'لا أبرشية في النطاق.')}</p>
        )}
        <ReferenceBox
          label={L('Open an archdiocese by reference', 'فتح أبرشية بمرجعها')}
          onOpen={id => open('archdiocese', id)}
        />
      </Section>
      <Section title={L('Parishes', 'الرعايا')}>
        {parishes.length ? (
          parishes.map(p => {
            const bishop = bishopOf.has(p.jurisdictionArchdioceseId);
            return (
              <Row
                key={p.id}
                data-parish={p.id}
                title={
                  <>
                    {p.name} <StatusPill status={p.status} />
                  </>
                }
                lines={[
                  `${p.locality} · ${p.contact}`,
                  p.declaredArchdiocese && `${L('Declared archdiocese', 'الأبرشية المعلنة')}: ${p.declaredArchdiocese}`,
                  `${L('Reference', 'المرجع')}: ${p.id}`
                ]}
                actions={
                  <>
                    {operator && p.status === 'PendingVerification' ? (
                      <button
                        className="btn btn-primary btn-dense"
                        data-verify={p.id}
                        onClick={() => verify(p, 'parish')}
                      >
                        {L('Verify', 'توثيق')}
                      </button>
                    ) : null}
                    {bishop ? (
                      <button
                        className="btn btn-secondary btn-dense"
                        data-status={p.id}
                        onClick={() => changeStatus(p)}
                      >
                        {L('Operating status', 'الحالة التشغيلية')}
                      </button>
                    ) : null}
                    <button
                      className="btn btn-primary btn-dense"
                      data-setup={p.id}
                      onClick={() => setupDrawer(p, { location, handControl })}
                    >
                      {L('Set up this church', 'إعداد هذه الكنيسة')}
                    </button>
                    <button className="btn btn-secondary btn-dense" onClick={() => location(p)}>
                      {L('Location', 'الموقع')}
                    </button>
                    <button className="btn btn-secondary btn-dense" onClick={() => associate(p)}>
                      {L('Associate', 'ربط')}
                    </button>
                    <button className="btn btn-secondary btn-dense" onClick={() => jurisdiction(p)}>
                      {L('Propose jurisdiction', 'اقتراح الولاية')}
                    </button>
                    <button className="btn btn-secondary btn-dense" onClick={() => decideJurisdiction(p)}>
                      {L('Decide proposal', 'البتّ في اقتراح')}
                    </button>
                    <button className="btn btn-secondary btn-dense" onClick={() => handControl(p)}>
                      {L('Hand control to the priest', 'تسليم الإدارة للكاهن')}
                    </button>
                    <button className="btn btn-secondary btn-dense" onClick={() => historyDrawer(p)}>
                      {L('Status history', 'سجل الحالة')}
                    </button>
                  </>
                }
              />
            );
          })
        ) : (
          <p>
            {L(
              'No parish in reach. Register one, or open a parish by its reference.',
              'لا رعية في النطاق. سجّل رعية أو افتح رعية بمرجعها.'
            )}
          </p>
        )}
        <ReferenceBox label={L('Open a parish by reference', 'فتح رعية بمرجعها')} onOpen={id => open('parish', id)} />
      </Section>
      {operator ? <Identity /> : null}
    </>
  );
}

/* Identity: an MFA recovery request is reviewed by an operator, by account and request reference. */
function Identity() {
  const review = (accountId, requestId, request) =>
    openForm({
      title: L('Review a recovery request', 'مراجعة طلب استرداد'),
      intro: `${request.value?.status || ''} · ${request.value?.reason || ''}`,
      fields: [
        {
          name: 'approve',
          label: L('Decision', 'القرار'),
          type: 'select',
          options: [
            ['true', L('Approve', 'موافقة')],
            ['false', L('Decline', 'رفض')]
          ]
        },
        { name: 'reason', label: L('Reason', 'السبب'), type: 'textarea' },
        { name: 'verificationReference', label: L('Identity check reference', 'مرجع التحقق من الهوية') },
        { name: 'currentPassword', label: L('Your password', 'كلمة مرورك'), type: 'password' },
        { name: 'currentCode', label: L('Authenticator code', 'رمز المصادقة') }
      ],
      save: v =>
        A.reviewMfaRecovery(accountId, requestId, {
          version: request.version,
          approve: v.approve === 'true',
          reason: v.reason,
          verificationReference: v.verificationReference,
          currentPassword: v.currentPassword,
          currentCode: v.currentCode
        })
    });
  const [account, setAccount] = useState('');
  return (
    <Section title={L('Accounts and identity review', 'الحسابات ومراجعة الهوية')}>
      <p className="help">
        {L(
          'Accounts and their status are in the Platform tab. Open a sign-in recovery request by the account and request references.',
          'الحسابات وحالتها في تبويب المنصة. افتح طلب استرداد الدخول بمرجع الحساب ومرجع الطلب.'
        )}
      </p>
      <ReferenceBox
        label={L('Request reference', 'مرجع الطلب')}
        extra={
          <input
            className="input"
            value={account}
            onChange={e => setAccount(e.target.value)}
            placeholder={L('Account reference', 'مرجع الحساب')}
            aria-label={L('Account reference', 'مرجع الحساب')}
            required
          />
        }
        onOpen={async id => review(account.trim(), id, await A.getMfaRecoveryRequest(account.trim(), id))}
      />
    </Section>
  );
}

/* Registration (owner, 28 November 2026): every way to add something, one card each, instead of buttons spread over the
   Overview. Registering opens its form here; appointments, office access and super admins open the tab that holds them,
   and a person is added from the chosen parish's People page. */
function Registration({ data, registerArchdiocese, registerParish }) {
  const operator = data.scopes.operator;
  const [parish, setParish] = useState(data.parishes[0]?.id || '');
  const Card = ({ title, body, children, ...rest }) => (
    <article className="reg-card" {...rest}>
      <h3>{title}</h3>
      <p>{body}</p>
      <div className="reg-acts">{children}</div>
    </article>
  );
  return (
    <div className="reg-grid">
      {operator ? (
        <Card
          title={L('An archdiocese', 'أبرشية')}
          body={L('Register it; a super admin verifies it.', 'سجّلها؛ يوثّقها مشرف عام.')}
          data-reg="archdiocese"
        >
          <button className="btn btn-primary" data-new-archdiocese="" onClick={registerArchdiocese}>
            {L('Register an archdiocese', 'تسجيل أبرشية')}
          </button>
        </Card>
      ) : null}
      <Card
        title={L('A parish', 'رعية')}
        body={L(
          'Under its archdiocese it is verified at once; then appoint its priest.',
          'تحت أبرشيتها تُوثَّق فوراً؛ ثم عيّن كاهنها.'
        )}
        data-reg="parish"
      >
        <button className="btn btn-primary" data-new-parish="" onClick={registerParish}>
          {L('Register a parish', 'تسجيل رعية')}
        </button>
      </Card>
      {operator ? (
        <Card
          title={L('A bishop', 'مطران')}
          body={L('Propose the bishop of an archdiocese; the nominee accepts.', 'اقترح مطران أبرشية؛ يقبل المرشّح.')}
          data-reg="bishop"
        >
          <a className="btn btn-secondary" href="#/workspace/appointments">
            {L('Appoint a bishop', 'تعيين مطران')}
          </a>
        </Card>
      ) : null}
      <Card
        title={L('A priest or archdiocese staff', 'كاهن أو موظف أبرشية')}
        body={L('Appoint a parish priest or an archdiocese administrator.', 'عيّن كاهن رعية أو مشرفاً في الأبرشية.')}
        data-reg="priest"
      >
        <a className="btn btn-secondary" href="#/workspace/appointments">
          {L('Appoint a priest or administrator', 'تعيين كاهن أو مشرف')}
        </a>
      </Card>
      <Card
        title={L('A parish administrator or office helper', 'مشرف رعية أو مساعد في المكتب')}
        body={L(
          'Give someone office access in a parish: administrator, secretary, treasurer, with the permissions you tick.',
          'امنح أحداً صلاحية في مكتب رعية: مشرف، أمين سر، أمين صندوق، بالصلاحيات التي تختارها.'
        )}
        data-reg="access"
      >
        <a className="btn btn-secondary" href="#/workspace/access">
          {L('Give office access', 'منح صلاحية مكتب')}
        </a>
      </Card>
      {data.parishes.length ? (
        <Card
          title={L('A person', 'شخص')}
          body={L(
            "Add someone to a parish's register. A person in no parish yet is added when they register or follow one.",
            'أضف أحداً إلى سجل رعية. الشخص الذي لا ينتمي إلى رعية بعد يُضاف عندما يسجّل أو يتابع رعية.'
          )}
          data-reg="person"
        >
          <Select value={parish} onChange={e => setParish(e.target.value)} aria-label={L('Parish', 'الرعية')}>
            {data.parishes.map(p => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
          <a className="btn btn-secondary" href={`?parish=${encodeURIComponent(parish)}#/people`}>
            {L('Add a person there', 'إضافة شخص فيها')}
          </a>
        </Card>
      ) : null}
      {operator ? (
        <Card
          title={L('A super admin', 'مشرف عام')}
          body={L('Someone who can do anything, like Georges and Colin.', 'شخص يستطيع فعل أي شيء، مثل جورج وكولين.')}
          data-reg="superadmin"
        >
          <a className="btn btn-secondary" href="#/workspace/platform">
            {L('Make someone a super admin', 'تعيين مشرف عام')}
          </a>
        </Card>
      ) : null}
    </div>
  );
}

/* The public homepage, on its own tab: what it shows and the editor. */
function Homepage() {
  return (
    <section className="reg-card reg-wide" data-homepage-tab="">
      <h3>{L('ParishLife homepage', 'الصفحة الرئيسية لـ ParishLife')}</h3>
      <p>
        {L(
          'The words, numbers and photographs on the public home page that everyone sees first.',
          'الكلمات والأرقام والصور على الصفحة الرئيسية العامة التي يراها الجميع أولاً.'
        )}
      </p>
      <div className="reg-acts">
        <button className="btn btn-primary" data-homepage="" onClick={() => editHomepage()}>
          {L('Edit the homepage', 'تعديل الصفحة الرئيسية')}
        </button>
        <a className="btn btn-secondary" href="public.html" target="_blank" rel="noopener">
          {L('View it', 'عرضها')}
        </a>
      </div>
    </section>
  );
}

const TABS = operator => [
  ['', 'Organizations', 'المؤسسات'],
  ['register', 'Registration', 'التسجيل'],
  ...(operator
    ? [
        ['followup', 'Parish follow-up', 'متابعة الرعايا'],
        ['analytics', 'Analytics', 'التحليلات'],
        ['homepage', 'Homepage', 'الصفحة الرئيسية']
      ]
    : []),
  ['appointments', 'Appointments', 'التعيينات'],
  ['access', 'Access and billing', 'الصلاحيات والاشتراك'],
  ...(operator ? [['platform', 'Platform', 'المنصة']] : [])
];

/* Open a parish or archdiocese from the Platform lists: it then shows, with its actions, under Organizations. */
const openFromPlatform = reload => async (kind, id) => {
  (kind === 'parish' ? opened.parishes : opened.archdioceses).add(id);
  remember();
  await reload();
  toast(L('Opened', 'فُتح'), L('It now shows under Organizations.', 'يظهر الآن في المؤسسات.'), 'success');
};

export function WorkspacePage({ params: [tab = ''] = [] }) {
  if (S.route === 'assignments') tab = 'appointments';
  tab = ['register', 'followup', 'analytics', 'homepage', 'appointments', 'access', 'platform'].includes(tab)
    ? tab
    : '';
  const orgs = useLoad(loadOrganizations, []);
  return (
    <>
      <PageHead
        title={L('Administration', 'الإدارة')}
        sub={L(
          'Parishes, archdioceses, appointments, access and billing, within the authority you hold.',
          'الرعايا والأبرشيات والتعيينات والصلاحيات والاشتراك ضمن الصلاحيات التي تملكها.'
        )}
      />
      <div className="tabs-roomy">
        <TabBar base="workspace" items={TABS(orgs.data?.scopes.operator)} active={tab} />
      </div>
      <div data-workspace="" aria-live="polite">
        {orgs.error ? <p className="alert alert-danger">{orgs.error}</p> : null}
        {!orgs.data && !orgs.error ? <p role="status">{L('Loading administration…', 'جارٍ تحميل الإدارة…')}</p> : null}
        {orgs.data ? (
          tab === 'appointments' ? (
            <Appointments data={orgs.data} reload={orgs.reload} />
          ) : tab === 'access' ? (
            <AccessAndBilling data={orgs.data} reload={orgs.reload} />
          ) : tab === 'platform' ? (
            <Platform data={orgs.data} open={openFromPlatform(orgs.reload)} />
          ) : tab === 'register' ? (
            <Organizations data={orgs.data} reload={orgs.reload} mode="register" />
          ) : tab === 'followup' && orgs.data.scopes.operator ? (
            <PlatformOverview part="followup" />
          ) : tab === 'analytics' && orgs.data.scopes.operator ? (
            <PlatformOverview part="analytics" />
          ) : tab === 'homepage' && orgs.data.scopes.operator ? (
            <Homepage />
          ) : (
            <Organizations data={orgs.data} reload={orgs.reload} />
          )
        ) : null}
        {orgs.data && !orgs.data.parishes.length && !orgs.data.archdioceses.length && tab === '' ? (
          <Empty
            glyph="shield"
            title={L('Nothing in reach yet', 'لا شيء في النطاق بعد')}
            body={L('Register a parish or open one by its reference.', 'سجّل رعية أو افتح واحدة بمرجعها.')}
          />
        ) : null}
      </div>
    </>
  );
}
