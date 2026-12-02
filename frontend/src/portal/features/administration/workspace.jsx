/* Administration workspace for platform operators, bishops and archdiocese administrators, on
   ParishLife.Api. Tabs: Organizations (archdioceses and parishes: register, verify, operating status,
   location, association, jurisdiction, handing control to the priest, homepage), Appointments (workspace-appointments.jsx, with office access),
   Billing (workspace-billing.jsx), and for platform operators an overview on the main tab (the parish CRM
   worklist and site analytics, workspace-overview.jsx) and Platform (workspace-platform.jsx:
   every parish, archdiocese and account, account status, clergy titles).
   Organizations shows what the account reaches through its capacities (GET /api/me/capacities), plus any
   parish or archdiocese opened by its reference or from the Platform lists (kept for this browser
   session); for a platform operator it lists every archdiocese and parish (the Platform lists).
   Main member: WorkspacePage. */
import { useEffect, useState } from 'react';
import { PageHead, Pill, Empty, openDrawer, openMenu, toast, Table } from '../../ui/ui.jsx';
import { Icon } from '../../ui/icons.jsx';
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

/* "Set up this church": where each part of a new church is filled in, in order; with the church's setup state
   (ParishSetupDto) each step is marked done in green or to do in red, and the whole is green once complete (owner,
   29 November 2026). A step with nothing to check (helpers) carries no mark. */
function setupDrawer(parish, actions, state) {
  const step = (title, text, button, done) => (
    <li className={'setup-step' + (done === true ? ' is-done' : done === false ? ' is-todo' : '')}>
      <strong>
        {title}{' '}
        {done === true ? (
          <Pill label={L('Done', 'تمّ')} tone="success" />
        ) : done === false ? (
          <Pill label={L('To do', 'للإنجاز')} tone="danger" />
        ) : null}
      </strong>
      <p className="help">{text}</p>
      {done === true ? null : button || null}
    </li>
  );
  const has = key => (state ? !!state[key] : undefined);
  const go = hash => () => {
    location.hash = hash;
  };
  openDrawer({
    large: true,
    title: L('Set up this church', 'إعداد هذه الكنيسة'),
    sub: state?.complete ? parish.name + ' · ' + L('Setup complete', 'اكتمل الإعداد') : parish.name,
    body: (
      <ol className={'setup-list' + (state?.complete ? ' is-complete' : '')}>
        {step(
          L('Under an archdiocese', 'ضمن أبرشية'),
          L(
            'The archdiocese the church belongs to. Its bishop, or a ParishLife administrator, then appoints the priest.',
            'الأبرشية التي تتبع لها الكنيسة. يعيّن مطرانها أو مشرف ParishLife الكاهن بعد ذلك.'
          ),
          actions.place ? (
            <button className="btn btn-secondary btn-dense" onClick={() => actions.place(parish)}>
              {L('Place under an archdiocese', 'إلحاق بأبرشية')}
            </button>
          ) : null,
          has('placed')
        )}
        {step(
          L('1. Modules', '١. الوحدات'),
          L(
            'Give the church its modules: free coverage, or a plan and invoice. Without them its menu stays empty.',
            'امنح الكنيسة وحداتها: تغطية مجانية أو باقة وفاتورة. من دونها تبقى قائمتها فارغة.'
          ),
          <button className="btn btn-secondary btn-dense" onClick={go('#/workspace/access/' + parish.id)}>
            {L('Open Billing', 'فتح الفوترة')}
          </button>,
          has('modules')
        )}
        {step(
          L('2. Location', '٢. الموقع'),
          L('Where the church is on the map.', 'موقع الكنيسة على الخريطة.'),
          <button className="btn btn-secondary btn-dense" onClick={() => actions.location(parish)}>
            {L('Set the location', 'تحديد الموقع')}
          </button>,
          has('location')
        )}
        {step(
          L('3. Details, Mass times and public page', '٣. التفاصيل ومواعيد القداديس والصفحة العامة'),
          L(
            'Pick this church in the parish switcher at the top left, then open Parish settings (your name menu): contact details, Mass and office times, photos, then Publish.',
            'اختر هذه الكنيسة من مبدّل الرعايا أعلى اليسار، ثم افتح إعدادات الرعية (قائمة اسمك): بيانات الاتصال ومواعيد القداديس والمكتب والصور، ثم انشر.'
          ),
          null,
          has('published')
        )}
        {step(
          L('4. Secretary, treasurer and other helpers', '٤. السكرتير وأمين الصندوق وسواهم'),
          L(
            'Each person signs up first. Then give them office access by username or email, ticking what they may do.',
            'يسجّل كل شخص أولاً. ثم امنحه صلاحية المكتب باسم المستخدم أو البريد، مع اختيار ما يمكنه فعله.'
          ),
          <button className="btn btn-secondary btn-dense" onClick={go('#/workspace/appointments/' + parish.id)}>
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
          </>,
          state ? state.priest && state.priestInCharge : undefined
        )}
        {step(
          L('6. Ministries and their leaders', '٦. الأخويات وقادتها'),
          L(
            'The priest, or a ParishLife administrator, creates the ministries and names their leaders from the Ministries menu.',
            'بعد تعيين الكاهن، ينشئ الأخويات ويسمّي قادتها من قائمة الأخويات.'
          ),
          null,
          has('ministries')
        )}
        {step(
          L('7. Parishioners', '٧. أبناء الرعية'),
          L(
            'Parishioners sign up on parish-life.org. The office records them in People as Members and links their account, so they see their own page.',
            'يسجّل أبناء الرعية على parish-life.org. يسجّلهم المكتب في الأشخاص كأعضاء ويربط حساباتهم، فيرون صفحتهم.'
          ),
          null,
          has('parishioners')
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
        if (created?.id) openSetup(created);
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
  /* A super admin corrects a name, place or contact, or deletes a registration that was never verified (nothing belongs to it
     yet; a verified church is closed instead). Owner, 29 November 2026: "CRUD for archdiocese and parishes". */
  const versionOf = (org, kind) =>
    (kind === 'parish'
      ? org.status === 'PendingVerification'
        ? A.inspectParishVerification(org.id)
        : A.getParish(org.id)
      : org.verified
        ? A.getArchdiocese(org.id)
        : A.inspectArchdioceseVerification(org.id)
    ).then(row => row.version);
  const editDetails = (org, kind) =>
    openForm({
      title: L('Edit details', 'تعديل التفاصيل') + ' · ' + org.name,
      fields: [
        { name: 'name', label: L('Name', 'الاسم'), value: org.name },
        { name: 'locality', label: L('Locality', 'المنطقة'), value: org.locality },
        ...(kind === 'parish' ? [{ name: 'contact', label: L('Contact', 'جهة الاتصال'), value: org.contact }] : [])
      ],
      save: async v =>
        (kind === 'parish' ? A.updateParish : A.updateArchdiocese)(org.id, await versionOf(org, kind), v),
      done: reload
    });
  /* A verified archdiocese is deleted too, once no church is under or billed to it and it has no bishop or staff appointment
     (owner, 30 November 2026: two identical archdioceses); its churches are moved first with "Move to another archdiocese". */
  const removeRegistration = (org, kind) => {
    const churches =
      kind === 'archdiocese'
        ? parishes.filter(p => p.jurisdictionArchdioceseId === org.id || p.registeredArchdioceseId === org.id).length
        : 0;
    if (churches)
      return toast(
        L('Move its churches first', 'انقل كنائسها أولاً'),
        L(
          `${churches === 1 ? 'A church is' : churches + ' churches are'} under or billed to ${org.name}. Use “Move to another archdiocese” on ${churches === 1 ? 'it' : 'each'}, then delete.`,
          `${churches === 1 ? 'كنيسة تابعة' : churches + ' كنائس تابعة'} لـ${org.name} أو مفوترة عليها. استعمل «نقل إلى أبرشية أخرى» ثم احذف.`
        ),
        'warning'
      );
    return openForm({
      title:
        (kind === 'archdiocese' && org.verified
          ? L('Delete archdiocese', 'حذف الأبرشية')
          : L('Delete registration', 'حذف التسجيل')) +
        ' · ' +
        org.name,
      intro:
        kind === 'archdiocese' && org.verified
          ? L(
              'No church is under it any more. It is deleted for good; the record of who deleted it and why is kept.',
              'لم تعد أي كنيسة تابعة لها. تُحذف نهائياً؛ ويُحفظ سجل من حذفها ولماذا.'
            )
          : L(
              'It was never verified, so nothing belongs to it yet. The record of who registered and deleted it is kept.',
              'لم يُوثَّق قط، فلا شيء تابع له بعد. يُحفظ سجل من سجّله ومن حذفه.'
            ),
      fields: [{ name: 'reason', label: L('Reason', 'السبب'), type: 'textarea' }],
      label: L('Delete', 'حذف'),
      saved: L('Deleted', 'حُذف'),
      save: async v =>
        (kind === 'parish' ? A.removeParish : A.removeArchdiocese)(org.id, await versionOf(org, kind), v.reason),
      done: async () => {
        await loadSession().catch(() => {}); // the church switcher forgets it
        bus.renderAll?.();
        reload();
      }
    });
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
  const open = (kind, id) => {
    (kind === 'parish' ? opened.parishes : opened.archdioceses).add(id);
    remember();
    return reload();
  };
  const operator = scopes.operator;
  // Only verified archdioceses can take a parish: every one a super admin sees, else the account's own (owner, 29 November
  // 2026: the reference box took a typed name and failed with "A GUID … is required").
  const verifiedArch = (
    operator ? archdioceses : archdioceses.filter(a => scopes.archdioceses.some(s => s.id === a.id))
  ).filter(a => a.verified);
  const archName = id => archdioceses.find(a => a.id === id)?.name || L('An archdiocese', 'أبرشية');
  const noArch = () =>
    toast(
      L('No verified archdiocese yet', 'لا أبرشية موثّقة بعد'),
      L('Register and verify the archdiocese first (Registration).', 'سجّل الأبرشية ووثّقها أولاً (التسجيل).'),
      'warning'
    );
  const archField = {
    name: 'archdioceseId',
    label: L('Archdiocese', 'الأبرشية'),
    type: 'select',
    value: verifiedArch[0]?.id || '',
    options: verifiedArch.map(a => [a.id, a.name || a.id])
  };
  const proofFields = [
    { name: 'currentPassword', label: L('Your password', 'كلمة مرورك'), type: 'password' },
    { name: 'currentCode', label: L('Authenticator code', 'رمز المصادقة') }
  ];
  /* Place under an archdiocese (canonical jurisdiction): a super admin places it in one step (proposal and acceptance);
     the parish's representative asks, and the archdiocese accepts or declines from this list. */
  const place = p => {
    if (!verifiedArch.length) return noArch();
    openForm({
      title: L('Place under an archdiocese', 'إلحاق بأبرشية') + ' · ' + p.name,
      intro: operator
        ? L(
            'As a ParishLife administrator you place it directly; your password and authenticator code confirm it.',
            'بصفتك مشرفاً في ParishLife تُلحقها مباشرة؛ تؤكّد ذلك كلمة مرورك ورمز المصادقة.'
          )
        : L('The archdiocese then accepts or declines.', 'تقبل الأبرشية بعد ذلك أو ترفض.'),
      fields: [
        archField,
        {
          name: 'reason',
          label: L('Note', 'ملاحظة'),
          type: 'textarea',
          value: L('The parish belongs to this archdiocese.', 'الرعية تابعة لهذه الأبرشية.')
        },
        ...(operator ? proofFields : [])
      ],
      save: async v => {
        const proposal = await A.proposeJurisdiction(p.id, {
          version: (await A.getParish(p.id)).version,
          archdioceseId: v.archdioceseId,
          reason: v.reason,
          evidenceReference: v.reason.slice(0, 500)
        });
        if (!operator) return proposal;
        const fresh = await A.getJurisdiction(p.id, proposal.id);
        return A.decideJurisdiction(p.id, proposal.id, {
          version: fresh.version,
          accept: true,
          reason: v.reason,
          currentPassword: v.currentPassword,
          currentCode: v.currentCode
        });
      },
      done: reload
    });
  };
  /* Move to another archdiocese: a super admin moves a placed church in one step (owner, 30 November 2026), so a duplicate
     archdiocese can then be deleted. The bishop and staff of the new archdiocese take authority over it from then on. */
  const move = p => {
    const targets = verifiedArch.filter(a => a.id !== p.jurisdictionArchdioceseId);
    if (!targets.length) return noArch();
    openForm({
      title: L('Move to another archdiocese', 'نقل إلى أبرشية أخرى') + ' · ' + p.name,
      intro: L(
        `Now under ${archName(p.jurisdictionArchdioceseId)}. From the move, the new archdiocese's bishop and staff act for it. Your password and authenticator code confirm it.`,
        `تابعة الآن لـ${archName(p.jurisdictionArchdioceseId)}. منذ النقل يتولّى أسقف الأبرشية الجديدة وموظفوها أمرها. تؤكّد ذلك كلمة مرورك ورمز المصادقة.`
      ),
      fields: [
        { ...archField, value: targets[0].id, options: targets.map(a => [a.id, a.name || a.id]) },
        { name: 'reason', label: L('Reason', 'السبب'), type: 'textarea' },
        ...proofFields
      ],
      label: L('Move', 'نقل'),
      saved: L('Moved', 'نُقلت'),
      save: async v =>
        A.moveJurisdiction(p.id, {
          version: (await A.getParish(p.id)).version,
          archdioceseId: v.archdioceseId,
          reason: v.reason,
          currentPassword: v.currentPassword,
          currentCode: v.currentCode
        }),
      done: reload
    });
  };
  const decidePlacement = (p, waiting, accept) =>
    openForm({
      title: (accept ? L('Accept', 'قبول') : L('Decline', 'رفض')) + ' · ' + p.name,
      intro: L(
        `${p.name} under ${archName(waiting.value.archdioceseId)}. Your password and authenticator code confirm the decision.`,
        `${p.name} ضمن ${archName(waiting.value.archdioceseId)}. تؤكّد القرار كلمة مرورك ورمز المصادقة.`
      ),
      fields: [{ name: 'reason', label: L('Reason', 'السبب'), type: 'textarea' }, ...proofFields],
      save: v =>
        A.decideJurisdiction(p.id, waiting.value.id, {
          version: waiting.version,
          accept,
          reason: v.reason,
          currentPassword: v.currentPassword,
          currentCode: v.currentCode
        }),
      done: reload
    });
  /* Bill to an archdiocese (commercial association, separate from jurisdiction): the archdiocese covers the subscription
     once it accepts; a super admin may accept for it. */
  const billTo = p => {
    if (!verifiedArch.length) return noArch();
    openForm({
      title: L('Bill to an archdiocese', 'فوترة على أبرشية') + ' · ' + p.name,
      intro: L(
        'The archdiocese then accepts or declines covering this church.',
        'تقبل الأبرشية بعد ذلك أو ترفض تغطية هذه الكنيسة.'
      ),
      fields: [archField],
      save: async v => A.proposeAssociation(p.id, (await A.getParish(p.id)).version, v.archdioceseId),
      done: reload
    });
  };
  const decideBilling = async (p, request, accept) => {
    try {
      const fresh = await A.getAssociation(p.id, request.id);
      await A.decideAssociation(p.id, request.id, fresh.version, accept);
      toast(accept ? L('Accepted', 'قُبل') : L('Declined', 'رُفض'), p.name, 'success');
      reload();
    } catch (err) {
      toast(L('Not saved', 'لم يُحفظ'), err.message, 'danger');
    }
  };
  const openSetup = async p => {
    const state = await A.parishSetup(p.id).catch(() => null);
    setupDrawer(p, { location, handControl, place }, state);
  };
  const copy = id =>
    navigator.clipboard?.writeText(id).then(
      () => toast(L('Reference copied', 'نُسخ المرجع'), id, 'success'),
      () => toast(L('Reference', 'المرجع'), id, 'info')
    );
  /* every other action of a parish, behind one ⋯ button (owner, 29 November 2026: "reduce buttons but not the actions") */
  const parishMenu = (e, p) =>
    openMenu(
      e.currentTarget,
      [
        ...(operator && p.status === 'PendingVerification'
          ? [{ label: L('Verify', 'توثيق'), icon: 'check', fn: () => verify(p, 'parish') }]
          : []),
        { label: L('Set up this church', 'إعداد هذه الكنيسة'), icon: 'forms', fn: () => openSetup(p) },
        ...(!p.jurisdictionArchdioceseId
          ? [{ label: L('Place under an archdiocese', 'إلحاق بأبرشية'), icon: 'cross', fn: () => place(p) }]
          : operator
            ? [{ label: L('Move to another archdiocese', 'نقل إلى أبرشية أخرى'), icon: 'cross', fn: () => move(p) }]
            : []),
        ...(!p.registeredArchdioceseId
          ? [{ label: L('Bill to an archdiocese', 'فوترة على أبرشية'), icon: 'card', fn: () => billTo(p) }]
          : []),
        { label: L('Location', 'الموقع'), icon: 'pin', fn: () => location(p) },
        { label: L('Hand control to the priest', 'تسليم الإدارة للكاهن'), icon: 'shield', fn: () => handControl(p) },
        ...(operator || bishopOf.has(p.jurisdictionArchdioceseId)
          ? [{ label: L('Operating status', 'الحالة التشغيلية'), icon: 'settings', fn: () => changeStatus(p) }]
          : []),
        { label: L('Status history', 'سجل الحالة'), icon: 'clock', fn: () => historyDrawer(p) },
        ...(operator
          ? [{ label: L('Edit details', 'تعديل التفاصيل'), icon: 'edit', fn: () => editDetails(p, 'parish') }]
          : []),
        { sep: true },
        { label: L('Copy reference', 'نسخ المرجع'), icon: 'link', fn: () => copy(p.id) },
        ...(operator && p.status === 'PendingVerification'
          ? [
              {
                label: L('Delete registration', 'حذف التسجيل'),
                icon: 'trash',
                danger: true,
                fn: () => removeRegistration(p, 'parish')
              }
            ]
          : [])
      ],
      { width: 260 }
    );
  if (mode === 'register')
    return <Registration data={data} registerArchdiocese={registerArchdiocese} registerParish={registerParish} />;
  return (
    <>
      <Section title={L('Archdioceses', 'الأبرشيات')}>
        <Table
          id="org-arch"
          empty={L('No archdiocese in reach.', 'لا أبرشية في النطاق.')}
          cols={[
            { label: L('Archdiocese', 'الأبرشية') },
            { label: L('Status', 'الحالة'), cls: 'shrink' },
            { label: L('Churches', 'الكنائس'), cls: 'num shrink' },
            { label: '', cls: 'shrink' }
          ]}
          rows={archdioceses.map(a => ({
            key: a.id,
            cells: [
              <span data-archdiocese={a.id}>
                <b>{a.name}</b>
                <small className="dim" style={{ display: 'block' }}>
                  {a.locality}
                </small>
              </span>,
              <Pill
                label={a.verified ? L('Verified', 'موثّقة') : L('Pending verification', 'بانتظار التوثيق')}
                tone={a.verified ? 'success' : 'warning'}
              />,
              <span className="num">{parishes.filter(p => p.jurisdictionArchdioceseId === a.id).length}</span>,
              <span className="row org-actions">
                {operator && !a.verified ? (
                  <button
                    className="btn btn-primary btn-dense"
                    data-verify={a.id}
                    onClick={() => verify(a, 'archdiocese')}
                  >
                    {L('Verify', 'توثيق')}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn btn-ghost btn-dense org-more"
                  aria-label={L('More actions', 'إجراءات أخرى') + ' · ' + a.name}
                  onClick={e =>
                    openMenu(e.currentTarget, [
                      {
                        label: L('Appointments', 'التعيينات'),
                        icon: 'people',
                        fn: () => (window.location.hash = '#/workspace/appointments')
                      },
                      ...(operator
                        ? [
                            {
                              label: L('Edit details', 'تعديل التفاصيل'),
                              icon: 'edit',
                              fn: () => editDetails(a, 'archdiocese')
                            }
                          ]
                        : []),
                      { label: L('Copy reference', 'نسخ المرجع'), icon: 'link', fn: () => copy(a.id) },
                      ...(operator
                        ? [
                            { sep: true },
                            {
                              label: a.verified
                                ? L('Delete archdiocese', 'حذف الأبرشية')
                                : L('Delete registration', 'حذف التسجيل'),
                              icon: 'trash',
                              danger: true,
                              fn: () => removeRegistration(a, 'archdiocese')
                            }
                          ]
                        : [])
                    ])
                  }
                >
                  <Icon name="dots" size={16} />
                </button>
              </span>
            ]
          }))}
        />
        {operator ? null : (
          <ReferenceBox
            label={L('Open an archdiocese by reference', 'فتح أبرشية بمرجعها')}
            onOpen={id => open('archdiocese', id)}
          />
        )}
      </Section>
      <Section title={L('Parishes', 'الرعايا')}>
        <Table
          id="org-parishes"
          empty={L(
            'No parish in reach. Register one, or open a parish by its reference.',
            'لا رعية في النطاق. سجّل رعية أو افتح رعية بمرجعها.'
          )}
          cols={[
            { label: L('Church', 'الكنيسة') },
            { label: L('Archdiocese', 'الأبرشية') },
            { label: L('Status', 'الحالة'), cls: 'shrink' },
            { label: L('Setup', 'الإعداد'), cls: 'shrink' },
            { label: '', cls: 'shrink' }
          ]}
          rows={parishes.map(p => ({
            key: p.id,
            cells: [
              <span data-parish={p.id}>
                <b>{p.name}</b>
                <small className="dim" style={{ display: 'block' }}>
                  {[p.locality, p.contact].filter(Boolean).join(' · ')}
                </small>
              </span>,
              <Placement
                p={p}
                archName={archName}
                onDecide={(waiting, accept) => decidePlacement(p, waiting, accept)}
                onBilling={(request, accept) => decideBilling(p, request, accept)}
              />,
              <StatusPill status={p.status} />,
              <SetupCell p={p} onOpen={state => setupDrawer(p, { location, handControl, place }, state)} />,
              <span className="row org-actions">
                {operator && p.status === 'PendingVerification' ? (
                  <button className="btn btn-primary btn-dense" data-verify={p.id} onClick={() => verify(p, 'parish')}>
                    {L('Verify', 'توثيق')}
                  </button>
                ) : (
                  <button className="btn btn-secondary btn-dense" data-setup={p.id} onClick={() => openSetup(p)}>
                    {L('Set up', 'إعداد')}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-ghost btn-dense org-more"
                  aria-label={L('More actions', 'إجراءات أخرى') + ' · ' + p.name}
                  data-more={p.id}
                  onClick={e => parishMenu(e, p)}
                >
                  <Icon name="dots" size={16} />
                </button>
              </span>
            ]
          }))}
        />
        {operator ? null : (
          <ReferenceBox label={L('Open a parish by reference', 'فتح رعية بمرجعها')} onOpen={id => open('parish', id)} />
        )}
      </Section>
      {operator ? <Identity /> : null}
    </>
  );
}

/* The setup steps the checklist colours (ParishSetupDto keys), in the order a church is set up. */
const setupSteps = () => [
  ['verified', L('Verified', 'موثّقة')],
  ['placed', L('Under an archdiocese', 'ضمن أبرشية')],
  ['modules', L('Modules', 'الوحدات')],
  ['location', L('Location', 'الموقع')],
  ['published', L('Public page', 'الصفحة العامة')],
  ['priest', L('Priest appointed', 'تعيين الكاهن')],
  ['priestInCharge', L('Priest in charge', 'الكاهن مسؤول')],
  ['ministries', L('Ministries', 'الأخويات')],
  ['parishioners', L('Parishioners', 'أبناء الرعية')]
];

/* How far a church's setup has come (owner, 29 November 2026): green when all is done, red with the count otherwise;
   it opens the checklist. Read once per row; a church this account may not manage shows a dash. */
function SetupCell({ p, onOpen }) {
  const [state, setState] = useState(null);
  useEffect(() => {
    let alive = true;
    A.parishSetup(p.id).then(
      s => alive && setState(s),
      () => alive && setState(false)
    );
    return () => {
      alive = false;
    };
  }, [p.id, p.version]);
  if (state === false) return <span className="dim">—</span>;
  const steps = setupSteps(),
    done = state ? steps.filter(([k]) => state[k]).length : 0;
  return (
    <button
      type="button"
      className={'setup-pill ' + (!state ? '' : state.complete ? 'is-done' : 'is-todo')}
      onClick={() => state && onOpen(state)}
      disabled={!state}
      aria-label={L('Setup', 'الإعداد') + ': ' + done + '/' + steps.length}
    >
      {!state ? '…' : state.complete ? L('Complete', 'مكتمل') : `${done}/${steps.length}`}
    </button>
  );
}

/* The archdiocese column: the archdiocese the church is under, or "Not placed yet", or a placement or billing request
   waiting, with Accept and Decline for whoever may decide it (a super admin, or the archdiocese). */
function Placement({ p, archName, onDecide, onBilling }) {
  const [waiting, setWaiting] = useState([]),
    [billing, setBilling] = useState([]);
  useEffect(() => {
    let alive = true;
    if (!p.jurisdictionArchdioceseId)
      A.pendingJurisdiction(p.id).then(
        list => alive && setWaiting(list || []),
        () => {}
      );
    if (!p.registeredArchdioceseId)
      A.pendingAssociations(p.id).then(
        list => alive && setBilling(list || []),
        () => {}
      );
    return () => {
      alive = false;
    };
  }, [p.id, p.version]);
  const ask = waiting[0],
    bill = billing[0];
  return (
    <span className="org-placement">
      {p.jurisdictionArchdioceseId ? (
        <span>{archName(p.jurisdictionArchdioceseId)}</span>
      ) : ask ? (
        <span className="org-waiting">
          <span>{L('Waiting for', 'بانتظار') + ' ' + archName(ask.value.archdioceseId)}</span>
          <button className="btn btn-primary btn-dense" onClick={() => onDecide(ask, true)}>
            {L('Accept', 'قبول')}
          </button>
          <button className="btn btn-ghost btn-dense" onClick={() => onDecide(ask, false)}>
            {L('Decline', 'رفض')}
          </button>
        </span>
      ) : (
        <span className="dim">{L('Not placed yet', 'غير مُلحقة بعد')}</span>
      )}
      {bill ? (
        <small className="org-waiting">
          <span>
            {L('Billing to', 'فوترة على') + ' ' + archName(bill.archdioceseId) + ' ' + L('waits', 'بالانتظار')}
          </span>
          <button className="btn btn-primary btn-dense" onClick={() => onBilling(bill, true)}>
            {L('Accept', 'قبول')}
          </button>
          <button className="btn btn-ghost btn-dense" onClick={() => onBilling(bill, false)}>
            {L('Decline', 'رفض')}
          </button>
        </small>
      ) : null}
    </span>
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
        <a className="btn btn-secondary" href="#/workspace/appointments">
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
  ['access', 'Billing', 'الفوترة'],
  ...(operator ? [['platform', 'Platform', 'المنصة']] : [])
];

/* Open a parish or archdiocese from the Platform lists: it then shows, with its actions, under Organizations. */
const openFromPlatform = reload => async (kind, id) => {
  (kind === 'parish' ? opened.parishes : opened.archdioceses).add(id);
  remember();
  await reload();
  toast(L('Opened', 'فُتح'), L('It now shows under Organizations.', 'يظهر الآن في المؤسسات.'), 'success');
};

export function WorkspacePage({ params: [tab = '', sub = ''] = [] }) {
  if (S.route === 'assignments') tab = 'appointments';
  tab = ['register', 'followup', 'analytics', 'homepage', 'appointments', 'access', 'platform'].includes(tab)
    ? tab
    : '';
  const orgs = useLoad(loadOrganizations, []);
  // each Administration page is its own item in the rail now (owner, 29 November 2026): the heading names the page
  const page = TABS(true).find(([slug]) => slug === tab) || TABS(true)[0];
  return (
    <>
      <PageHead
        title={L(page[1], page[2])}
        sub={L(
          'Administration: parishes, archdioceses, appointments, office access and billing, within the authority you hold.',
          'الإدارة: الرعايا والأبرشيات والتعيينات وصلاحيات المكتب والفوترة ضمن الصلاحيات التي تملكها.'
        )}
      />
      <div data-workspace="" aria-live="polite">
        {orgs.error ? <p className="alert alert-danger">{orgs.error}</p> : null}
        {!orgs.data && !orgs.error ? <p role="status">{L('Loading administration…', 'جارٍ تحميل الإدارة…')}</p> : null}
        {orgs.data ? (
          tab === 'appointments' ? (
            <Appointments key={sub} data={orgs.data} reload={orgs.reload} parishId={sub} />
          ) : tab === 'access' ? (
            <AccessAndBilling key={sub} data={orgs.data} reload={orgs.reload} parishId={sub} />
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
