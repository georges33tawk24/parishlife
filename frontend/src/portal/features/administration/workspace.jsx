/* Administration workspace for platform operators, bishops and archdiocese administrators, on ParishLife.Api. Each tab is its own
   item in the rail: Organizations (archdioceses and parishes in tables: verify, a Verified column apart from the operating status,
   operating status with a sentence per choice and "Are you sure…?", location, placement, billing, handing control to the priest,
   "Finish set-up" with its checklist, and for super admins the parish follow-up (CRM) column), Registration (one small section per
   thing to add, in the owner's order; register-parish.jsx), and for super admins Analytics (workspace-overview.jsx), Homepage (the
   editor with a live preview, homepage-editor.jsx) and Platform (accounts, workspace-platform.jsx); Appointments
   (workspace-appointments.jsx, with office access, office-access.jsx, and the clergy titles below it for super admins,
   clergy-titles.jsx) and Billing (workspace-billing.jsx).
   Organizations shows what the account reaches through its capacities (GET /api/me/capacities), plus any parish or archdiocese
   opened by its reference (kept for this browser session); for a platform operator it lists every archdiocese and parish.
   Main member: WorkspacePage. */
import { useEffect, useState } from 'react';
import { PageHead, Pill, Empty, openDrawer, openMenu, toast, Table } from '../../ui/ui.jsx';
import { Icon } from '../../ui/icons.jsx';
import { S, bus } from '../../model/store.js';
import { loadSession } from '../../model/api.js';
import * as A from '../../model/modules/administration-api.js';
import { HomepageWorkspace } from '../communicate/homepage-editor.jsx';
import { useLoad } from './use-load.js';
import { L, Section, ReferenceBox, openForm } from './workspace-forms.jsx';
import { Appointments } from './workspace-appointments.jsx';
import { AccessAndBilling } from './workspace-billing.jsx';
import { Platform } from './workspace-platform.jsx';
import { PlatformOverview } from './workspace-overview.jsx';
import { cannotDelete } from '../../shared/dialogs.jsx';
import { openRegisterParish } from './register-parish.jsx';
import { AccountSearch, pickedAccount } from './appointment-fields.jsx';
import { SearchPick } from './search-pick.jsx';
import { openCrm, stageWord } from './insights.jsx';
import { todayIso } from '../../../lib/dates.js';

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

/* The operating status, apart from the verification, which has its own column (owner, 2 December 2026). */
const STATUS = {
  PendingVerification: [L('Not open yet', 'غير مفعّلة بعد'), ''],
  Verified: [L('Active', 'فعّالة'), 'success'],
  Suspended: [L('Suspended', 'معلّقة'), 'danger'],
  Closed: [L('Closed', 'مقفلة'), '']
};
const StatusPill = ({ status }) => (
  <Pill label={(STATUS[status] || [status])[0]} tone={(STATUS[status] || [])[1] || ''} />
);
const VerifiedPill = ({ verified }) => (
  <Pill
    label={verified ? L('Verified', 'موثّقة') : L('Pending verification', 'بانتظار التوثيق')}
    tone={verified ? 'success' : 'warning'}
  />
);

/* The parish follow-up (CRM) on each church's row, for super admins (owner, 2 December 2026: merged into Organizations): the stage and
   the next follow-up date, opening the church's CRM record. */
function FollowUpCell({ p, crm, done }) {
  const today = todayIso();
  const due = crm?.followUpAt && crm.followUpAt.slice(0, 10) <= today;
  return (
    <button
      type="button"
      className={'followup-cell' + (due ? ' is-due' : '')}
      data-crm-open={p.id}
      onClick={() => openCrm(p, done)}
      title={crm?.nextAction || ''}
    >
      {crm?.trackingStatus ? (
        <>
          <Pill label={stageWord(crm.trackingStatus)} tone={crm.trackingStatus === 'Attention' ? 'warning' : ''} />
          {crm.followUpAt ? <small>{crm.followUpAt.slice(0, 10)}</small> : null}
        </>
      ) : (
        <span className="dim">{L('Start following', 'ابدأ المتابعة')}</span>
      )}
    </button>
  );
}

/* The organizations in reach: from capacities, then any opened by reference. Each is read with its version.
   A super admin sees every archdiocese and church, straight from the platform lists (writes read the version
   fresh). */
async function loadOrganizations() {
  const scopes = await A.myScopes();
  if (scopes.operator) {
    const [archdioceses, parishes, crm] = await Promise.all([
      A.platformArchdioceses(),
      A.platformParishes(),
      A.crmWorklist({}).catch(() => [])
    ]);
    return { scopes, archdioceses, parishes, crm: new Map(crm.map(r => [r.value.parishId, r.value])) };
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

/* "Finish set-up": where each part of a new church is filled in, in order; with the church's setup state (ParishSetupDto) each step
   is marked done in green or to do in red, and the whole is green once complete (owner, 29 November 2026). Owner, 2 December 2026:
   two steps per row, every step's action on the step itself (nothing behind a ⋯ button), and a filter at the top: All, Done, To do. */
function setupDrawer(parish, actions, state) {
  openDrawer({
    title: L('Finish set-up', 'إكمال الإعداد'),
    sub: state?.complete ? parish.name + ' · ' + L('Setup complete', 'اكتمل الإعداد') : parish.name,
    body: <SetupChecklist parish={parish} actions={actions} state={state} />
  });
}

function SetupChecklist({ parish, actions, state }) {
  const [show, setShow] = useState('all');
  const has = key => (state ? !!state[key] : undefined);
  const go = hash => () => {
    location.hash = hash;
  };
  const button = (label, onClick) => (
    <button type="button" className="btn btn-secondary btn-dense" onClick={onClick}>
      {label}
    </button>
  );
  const steps = [
    {
      key: 'placed',
      title: L('Under an archdiocese', 'ضمن أبرشية'),
      text: L(
        'The archdiocese the church belongs to. Its bishop, or a ParishLife administrator, then appoints the priest.',
        'الأبرشية التي تتبع لها الكنيسة. يعيّن مطرانها أو مشرف ParishLife الكاهن بعد ذلك.'
      ),
      acts: actions.place
        ? [button(L('Place under an archdiocese', 'إلحاق بأبرشية'), () => actions.place(parish))]
        : [],
      done: has('placed')
    },
    {
      key: 'modules',
      title: L('Modules', 'الوحدات'),
      text: L(
        'Give the church its modules: free coverage, or a plan and invoice. Without them its menu stays empty.',
        'امنح الكنيسة وحداتها: تغطية مجانية أو باقة وفاتورة. من دونها تبقى قائمتها فارغة.'
      ),
      acts: [button(L('Open Billing', 'فتح الفوترة'), go('#/workspace/access/' + parish.id))],
      done: has('modules')
    },
    {
      key: 'location',
      title: L('Location', 'الموقع'),
      text: L('Where the church is on the map.', 'موقع الكنيسة على الخريطة.'),
      acts: [button(L('Set the location', 'تحديد الموقع'), () => actions.location(parish))],
      done: has('location')
    },
    {
      key: 'published',
      title: L('Details, Mass times and public page', 'التفاصيل ومواعيد القداديس والصفحة العامة'),
      text: L(
        'Contact details, Mass and office times and photos in Parish settings, then Publish.',
        'بيانات الاتصال ومواعيد القداديس والمكتب والصور في إعدادات الرعية، ثم انشر.'
      ),
      acts: [
        button(L('Open Parish settings', 'فتح إعدادات الرعية'), () => {
          location.href = `?parish=${encodeURIComponent(parish.id)}#/settings`;
        })
      ],
      done: has('published')
    },
    {
      key: 'officeAccess',
      title: L('Secretary, treasurer and other helpers', 'السكرتير وأمين الصندوق وسواهم'),
      text: L(
        'Each person signs up first. Then give them office access by username or email, ticking what they may do.',
        'يسجّل كل شخص أولاً. ثم امنحه صلاحية المكتب باسم المستخدم أو البريد، مع اختيار ما يمكنه فعله.'
      ),
      acts: [button(L('Grant office access', 'منح صلاحية مكتب'), go('#/workspace/appointments/' + parish.id))],
      done: has('officeAccess')
    },
    {
      key: 'priest',
      title: L('The priest appointed', 'تعيين الكاهن'),
      text: L(
        "The bishop of the church's archdiocese, or a ParishLife administrator, appoints the priest; the church must be under a verified archdiocese.",
        'يعيّن مطران أبرشية الكنيسة أو مشرف ParishLife الكاهن؛ ويجب أن تكون الكنيسة ضمن أبرشية موثّقة.'
      ),
      acts: [button(L('Open Appointments', 'فتح التعيينات'), go('#/workspace/appointments'))],
      done: has('priest')
    },
    {
      key: 'priestInCharge',
      title: L('Control handed to the priest', 'تسليم الإدارة للكاهن'),
      text: L(
        'Once appointed, the priest takes control of the church; your own access to it ends.',
        'بعد تعيينه، يتولّى الكاهن إدارة الكنيسة؛ وينتهي وصولك أنت إليها.'
      ),
      acts: [button(L('Hand control to the priest', 'تسليم الإدارة للكاهن'), () => actions.handControl(parish))],
      done: has('priestInCharge')
    },
    {
      key: 'ministries',
      title: L('Ministries and their leaders', 'الأخويات وقادتها'),
      text: L(
        'The priest, or a ParishLife administrator, creates the ministries and names their leaders.',
        'ينشئ الكاهن أو مشرف ParishLife الأخويات ويسمّي قادتها.'
      ),
      acts: [
        button(L('Open Ministries', 'فتح الأخويات'), () => {
          location.href = `?parish=${encodeURIComponent(parish.id)}#/groups`;
        })
      ],
      done: has('ministries')
    },
    {
      key: 'parishioners',
      title: L('Parishioners', 'أبناء الرعية'),
      text: L(
        'Parishioners sign up on parish-life.org. The office records them in People as Members and links their account.',
        'يسجّل أبناء الرعية على parish-life.org. يسجّلهم المكتب في الأشخاص كأعضاء ويربط حساباتهم.'
      ),
      acts: [
        button(L('Open People', 'فتح الأشخاص'), () => {
          location.href = `?parish=${encodeURIComponent(parish.id)}#/people`;
        })
      ],
      done: has('parishioners')
    }
  ];
  const counts = { all: steps.length, done: steps.filter(s => s.done === true).length };
  counts.todo = steps.length - counts.done;
  const shown = steps.filter(s => show === 'all' || (show === 'done' ? s.done === true : s.done !== true));
  return (
    <div className="setup-checklist" data-setup-checklist="">
      <div className="seg setup-filter" role="group" aria-label={L('Show', 'إظهار')}>
        {[
          ['all', L('All', 'الكل')],
          ['done', L('Done', 'تمّ')],
          ['todo', L('To do', 'للإنجاز')]
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={show === key}
            data-setup-filter={key}
            onClick={() => setShow(key)}
          >
            {label}
            <span className="badge">{state ? counts[key] : '…'}</span>
          </button>
        ))}
      </div>
      {shown.length ? (
        <ol className={'setup-list setup-grid' + (state?.complete ? ' is-complete' : '')}>
          {shown.map(s => (
            <li
              key={s.key}
              data-setup-step={s.key}
              className={'setup-step' + (s.done === true ? ' is-done' : s.done === false ? ' is-todo' : '')}
            >
              <strong>
                {steps.indexOf(s) + 1}. {s.title}{' '}
                {s.done === true ? (
                  <Pill label={L('Done', 'تمّ')} tone="success" />
                ) : s.done === false ? (
                  <Pill label={L('To do', 'للإنجاز')} tone="danger" />
                ) : null}
              </strong>
              <p className="help">{s.text}</p>
              {s.acts.length ? (
                <div className="setup-acts">
                  {s.acts.map((a, j) => (
                    <span key={j}>{a}</span>
                  ))}
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      ) : (
        <p className="help">
          {show === 'done' ? L('Nothing done yet.', 'لم يُنجز شيء بعد.') : L('Everything is done.', 'أُنجز كل شيء.')}
        </p>
      )}
    </div>
  );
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
  const { scopes, archdioceses } = data;
  // Closed churches leave the list; a switch shows them apart (owner, 10 December 2026).
  const [closedShown, setClosedShown] = useState(false);
  const closedCount = data.parishes.filter(p => p.status === 'Closed').length;
  const parishes = data.parishes.filter(p => (p.status === 'Closed') === closedShown);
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
  // the parish name first, several contact numbers, and a search to link it to an archdiocese (register-parish.jsx)
  const registerParish = () =>
    openRegisterParish({
      archdioceses: (operator
        ? archdioceses
        : archdioceses.filter(x => scopes.archdioceses.some(y => y.id === x.id))
      ).filter(x => x.verified),
      operator,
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
  // A super admin reads the version through the operator reads, which answer for every organization (owner, 2 December 2026:
  // the ordinary reads refused an archdiocese another account registered, or a suspended church, with "The requested resource is
  // unavailable"); anyone else through the ordinary reads.
  const versionOf = (org, kind) =>
    (kind === 'parish'
      ? operator || org.status === 'PendingVerification'
        ? A.inspectParishVerification(org.id)
        : A.getParish(org.id)
      : operator || !org.verified
        ? A.inspectArchdioceseVerification(org.id)
        : A.getArchdiocese(org.id)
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
    // a closed church does not hold its archdiocese (owner, 10 December 2026), as the API counts
    const churches =
      kind === 'archdiocese'
        ? data.parishes.filter(
            p =>
              p.status !== 'Closed' && (p.jurisdictionArchdioceseId === org.id || p.registeredArchdioceseId === org.id)
          ).length
        : 0;
    if (churches)
      return cannotDelete({
        name: org.name,
        reasons: [
          {
            title: L('Move its churches first', 'انقل كنائسها أولاً'),
            body: L(
              `${churches === 1 ? 'A church is' : churches + ' churches are'} under or billed to ${org.name}. Use “Move to another archdiocese” on ${churches === 1 ? 'it' : 'each'}, then delete.`,
              `${churches === 1 ? 'كنيسة تابعة' : churches + ' كنائس تابعة'} لـ${org.name} أو مفوترة عليها. استعمل «نقل إلى أبرشية أخرى» ثم احذف.`
            )
          }
        ]
      });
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
      fields: [{ name: 'reason', label: L('Reason (optional)', 'السبب (اختياري)'), type: 'textarea', required: false }],
      label: L('Delete', 'حذف'),
      saved: L('Deleted', 'حُذف'),
      confirm: () => ({
        question: L(
          `Are you sure you want to delete ${org.name}? This cannot be undone.`,
          `هل أنت متأكد أنك تريد حذف ${org.name}؟ لا يمكن التراجع عن ذلك.`
        ),
        yes: L('Yes, delete', 'نعم، احذف')
      }),
      save: async v =>
        (kind === 'parish' ? A.removeParish : A.removeArchdiocese)(org.id, await versionOf(org, kind), v.reason),
      done: async () => {
        await loadSession().catch(() => {}); // the church switcher forgets it
        bus.renderAll?.();
        reload();
      }
    });
  };
  /* Operating status (owner, 2 December 2026): each change with one sentence saying what it does, only the changes the church's
     current status allows, the reason optional, and "Are you sure…?" before saving. The version comes from the status read, which
     answers the bishop and a super admin (the ordinary parish read refused them: "The requested resource is unavailable"). */
  const changeStatus = p => {
    const choices = [
      [
        'suspend',
        L('Suspend', 'تعليق'),
        L(
          'Pauses the church for now: its office and members cannot use it, every record is kept, and it can be reinstated.',
          'يوقف الكنيسة مؤقتاً: لا يستطيع مكتبها وأعضاؤها استعمالها، وتُحفظ كل السجلات، ويمكن إعادة تفعيلها.'
        )
      ],
      [
        'reinstate',
        L('Reinstate', 'إعادة تفعيل'),
        L(
          'Ends a suspension: the church works again exactly as before.',
          'ينهي التعليق: تعود الكنيسة إلى العمل تماماً كما كانت.'
        )
      ],
      [
        'close',
        L('Close', 'إقفال'),
        L(
          'Closes the church for good: nobody can use it any more and this cannot be undone here; its records are kept.',
          'يقفل الكنيسة نهائياً: لا يستطيع أحد استعمالها بعد الآن ولا يمكن التراجع عن ذلك هنا؛ وتُحفظ سجلاتها.'
        )
      ]
    ].filter(([action]) =>
      p.status === 'Suspended' ? action !== 'suspend' : p.status === 'Verified' ? action !== 'reinstate' : false
    );
    if (!choices.length)
      return toast(
        L('No change available', 'لا تغيير متاح'),
        p.status === 'Closed'
          ? L('This church is closed.', 'هذه الكنيسة مقفلة.')
          : L('Verify the church first.', 'وثّق الكنيسة أولاً.'),
        'warning'
      );
    const question = {
      suspend: [
        L('Are you sure you want to suspend this church?', 'هل أنت متأكد أنك تريد تعليق هذه الكنيسة؟'),
        L('Yes, suspend', 'نعم، علّق')
      ],
      reinstate: [
        L('Are you sure you want to reinstate this church?', 'هل أنت متأكد أنك تريد إعادة تفعيل هذه الكنيسة؟'),
        L('Yes, reinstate', 'نعم، أعد التفعيل')
      ],
      close: [
        L('Are you sure you want to close this church for good?', 'هل أنت متأكد أنك تريد إقفال هذه الكنيسة نهائياً؟'),
        L('Yes, close', 'نعم، أقفل')
      ]
    };
    openForm({
      title: L('Operating status', 'الحالة التشغيلية') + ' · ' + p.name,
      fields: [
        { name: 'action', label: L('Change', 'التغيير'), type: 'choice', options: choices },
        { name: 'reason', label: L('Reason (optional)', 'السبب (اختياري)'), type: 'textarea', required: false }
      ],
      label: L('Save', 'حفظ'),
      confirm: v => (question[v.action] ? { question: question[v.action][0], yes: question[v.action][1] } : null),
      save: async v => A.changeParishStatus(p.id, (await A.parishStatus(p.id)).version, v.action, v.reason),
      done: reload
    });
  };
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
      fields: [
        scopes.operator || p.jurisdictionArchdioceseId
          ? {
              name: 'accountId',
              type: 'node',
              node: (
                <AccountSearch
                  archdioceseId={scopes.operator ? '' : p.jurisdictionArchdioceseId}
                  label={L('The priest', 'الكاهن')}
                />
              )
            }
          : { name: 'account', label: L("Priest's username or email", 'اسم مستخدم الكاهن أو بريده') }
      ],
      save: async v => {
        const who = v.account ? { account: v.account.trim() } : { accountId: pickedAccount(v) };
        return A.handOverControl(p.id, (await A.getParish(p.id)).version, who);
      },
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
  /* every other action of a parish, behind one ⋯ button (owner, 29 November 2026: "reduce buttons but not the actions"); "Finish set-up"
     is the button beside it, not repeated here (owner, 2 December 2026) */
  const parishMenu = (e, p) =>
    openMenu(
      e.currentTarget,
      [
        ...(operator && p.status === 'PendingVerification'
          ? [{ label: L('Verify', 'توثيق'), icon: 'check', fn: () => verify(p, 'parish') }]
          : []),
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
            { label: L('Verified', 'التوثيق'), cls: 'shrink' },
            { label: L('Churches', 'الكنائس'), cls: 'num shrink' },
            { label: '', cls: 'shrink' }
          ]}
          rows={archdioceses.map(a => ({
            key: a.id,
            cells: [
              <span data-archdiocese={a.id}>
                <b>{a.name}</b>
                <small className="dim u-block">{a.locality}</small>
              </span>,
              <VerifiedPill verified={a.verified} />,
              <span className="num">{data.parishes.filter(p => p.jurisdictionArchdioceseId === a.id).length}</span>,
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
      <Section
        title={closedShown ? L('Closed parishes', 'الرعايا المغلقة') : L('Parishes', 'الرعايا')}
        actions={
          closedCount || closedShown ? (
            <div className="seg" role="group" aria-label={L('Show', 'إظهار')}>
              {[
                [false, L('Open', 'المفتوحة'), data.parishes.length - closedCount],
                [true, L('Closed', 'المغلقة'), closedCount]
              ].map(([closed, label, n]) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={closedShown === closed}
                  data-parishes-closed={closed ? '' : undefined}
                  onClick={() => setClosedShown(closed)}
                >
                  {label}
                  <span className="badge">{n}</span>
                </button>
              ))}
            </div>
          ) : null
        }
      >
        <Table
          id="org-parishes"
          empty={
            closedShown
              ? L('No church is closed.', 'لا كنيسة مغلقة.')
              : L(
                  'No parish in reach. Register one, or open a parish by its reference.',
                  'لا رعية في النطاق. سجّل رعية أو افتح رعية بمرجعها.'
                )
          }
          cols={[
            { label: L('Church', 'الكنيسة') },
            { label: L('Archdiocese', 'الأبرشية') },
            { label: L('Verified', 'التوثيق'), cls: 'shrink' },
            { label: L('Status', 'الحالة'), cls: 'shrink' },
            ...(operator ? [{ label: L('Follow-up', 'المتابعة'), cls: 'shrink' }] : []),
            { label: L('Setup', 'الإعداد'), cls: 'shrink' },
            { label: '', cls: 'shrink' }
          ]}
          rows={parishes.map(p => ({
            key: p.id,
            cells: [
              <span data-parish={p.id}>
                <b>{p.name}</b>
                <small className="dim u-block">{[p.locality, p.contact].filter(Boolean).join(' · ')}</small>
              </span>,
              <Placement
                p={p}
                archName={archName}
                onDecide={(waiting, accept) => decidePlacement(p, waiting, accept)}
                onBilling={(request, accept) => decideBilling(p, request, accept)}
              />,
              <VerifiedPill verified={p.status !== 'PendingVerification'} />,
              <StatusPill status={p.status} />,
              ...(operator ? [<FollowUpCell p={p} crm={data.crm?.get(p.id)} done={reload} />] : []),
              <SetupCell p={p} onOpen={state => setupDrawer(p, { location, handControl, place }, state)} />,
              <span className="row org-actions">
                {operator && p.status === 'PendingVerification' ? (
                  <button className="btn btn-primary btn-dense" data-verify={p.id} onClick={() => verify(p, 'parish')}>
                    {L('Verify', 'توثيق')}
                  </button>
                ) : (
                  <button className="btn btn-secondary btn-dense" data-setup={p.id} onClick={() => openSetup(p)}>
                    {L('Finish set-up', 'إكمال الإعداد')}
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

/* Registration (owner, 28 November 2026; order and headers 2 December 2026): every way to add someone or something, one small
   section each, in this order: a super admin, an archdiocese and a parish, a bishop, archdiocese staff, a priest, a parish
   administrator or office helper, and a person. Registering opens its form here; a section whose action lives on another tab links
   to that tab; a person is added from the People page of the parish picked by typing its name. */
function Registration({ data, registerArchdiocese, registerParish }) {
  const operator = data.scopes.operator;
  const [parish, setParish] = useState('');
  const Part = ({ title, body, children, ...rest }) => (
    <section className="reg-part" {...rest}>
      <h3 className="reg-h">{title}</h3>
      <p className="help">{body}</p>
      <div className="reg-acts">{children}</div>
    </section>
  );
  const elsewhere = (href, label, tab) => (
    <a className="btn btn-secondary" href={href}>
      {label} <small className="dim">· {tab}</small>
    </a>
  );
  const appointments = L('Appointments', 'التعيينات');
  return (
    <div className="reg-list" data-registration="">
      {operator ? (
        <Part
          title={L('Super admin', 'مشرف عام')}
          body={L('Someone who can do anything, like Georges and Colin.', 'شخص يستطيع فعل أي شيء، مثل جورج وكولين.')}
          data-reg="superadmin"
        >
          {elsewhere(
            '#/workspace/platform',
            L('Make someone a super admin', 'تعيين مشرف عام'),
            L('Platform', 'المنصة')
          )}
        </Part>
      ) : null}
      <Part
        title={L('Archdiocese and parish', 'أبرشية ورعية')}
        body={L(
          'Register an archdiocese (a super admin verifies it), or a parish: linked to its archdiocese it is verified at once.',
          'سجّل أبرشية (يوثّقها مشرف عام)، أو رعية: إذا رُبطت بأبرشيتها تُوثَّق فوراً.'
        )}
        data-reg="organizations"
      >
        {operator ? (
          <button className="btn btn-secondary" data-new-archdiocese="" onClick={registerArchdiocese}>
            {L('Register an archdiocese', 'تسجيل أبرشية')}
          </button>
        ) : null}
        <button className="btn btn-primary" data-new-parish="" onClick={registerParish}>
          {L('Register a parish', 'تسجيل رعية')}
        </button>
      </Part>
      {operator ? (
        <Part
          title={L('Bishop', 'مطران')}
          body={L('Propose the bishop of an archdiocese; the nominee accepts.', 'اقترح مطران أبرشية؛ يقبل المرشّح.')}
          data-reg="bishop"
        >
          {elsewhere('#/workspace/appointments', L('Appoint a bishop', 'تعيين مطران'), appointments)}
        </Part>
      ) : null}
      <Part
        title={L('Archdiocese staff', 'موظفو الأبرشية')}
        body={L(
          'Appoint an archdiocese administrator who works for the bishop.',
          'عيّن مشرفاً في الأبرشية يعمل مع المطران.'
        )}
        data-reg="staff"
      >
        {elsewhere('#/workspace/appointments', L('Appoint archdiocese staff', 'تعيين موظف أبرشية'), appointments)}
      </Part>
      <Part
        title={L('Priest', 'كاهن')}
        body={L(
          'Appoint the priest of a parish; then hand him control of it from its Finish set-up.',
          'عيّن كاهن رعية؛ ثم سلّمه إدارتها من «إكمال الإعداد».'
        )}
        data-reg="priest"
      >
        {elsewhere('#/workspace/appointments', L('Appoint a priest', 'تعيين كاهن'), appointments)}
      </Part>
      <Part
        title={L('Parish administrator or office helper', 'مشرف رعية أو مساعد في المكتب')}
        body={L(
          'Give someone office access in a parish: administrator, secretary, treasurer, with the permissions you tick.',
          'امنح أحداً صلاحية في مكتب رعية: مشرف، أمين سر، أمين صندوق، بالصلاحيات التي تختارها.'
        )}
        data-reg="access"
      >
        {elsewhere(
          '#/workspace/appointments',
          L('Give office access', 'منح صلاحية مكتب'),
          L('Appointments', 'التعيينات')
        )}
      </Part>
      {data.parishes.length ? (
        <Part
          title={L('A person', 'شخص')}
          body={L(
            "Add someone to a parish's register: type the parish's name and pick it. A person in no parish yet is added when they register or follow one.",
            'أضف أحداً إلى سجل رعية: اكتب اسم الرعية واخترها. الشخص الذي لا ينتمي إلى رعية بعد يُضاف عندما يسجّل أو يتابع رعية.'
          )}
          data-reg="person"
        >
          <SearchPick
            label={L('Type the parish name', 'اكتب اسم الرعية')}
            items={data.parishes.map(p => ({ id: p.id, name: p.name, sub: p.locality }))}
            onPick={setParish}
          />
          {parish ? (
            <a className="btn btn-secondary" data-add-person="" href={`?parish=${encodeURIComponent(parish)}#/people`}>
              {L('Add a person there', 'إضافة شخص فيها')}
            </a>
          ) : null}
        </Part>
      ) : null}
    </div>
  );
}

/* The public homepage, on its own tab: the editor with a live sketch of the page (homepage-editor.jsx). */
function Homepage() {
  return <HomepageWorkspace />;
}

const TABS = operator => [
  ['', 'Organizations', 'المؤسسات'],
  ['register', 'Registration', 'التسجيل'],
  ...(operator
    ? [
        ['analytics', 'Analytics', 'التحليلات'],
        ['homepage', 'Homepage', 'الصفحة الرئيسية']
      ]
    : []),
  ['appointments', 'Appointments', 'التعيينات'],
  ['access', 'Billing', 'الفوترة'],
  ...(operator ? [['platform', 'Platform', 'المنصة']] : [])
];

export function WorkspacePage({ params: [tab = '', sub = ''] = [] }) {
  if (S.route === 'assignments') tab = 'appointments';
  // "followup" was a tab of its own until 2 December 2026; it is now the Follow-up column of Organizations
  tab = ['register', 'analytics', 'homepage', 'appointments', 'access', 'platform'].includes(tab) ? tab : '';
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
            <Platform data={orgs.data} />
          ) : tab === 'register' ? (
            <Organizations data={orgs.data} reload={orgs.reload} mode="register" />
          ) : tab === 'analytics' && orgs.data.scopes.operator ? (
            <PlatformOverview />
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
