/* Sacrament preparation and the parish's requests list: what each request needs next, preparation
   progress (with each case's checklist count), anniversaries and the register export; the priest's settings
   (preparation requirement lists, his signature image) open from the preparation tab. */
import { Select } from '../../ui/components.jsx';
import { t, isAr, fmtDate, matches } from '../../../lib/i18n.js';
import { bus, S, save, is } from '../../model/store.js';
import { openRequirementLists, openSignatureImage } from './sacrament-settings.jsx';
import { session, newOperationId } from '../../model/api.js';
import { paint } from '../../ui/html.js';
import { PeopleSearch, selectedIds } from '../../shared/people-search.jsx';
import {
  Icon,
  PageHead,
  Panel,
  Who,
  Status,
  statusLabel,
  Pill,
  Table,
  Empty,
  openDrawer,
  openModal,
  closeOverlays,
  toast,
  Stat,
  TabBar
} from '../../ui/ui.jsx';
import * as C from '../../ui/components.jsx';
import { download } from '../../shell/actions.jsx';
import { need, needAll } from '../../shared/dialogs.jsx';
import * as API from '../../model/modules/sacraments.js';
import { fileName } from '../../shared/print.js';
import {
  SACRAMENTS,
  anniversaryItems,
  PARISH,
  PEOPLE,
  person,
  RESERVATIONS,
  SERVICE_REQUESTS,
  PORTAL_REQUESTS,
  REQUEST_HISTORY,
  REGISTRATIONS,
  venue
} from '../../model/data.js';
import { onlineItems, onlineMark, sharedNote } from './online-requests.jsx';
import { occasionText } from '../../model/sacrament-requests.js';
import {
  KIND,
  celebrationText,
  eligibleSources,
  kindLabel,
  nameIn,
  nextStep,
  official,
  sourceFor,
  timeSelect,
  today
} from './records-shared.jsx';

const L = (en, ar) => t(en, ar);

/* Candidates for a group request, from the people the office already sees, twenty at a time. */
async function searchCandidates(q, cursor) {
  const hits = PEOPLE.filter(p => matches(`${p.lat} ${p.ar}`, q));
  const start = Number(cursor || 0);
  return {
    items: hits
      .slice(start, start + 20)
      .map(p => ({
        id: p.id,
        name: isAr() ? p.ar : p.lat,
        alt: p.ar && p.ar !== p.lat ? (isAr() ? p.lat : p.ar) : '',
        note: p.born || ''
      })),
    next: start + 20 < hits.length ? String(start + 20) : null
  };
}

const BATCH_ERRORS = {
  invalid_sacrament_state: [
    'Already has an open or registered request for this sacrament.',
    'لديه طلب مفتوح أو مسجَّل لهذا السرّ.'
  ],
  resource_not_found: ['Not an active person of this parish.', 'ليس شخصاً فاعلاً في هذه الرعية.']
};

/* A group request that did not open a case for everyone: who got one and why the others did not. The form
   then only closes, so the same request is not sent again by mistake. */
function showBatchResults(el, result) {
  const box = el.querySelector('#srq-results');
  box.hidden = false;
  paint(
    box,
    <C.InlineAlert
      tone="warning"
      title={L(
        `${result.createdCount} requests opened, ${result.failedCount} not opened`,
        `فُتح ${result.createdCount} طلباً، ولم يُفتح ${result.failedCount}`
      )}
      body={
        <ul className="stack" style={{ gap: '4px', margin: '8px 0 0', paddingInlineStart: '18px' }}>
          {result.items.map(item => {
            const p = person(item.subjectPersonId);
            return (
              <li key={item.subjectPersonId} data-batch-result={item.created ? 'created' : 'failed'}>
                <b>{(isAr() ? p?.ar : p?.lat) || item.subjectPersonId}</b> —{' '}
                {item.created
                  ? L('request opened', 'فُتح الطلب')
                  : L(...(BATCH_ERRORS[item.errorCode] || [item.message || 'Not opened.', item.message || 'لم يُفتح.']))}
              </li>
            );
          })}
        </ul>
      }
    />
  );
  el.querySelector('#srq_save').hidden = true;
  const cancel = el.querySelector('#srq_cancel');
  if (cancel) cancel.textContent = L('Close', 'إغلاق');
}

/* Official entries are reached from the person's record and from Requests; there is no separate register page. */
const STABS = () => [
  ['', 'Preparation', 'التحضير'],
  ['anniversaries', 'Anniversaries', 'الذكريات', anniversaryItems().length]
];

/* The approved register as a spreadsheet: one row per official entry, both names, Western digits. */
function exportRegister() {
  const cell = v => (/[",\n]/.test(String(v ?? '')) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ''));
  const head = [
    'Register entry',
    'Sacrament',
    'Name',
    'Arabic name',
    'Date',
    'Celebrant',
    'Celebrant (Arabic)',
    'Book',
    'Page',
    'Godparents / witnesses',
    'Godparents / witnesses (Arabic)',
    'Status'
  ];
  const rows = SACRAMENTS.filter(official).map(s => {
    const p = person(s.person);
    return [
      s.reg,
      KIND[s.kind]?.[0] || s.kind,
      p?.lat,
      p?.ar,
      String(s.date || '').slice(0, 10),
      s.celebrantName || '',
      s.celebrantNameAr || '',
      s.book,
      s.page,
      s.godparents,
      s.godparentsAr,
      s.status
    ];
  });
  download(
    `register-${fileName(PARISH.name)}-${today()}.csv`,
    [head, ...rows].map(r => r.map(cell).join(',')).join('\n')
  );
  toast(
    L('Register exported', 'صُدّر السجل'),
    L(`${rows.length} approved entries`, `${rows.length} قيود معتمدة`),
    'success'
  );
}

/* below: anything drawn under the page heading (the Requests page's other queues). */
export function sacraments(tab = '', below = null) {
  if (['preparation', 'corrections', 'registers'].includes(tab)) tab = '';
  const head = (
    <>
      <PageHead
        crumbs={[
          { label: L('Records', 'السجلات') },
          { label: tab === 'requests' ? L('Requests', 'الطلبات') : L('Sacraments', 'الأسرار') }
        ]}
        title={
          tab === 'requests'
            ? L('Parish requests', 'طلبات الرعية')
            : tab === 'anniversaries'
              ? L('Sacrament anniversaries', 'ذكريات الأسرار')
              : L('Sacrament preparation', 'التحضير للأسرار')
        }
        sub={
          tab === 'requests'
            ? L(
                'Everything waiting on the parish office or the priest — certificates, sacraments, room bookings, services and portal requests — and what is already done.',
                'كل ما ينتظر مكتب الرعية أو الكاهن — الشهادات والأسرار وحجوزات القاعات والخدم وطلبات البوابة — وما أُنجز.'
              )
            : tab === 'anniversaries'
              ? L(
                  'Baptism, chrismation, first Communion and marriage anniversaries, taken from approved entries.',
                  'ذكريات المعمودية والميرون والمناولة الأولى والإكليل، مأخوذة من القيود المعتمدة.'
                )
              : L(
                  'Accepted sacrament requests: set the celebration date and work through what each sacrament needs beforehand.',
                  'طلبات الأسرار المقبولة: حدّد موعد الاحتفال وأنجز ما يحتاج إليه كل سرّ مسبقاً.'
                )
        }
        actions={
          tab === 'requests' ? (
            <>
              <button className="btn btn-secondary" id="newcertreq">
                <Icon name="plus" size={17} />
                {L('Certificate request', 'طلب شهادة')}
              </button>
              <button className="btn btn-primary" id="newsacreq">
                <Icon name="plus" size={17} />
                {L('Sacrament request', 'طلب سرّ')}
              </button>
            </>
          ) : (
            <button className="btn btn-secondary" id="sacexport">
              <Icon name="export" size={17} />
              {L('Export register (CSV)', 'تصدير السجل (CSV)')}
            </button>
          )
        }
      />
      {tab === 'requests' ? '' : <TabBar base="sacraments" items={STABS()} active={tab} />}
      {below}
    </>
  );
  if (tab === 'requests') {
    const items = [
      ...onlineItems(),
      ...SACRAMENTS.filter(s => s.kind === 'certificate').map(s => ({
        category: 'certificate',
        mark: onlineMark(s),
        title: `${kindLabel(s.kind)} · ${s.reg}`,
        who: person(s.person),
        state: s.status,
        waitingSource: s.apiStatus === 'WaitingForSource',
        open: !['issued', 'rejected', 'cancelled', 'withdrawn'].includes(s.status),
        date: s.date,
        priority: s.priority || '',
        owner: nextStep(s)[1],
        next: nextStep(s)[0],
        href: `#/certificate/${s.id}`,
        ref: s.reg
      })),
      ...SACRAMENTS.filter(
        s =>
          s.kind !== 'certificate' &&
          (['requested', 'office-reviewed', 'awaiting-signature', 'rejected', 'cancelled'].includes(s.status) ||
            s.requestApprovedAt)
      ).map(s => ({
        category: 'sacrament',
        mark: onlineMark(s),
        title: `${kindLabel(s.kind)} · ${s.requestReference || s.reg}`,
        who: person(s.person),
        state:
          s.requestApprovedAt && !['awaiting-signature', 'rejected', 'cancelled'].includes(s.status)
            ? 'approved'
            : s.status,
        open: ['requested', 'office-reviewed', 'awaiting-signature'].includes(s.status),
        date: s.requestedAt || s.date,
        priority: '',
        owner: nextStep(s)[1],
        next:
          s.requestApprovedAt && !['awaiting-signature', 'rejected', 'cancelled'].includes(s.status)
            ? s.status === 'registered'
              ? L('Official record available', 'القيد الرسمي متاح')
              : L('Continue in Preparation', 'تابع التحضير')
            : nextStep(s)[0],
        href: `#/certificate/${s.id}`,
        ref: s.requestReference || s.reg
      })),
      ...RESERVATIONS.map(r => ({
        category: 'facility',
        mark: onlineMark(r),
        title: r.memberRequestId
          ? `${occasionText(r.title)} · ${L(venue(r.venue)?.name || '', venue(r.venue)?.ar || '')}`
          : L(r.title, r.titleAr),
        who: person(r.by),
        state: r.status,
        open: r.status === 'pending',
        date: r.date || r.at,
        priority: r.priority || '',
        owner: r.stage === 'priest' ? L('Priest', 'الكاهن') : L('Parish office', 'مكتب الرعية'),
        next:
          r.status === 'pending'
            ? r.stage === 'priest'
              ? L('Confirm or refuse the booking', 'تأكيد الحجز أو رفضه')
              : L('Review reservation', 'مراجعة الحجز')
            : L('Completed', 'مكتمل'),
        href: `#/reservations/${r.id}`,
        ref: r.ref || r.id
      })),
      ...SERVICE_REQUESTS.map(r => ({
        category: 'service',
        title: `${L(r.kind, r.kindAr)} · ${fmtDate(r.date)}`,
        who: person(r.by),
        state: r.status,
        open: !['celebrated', 'rejected'].includes(r.status),
        date: r.date,
        priority: r.priority || '',
        owner: L('Priest or service team', 'الكاهن أو فريق الخدمة'),
        next:
          r.prep === 'documents missing'
            ? L('Collect missing documents', 'استكمال المستندات الناقصة')
            : L('Review service request', 'مراجعة طلب الخدمة'),
        href: '#/services/requests/' + encodeURIComponent(r.id),
        ref: r.ref || r.id
      })),
      ...PORTAL_REQUESTS.map(r => ({
        category: 'portal',
        portalId: r.id,
        title: L(r.what, r.whatAr),
        who: person(r.by),
        state: 'pending',
        open: true,
        date: r.at,
        priority: r.priority || '',
        owner: L('Parish office', 'مكتب الرعية'),
        next: L('Accept or decline', 'قبول أو رفض'),
        href: '#/requests',
        ref: r.ref || ''
      })),
      ...REQUEST_HISTORY.map(r => ({
        category: 'portal',
        historyId: r.id,
        title: L(r.title, r.titleAr),
        who: person(r.by),
        state: r.status,
        open: false,
        date: r.at,
        priority: '',
        owner: L('Parish office', 'مكتب الرعية'),
        next: L('Completed', 'مكتمل'),
        href: '#/requests',
        ref: r.ref || ''
      })),
      ...REGISTRATIONS.filter(r => r.waiting > 0).map(r => ({
        category: 'registration',
        title: `${L(r.event, r.eventAr)} · ${r.waiting} ${L('on waitlist', 'على لائحة الانتظار')}`,
        who: null,
        state: 'pending',
        open: true,
        date: r.date,
        priority: '',
        owner: L('Registration team', 'فريق التسجيل'),
        next: L('Review waitlist', 'مراجعة لائحة الانتظار'),
        href: '#/registrations',
        ref: ''
      }))
    ];
    const f = S.ui.requestFilter === 'open' ? 'action' : S.ui.requestFilter || 'all',
      cat = S.ui.requestCategory || '',
      owner = S.ui.requestOwner || '',
      date = S.ui.requestDate || '',
      priority = S.ui.requestPriority || '',
      state = S.ui.requestStatus || '';
    const needsAction = x => x.open && !x.waitingSource;
    const shown = items.filter(
      x =>
        (f === 'all' ||
          (f === 'action' && needsAction(x)) ||
          (f === 'waiting' && x.open && !needsAction(x)) ||
          (f === 'completed' && !x.open)) &&
        (!cat || x.category === cat) &&
        (!state || x.state === state) &&
        (!owner || x.owner === owner) &&
        (!date || String(x.date || '').slice(0, 10) >= date) &&
        (!priority || x.priority === priority)
    );
    const categories = [
      ['online', 'Online requests', 'الطلبات الإلكترونية'],
      ['certificate', 'Certificates', 'الشهادات'],
      ['sacrament', 'Sacrament requests', 'طلبات الأسرار'],
      ['facility', 'Facilities', 'المرافق'],
      ['service', 'Services', 'الخدمات'],
      ['portal', 'Portal', 'البوابة'],
      ['registration', 'Registrations', 'التسجيل']
    ].filter(([k]) => items.some(x => x.category === k));
    return (
      <>
        {head}
        <div className="tabbody">
          {/* the counts sit on the filters themselves (owner, 28 November 2026: no board above, All first) */}
          <div className="toolbar" style={{ marginBottom: '10px', flexWrap: 'wrap' }}>
            <span className="seg seg-counts" role="group" aria-label={L('Show', 'عرض')}>
              {[
                ['all', 'All', 'الكل', items.length],
                [
                  'action',
                  'Needs action',
                  'تحتاج إجراءً',
                  items.filter(needsAction).length,
                  L('a decision or a step from the office or the priest', 'قرار أو خطوة من المكتب أو الكاهن')
                ],
                [
                  'waiting',
                  'Waiting',
                  'بانتظار',
                  items.filter(x => x.open && !needsAction(x)).length,
                  L('on a date, a document or another record', 'على موعد أو مستند أو قيد آخر')
                ],
                [
                  'completed',
                  'Completed',
                  'مكتملة',
                  items.filter(x => !x.open).length,
                  L('approved, issued, declined or cancelled', 'معتمدة أو صادرة أو مرفوضة أو ملغاة')
                ]
              ].map(([v, en, ar, n, tip], i) => (
                <button key={i} aria-pressed={f === v} data-act={`request-filter:${v}`} title={tip}>
                  {L(en, ar)} <span className="seg-n">{n}</span>
                </button>
              ))}
            </span>{' '}
            <div className="grow" style={{ minWidth: '190px', maxWidth: '290px' }}>
              <C.SearchClear ph={L('Name or reference', 'الاسم أو المرجع')} id="requestsearch" data-find="" />
            </div>{' '}
            <Select
              defaultValue={cat}
              id="reqcategory"
              aria-label={L('Request category', 'فئة الطلب')}
              style={{ width: 'auto' }}
            >
              <option value="">{L('All categories', 'كل الفئات')}</option>
              {categories.map(([v, en, ar], i) => (
                <option key={i} value={v}>
                  {L(en, ar)}
                </option>
              ))}
            </Select>{' '}
            <Select
              defaultValue={state}
              id="reqstatus"
              aria-label={L('Request status', 'حالة الطلب')}
              style={{ width: 'auto' }}
            >
              <option value="">{L('Any status', 'كل الحالات')}</option>
              {[...new Set(items.map(x => x.state))].sort().map((v, i) => (
                <option key={i} value={v}>
                  {statusLabel(v)}
                </option>
              ))}
            </Select>{' '}
            <Select
              defaultValue={owner}
              id="reqowner"
              aria-label={L('Responsible role', 'الدور المسؤول')}
              style={{ width: 'auto' }}
            >
              <option value="">{L('All responsible roles', 'كل المسؤولين')}</option>
              {[...new Set(items.map(x => x.owner).filter(Boolean))].map((v, i) => (
                <option key={i} value={v}>
                  {v}
                </option>
              ))}
            </Select>
          </div>{' '}
          <div className="toolbar" style={{ marginBottom: '14px', flexWrap: 'wrap' }}>
            <label className="t-caption dim" htmlFor="reqdate">
              {L('Date since', 'التاريخ منذ')}
            </label>
            <input className="input" id="reqdate" type="date" defaultValue={date} style={{ width: 'auto' }} />
            {items.some(x => x.priority) ? (
              <Select
                defaultValue={priority}
                id="reqpriority"
                aria-label={L('Priority', 'الأولوية')}
                style={{ width: 'auto' }}
              >
                <option value="">{L('Any priority', 'أي أولوية')}</option>
                {[...new Set(items.map(x => x.priority).filter(Boolean))].map((v, i) => (
                  <option key={i} value={v}>
                    {v}
                  </option>
                ))}
              </Select>
            ) : (
              ''
            )}
            <span className="t-caption dim">
              {shown.length} {L('shown', 'معروض')}
            </span>
            {cat || state || owner || date || priority ? (
              <button className="btn btn-ghost btn-dense" id="reqclear">
                {L('Clear filters', 'مسح المرشّحات')}
              </button>
            ) : (
              ''
            )}
          </div>{' '}
          <Table
            cols={[
              { label: L('Type / reference', 'النوع / المرجع') },
              { label: L('Person / subject', 'الشخص / الموضوع') },
              { label: L('Submitted / date', 'التقديم / التاريخ'), cls: 'hide-md' },
              { label: L('Status', 'الحالة') },
              { label: L('Next action', 'الخطوة التالية') },
              { label: L('Responsible', 'المسؤول'), cls: 'hide-md' },
              { label: '', cls: 'shrink' }
            ]}
            rows={shown.map(x => ({
              attrs: 'data-find-item',
              cells: [
                <>
                  <b>{x.title}</b>
                  {x.online ? (
                    <span className="or-mark">
                      <Icon name="globe" size={12} />
                      {L('Online', 'إلكتروني')}
                    </span>
                  ) : (
                    x.mark || ''
                  )}
                  {x.ref ? (
                    <small className="t-caption dim mono" style={{ display: 'block' }} dir="ltr">
                      {x.ref}
                    </small>
                  ) : (
                    ''
                  )}
                </>,
                x.who ? <Who p={x.who} /> : '—',
                fmtDate(x.date || ''),
                x.waitingSource ? (
                  <Pill label={L('Waiting for official entry', 'بانتظار قيد رسمي')} tone="warning" />
                ) : x.state === 'draft' && x.category === 'certificate' ? (
                  <Pill label={L('Request received', 'استُلم الطلب')} tone="info" />
                ) : x.state === 'legacy' ? (
                  <Pill label={L('Needs linked record', 'يحتاج قيداً مرتبطاً')} tone="warning" />
                ) : (
                  <Status k={x.state} />
                ),
                <b>{x.next}</b>,
                x.owner,
                <span className="row" style={{ gap: '6px' }}>
                  {x.portalId ? (
                    <button className="btn btn-secondary btn-dense" data-act={`portal-compare:${x.portalId}`}>
                      {L('Review', 'مراجعة')}
                    </button>
                  ) : x.historyId ? (
                    <button className="btn btn-secondary btn-dense" data-request-history={x.historyId}>
                      {L('View', 'عرض')}
                    </button>
                  ) : x.state === 'legacy' ? (
                    <span className="t-caption dim">{L('Legacy record', 'قيد قديم')}</span>
                  ) : (
                    <a className="btn btn-secondary btn-dense" href={x.href}>
                      {L('View', 'عرض')}
                    </a>
                  )}
                </span>
              ]
            }))}
            empty={
              <Empty
                glyph="check"
                title={L('No requests match', 'لا طلبات مطابقة')}
                body={L('Clear a filter or create a request.', 'امسح مرشّحاً أو أنشئ طلباً.')}
              />
            }
          />{' '}
          <div className="find-empty" hidden>
            <Empty
              glyph="search"
              title={L('No matching request', 'لا طلب مطابق')}
              body={L('Try a parishioner name or reference number.', 'جرّب اسم الشخص أو رقم المرجع.')}
            />
          </div>
        </div>
      </>
    );
  }
  if (tab === 'anniversaries') {
    const key = `pl-anniversaries-${session.user?.id || 'user'}`;
    let layout = S.ui.anniversaryLayoutUser === session.user?.id ? S.ui.anniversaryLayout : null;
    if (!layout) {
      try {
        layout = localStorage.getItem(key);
      } catch {
        /* storage blocked (private mode): the default layout is used */
      }
    }
    layout = layout === 'grouped' ? 'grouped' : 'combined';
    const items = anniversaryItems().map((a, index) => ({ ...a, index }));
    const renderTable = rows => (
      <Table
        cols={[
          { label: L('Person or couple', 'الشخص أو الزوجان') },
          { label: L('Sacrament', 'السرّ') },
          { label: L('Years', 'السنوات'), cls: 'num' },
          { label: L('Date', 'التاريخ') },
          { label: '', cls: 'shrink' }
        ]}
        rows={rows.map(a => ({
          cells: [
            <b>{isAr() ? a.ar : a.couple}</b>,
            <span>{kindLabel(a.kind)}</span>,
            <span className="num">{a.years}</span>,
            <span className="mono dim">{fmtDate(a.on)}</span>,
            <button className="btn btn-secondary btn-dense" data-act={`greet:${a.index}`}>
              <Icon name="msg" size={15} />
              {L('Send greeting', 'إرسال تهنئة')}
            </button>
          ]
        }))}
        empty={
          <Empty
            glyph="sacr"
            title={L('No anniversaries', 'لا ذكريات')}
            body={L('Anniversaries appear when register entries are available.', 'تظهر الذكريات عند توفّر قيود السجل.')}
          />
        }
      />
    );
    return (
      <>
        {head}
        <div className="tabbody">
          <div className="toolbar anniversary-toolbar">
            <span className="t-ui">{L('Display anniversaries', 'عرض الذكريات')}</span>
            <div className="seg" role="group" aria-label={L('Anniversary layout', 'طريقة عرض الذكريات')}>
              <button data-anniversary-layout="combined" aria-pressed={layout === 'combined'}>
                {L('Combined table', 'جدول موحّد')}
              </button>
              <button data-anniversary-layout="grouped" aria-pressed={layout === 'grouped'}>
                {L('By sacrament', 'بحسب السرّ')}
              </button>
            </div>
          </div>{' '}
          {layout === 'combined' || !items.length
            ? renderTable(items)
            : [...new Set(items.map(a => a.kind))].map((kind, i) => (
                <Panel key={i} title={kindLabel(kind)} tight={true}>
                  {renderTable(items.filter(a => a.kind === kind))}
                </Panel>
              ))}{' '}
          <p className="t-caption dim" style={{ marginTop: '16px' }}>
            {L(
              'Baptism, chrismation, first Communion and marriage anniversaries come only from registered entries with a recorded celebration date, for the next 92 days. A person recorded as deceased gets none.',
              'تُؤخذ ذكريات المعمودية والميرون والمناولة الأولى والإكليل من القيود المسجَّلة التي لها تاريخ احتفال مدوَّن فقط، للأيام الـ92 القادمة. ولا ذكرى لمن سُجّل أنه متوفّى.'
            )}
          </p>
        </div>
      </>
    );
  }
  const entries = SACRAMENTS.filter(
    s => s.kind !== 'certificate' && ['preparing', 'scheduled', 'draft'].includes(s.status)
  );
  return (
    <>
      {head}
      <div className="tabbody">
        <C.InlineAlert
          tone="info"
          title={L('Preparation follows priest approval', 'يبدأ التحضير بعد موافقة الكاهن')}
          body={L(
            'Start with a sacrament request. The priest may accept it directly; then the parish office completes preparation before the celebration.',
            'ابدأ بطلب سرّ. يمكن للكاهن قبوله مباشرة، ثم يُكمل مكتب الرعية التحضير قبل الاحتفال.'
          )}
        />{' '}
        <div className="toolbar" style={{ margin: '16px 0' }}>
          <button className="btn btn-primary" id="newsacreq">
            <Icon name="plus" size={16} />
            {L('New sacrament request', 'طلب سرّ جديد')}
          </button>
          {is('priest', 'secretary') ? (
            <button className="btn btn-secondary" id="reqlists">
              {L('Preparation requirements', 'متطلبات التحضير')}
            </button>
          ) : (
            ''
          )}
          {is('priest') ? (
            <button className="btn btn-ghost" id="mysigimage">
              {L('My signature image', 'صورة توقيعي')}
            </button>
          ) : (
            ''
          )}
        </div>{' '}
        <Table
          cols={[
            { label: L('Person', 'الشخص') },
            { label: L('Sacrament', 'السرّ') },
            { label: L('Celebration date', 'تاريخ الاحتفال') },
            { label: L('Celebrant', 'المحتفل') },
            { label: L('Status', 'الحالة') },
            { label: '', cls: 'shrink' }
          ]}
          rows={entries.map(s => ({
            attrs: 'data-find-item',
            cells: [
              <Who p={person(s.person)} />,
              kindLabel(s.kind),
              s.date ? celebrationText(s) : L('Set date', 'حدّد التاريخ'),
              L(s.celebrantName || s.celebrantNameAr, s.celebrantNameAr || s.celebrantName) ||
                L('To be assigned', 'يُحدَّد لاحقاً'),
              <>
                <Status k={s.status} />
                {(s.requirements || []).length ? (
                  <small className="dim" style={{ display: 'block' }}>
                    {L('Checklist', 'اللائحة')} {s.requirements.filter(r => r.met).length}/{s.requirements.length}
                  </small>
                ) : (
                  ''
                )}
                {s.pendingAmendment ? (
                  <small className="dim" style={{ display: 'block' }}>
                    {L('Change awaiting the priest', 'تعديل بانتظار الكاهن')}
                  </small>
                ) : (
                  ''
                )}
              </>,
              <span className="row" style={{ gap: '6px' }}>
                <a className="btn btn-secondary btn-dense" href={`#/certificate/${s.id}`}>
                  {L('View', 'عرض')}
                </a>
                {s.status === 'draft' ? (
                  ''
                ) : (
                  <>
                    <button className="btn btn-secondary btn-dense" data-prep-edit={s.id}>
                      {L('Edit', 'تعديل')}
                    </button>
                    <button className="btn btn-ghost btn-dense" data-prep-cancel={s.id}>
                      {L('Cancel', 'إلغاء')}
                    </button>
                  </>
                )}
              </span>
            ]
          }))}
          empty={
            <Empty
              glyph="sacr"
              title={L('No active preparations', 'لا تحضيرات جارية')}
              body={L('Approved sacrament requests will appear here.', 'ستظهر هنا طلبات الأسرار المعتمدة.')}
            />
          }
        />{' '}
      </div>
    </>
  );
}

sacraments.mount = host => {
  host.querySelectorAll('[data-anniversary-layout]').forEach(button =>
    button.addEventListener('click', () => {
      S.ui.anniversaryLayout = button.dataset.anniversaryLayout;
      S.ui.anniversaryLayoutUser = session.user?.id;
      save(`pl-anniversaries-${session.user?.id || 'user'}`, S.ui.anniversaryLayout);
      bus.refresh();
    })
  );
  for (const [selector, key] of [
    ['#reqcategory', 'requestCategory'],
    ['#reqstatus', 'requestStatus'],
    ['#reqowner', 'requestOwner'],
    ['#reqdate', 'requestDate'],
    ['#reqpriority', 'requestPriority']
  ])
    host.querySelector(selector)?.addEventListener('change', e => {
      S.ui[key] = e.target.value;
      bus.refresh();
    });
  host.querySelector('#reqclear')?.addEventListener('click', () => {
    for (const key of ['requestCategory', 'requestStatus', 'requestOwner', 'requestDate', 'requestPriority'])
      S.ui[key] = '';
    bus.refresh();
  });
  host.querySelector('#sacexport')?.addEventListener('click', exportRegister);
  host.querySelector('#reqlists')?.addEventListener('click', openRequirementLists);
  host.querySelector('#mysigimage')?.addEventListener('click', openSignatureImage);
  host.querySelectorAll('[data-request-history]').forEach(button =>
    button.addEventListener('click', () => {
      const item = REQUEST_HISTORY.find(r => r.id === button.dataset.requestHistory);
      if (!item) return;
      openModal({
        title: L(item.title, item.titleAr),
        body: (
          <>
            <p>
              <Status k={item.status} /> · {fmtDate(item.at)}
            </p>
            <p>{nameIn(person(item.by))}</p>
          </>
        ),
        foot: (
          <button className="btn btn-secondary" data-close="">
            {L('Close', 'إغلاق')}
          </button>
        )
      });
    })
  );
  host.querySelector('#newcertreq')?.addEventListener('click', () => {
    const sources = eligibleSources();
    const selected = S.ui.newCertificateSource || '';
    S.ui.newCertificateSource = '';
    const initial = sources.find(s => s.id === selected) || null;
    openDrawer({
      title: L('New certificate request', 'طلب شهادة جديد'),
      sub: L(
        'Choose a person and the registered entry the certificate is taken from. Without a registered entry the request waits until one is linked.',
        'اختر الشخص والقيد المسجَّل الذي تؤخذ منه الشهادة. من دون قيد مسجَّل ينتظر الطلب حتى يُربط به قيد.'
      ),
      body: (
        <>
          <div className="formrow">
            <label className="label" htmlFor="req_person">
              {L('Parishioner', 'صاحب الطلب')}
              <span className="req">*</span>
            </label>
            <Select defaultValue={initial?.person} id="req_person">
              {PEOPLE.map((p, i) => (
                <option key={i} value={p.id}>
                  {isAr() ? p.ar : p.lat}
                </option>
              ))}
            </Select>
          </div>{' '}
          <div className="formrow">
            <label className="label" htmlFor="req_source">
              {L('Registered entry', 'القيد المسجَّل')}
            </label>
            <Select defaultValue={selected} id="req_source">
              <option value="">{L('No entry yet — request will wait', 'لا قيد بعد — الطلب سينتظر')}</option>
              {sources.map((s, i) => (
                <option key={i} value={s.id}>
                  {s.reg} · {nameIn(person(s.person))} · {kindLabel(s.kind)}
                </option>
              ))}
            </Select>
          </div>{' '}
          <div className="formrow" id="req_kind_row">
            <label className="label" htmlFor="req_kind">
              {L('Certificate of', 'شهادة')}
            </label>
            <Select id="req_kind">
              {Object.entries(KIND)
                .filter(([k]) => k !== 'certificate')
                .map(([k, v], i) => (
                  <option key={i} value={k}>
                    {L(v[0], v[1])}
                  </option>
                ))}
            </Select>
          </div>{' '}
          <div className="formgrid">
            <div className="formrow">
              <label className="label" htmlFor="req_language">
                {L('Language of the wording', 'لغة النص')}
              </label>
              <Select defaultValue={isAr() ? 'ar' : 'en'} id="req_language">
                <option value="en">English</option>
                <option value="fr">Français</option>
                <option value="ar">العربية</option>
              </Select>
            </div>
            <C.Field label={L('Copies', 'عدد النسخ')} id="req_quantity" type="number" value="1" />
          </div>{' '}
          <C.Field label={L('Purpose of request', 'غاية الطلب')} id="req_purpose" req={true} />
        </>
      ),
      foot: (
        <>
          <button className="btn btn-secondary" data-close="">
            {L('Cancel', 'إلغاء')}
          </button>
          <button className="btn btn-primary" id="req_save">
            {L('Create request', 'إنشاء الطلب')}
          </button>
        </>
      ),
      onMount(el) {
        const related = el.querySelector('#req_source'),
          personSelect = el.querySelector('#req_person'),
          kindRow = el.querySelector('#req_kind_row');
        const refresh = () => {
          const entry = SACRAMENTS.find(s => s.id === related.value);
          kindRow.hidden = !!entry;
          if (entry) el.querySelector('#req_kind').value = entry.kind;
        };
        related.addEventListener('change', () => {
          const entry = SACRAMENTS.find(s => s.id === related.value);
          if (entry) personSelect.value = entry.person;
          refresh();
        });
        personSelect.addEventListener('change', () => {
          const entry = SACRAMENTS.find(s => s.id === related.value);
          if (entry && entry.person !== personSelect.value) related.value = '';
          refresh();
        });
        refresh();
        el.querySelector('#req_save')?.addEventListener('click', async () => {
          if (!need(el, '#req_purpose', L('Enter the purpose', 'أدخل غاية الطلب'))) return;
          const saveButton = el.querySelector('#req_save');
          saveButton.disabled = true;
          const entry = SACRAMENTS.find(s => s.id === related.value);
          try {
            const created = await API.createCertificate({
              kind: entry ? entry.kind : el.querySelector('#req_kind').value,
              person: personSelect.value,
              sourceRecordId: entry?.id,
              language: el.querySelector('#req_language').value,
              quantity: Number(el.querySelector('#req_quantity').value) || 1,
              purpose: el.querySelector('#req_purpose').value.trim()
            });
            closeOverlays();
            location.hash = `#/certificate/${created.id}`;
            bus.refresh();
            toast(
              L('Request created', 'أُنشئ الطلب'),
              entry
                ? L('Prepare it and send it to the priest.', 'حضّرها وأرسلها إلى الكاهن.')
                : L('It waits for a registered entry to be linked.', 'ينتظر ربط قيد مسجَّل.'),
              'success'
            );
          } catch (e) {
            saveButton.disabled = false;
            toast(L('Could not create request', 'تعذّر إنشاء الطلب'), e.message, 'danger');
          }
        });
      }
    });
  });
  if (S.ui.newCertificateSource && host.querySelector('#newcertreq')) host.querySelector('#newcertreq').click();
  host.querySelector('#newsacreq')?.addEventListener('click', () =>
    openDrawer({
      title: L('New sacrament request', 'طلب سرّ جديد'),
      sub: L(
        'Record the family request. The secretary may review it, or the priest may decide directly. Preparation begins only after priest approval.',
        'سجّل طلب العائلة. يمكن للأمينة مراجعته، أو للكاهن اتخاذ القرار مباشرة. يبدأ التحضير فقط بعد موافقته.'
      ),
      body: (
        <>
          <div className="formrow">
            <label className="label" htmlFor="srq_kind">
              {L('Sacrament', 'السرّ')}
            </label>
            <Select id="srq_kind">
              {Object.entries(KIND)
                .filter(([k]) => k !== 'certificate')
                .map(([k, v], i) => (
                  <option key={i} value={k}>
                    {L(v[0], v[1])}
                  </option>
                ))}
            </Select>
          </div>{' '}
          <div className="formrow" id="srq-existing">
            <label className="label" htmlFor="srq_person">
              <span data-srq-label="one">{L('Person receiving the sacrament', 'الشخص الذي سيقبل السرّ')}</span>
              <span data-srq-label="couple" hidden>
                {L('First spouse', 'الزوج الأوّل')}
              </span>
            </label>
            <Select id="srq_person">
              <option value="">{L('Choose a person', 'اختر شخصاً')}</option>
              {PEOPLE.map((p, i) => (
                <option key={i} value={p.id}>
                  {isAr() ? p.ar : p.lat}
                </option>
              ))}
            </Select>
          </div>{' '}
          {/* A marriage is one request for the couple, under the first spouse, naming the second spouse (from
              People, or by name when they are not listed here). */}
          <div id="srq-couple" hidden className="stack" style={{ gap: '12px' }}>
            <PeopleSearch
              id="srq_spouse"
              label={L('Second spouse, if listed in People', 'الزوج الثاني إن كان مسجّلاً')}
              search={searchCandidates}
            />
            <C.Field
              label={L('Or their full name, if not listed in People', 'أو اسمه الكامل إن لم يكن مسجّلاً')}
              id="srq_spouse_name"
            />
            <C.Field label={L('Their parish (optional)', 'رعيّته (اختياري)')} id="srq_spouse_parish" />
            <p className="help">
              {L(
                'A marriage is one request for the couple, recorded under the first spouse.',
                'الإكليل طلب واحد للزوجين، يُسجَّل باسم الزوج الأوّل.'
              )}
            </p>
          </div>{' '}
          {/* First communion and confirmation are usually celebrated for many at once: several candidates,
              one request each, with the details they share. */}
          <div id="srq-group" hidden className="stack" style={{ gap: '12px' }}>
            <PeopleSearch
              id="srq_people"
              label={L('Candidates', 'المرشّحون')}
              req={true}
              help={L(
                'Search and add each candidate. One request is opened for each person, with the details below.',
                'ابحث وأضف كل مرشّح. يُفتح طلب لكل شخص بالتفاصيل أدناه.'
              )}
              search={searchCandidates}
            />
            <div className="formgrid">
              <C.Field label={L('Celebrant (optional)', 'المحتفل (اختياري)')} id="srq_celebrant" />
              <C.Field
                label={L('Celebrant in Arabic (optional)', 'المحتفل بالعربية (اختياري)')}
                id="srq_celebrantAr"
                dir="rtl"
              />
              <C.Field label={L('Church (optional)', 'الكنيسة (اختياري)')} id="srq_place" />
              <C.Field
                label={L('Church in Arabic (optional)', 'الكنيسة بالعربية (اختياري)')}
                id="srq_placeAr"
                dir="rtl"
              />
            </div>
          </div>{' '}
          <label className="check" id="srq-child-choice">
            <input type="checkbox" id="srq-new-child" />
            <span>{L('Baptism for a child not yet in People', 'معمودية لطفل غير مسجّل بعد في المؤمنين')}</span>
          </label>{' '}
          <div id="srq-child-fields" hidden className="stack" style={{ gap: '12px', margin: '14px 0' }}>
            <C.Field
              label={L('Child’s full name (English)', 'اسم الطفل الكامل (إنكليزي)')}
              id="srq-child-lat"
              req={true}
            />{' '}
            <C.Field label={L('Child’s birth date', 'تاريخ ميلاد الطفل')} id="srq-child-born" type="date" req={true} />{' '}
            <div className="formgrid">
              <C.Field label={L('Father’s name (optional)', 'اسم الأب (اختياري)')} id="srq-child-father" />
              <C.Field label={L('Mother’s name (optional)', 'اسم الأم (اختياري)')} id="srq-child-mother" />
            </div>{' '}
            <p className="help">
              {L(
                'Submitting creates a linked child record without a login account (the API keeps the name in one script, so no Arabic spelling is stored). If the child is already listed, select that person instead.',
                'يُنشئ التقديم سجل طفل مرتبطاً دون حساب دخول (يحفظ النظام الاسم بكتابة واحدة فلا يُخزَّن تهجئة عربية). إذا كان الطفل مسجّلاً، اختر سجله بدلاً من ذلك.'
              )}
            </p>
          </div>{' '}
          <C.Field label={L('Preferred date (optional)', 'التاريخ المفضّل (اختياري)')} id="srq_date" type="date" />{' '}
          <C.Textarea label={L('Family request / notes', 'طلب العائلة / ملاحظات')} id="srq_notes" max={500} />
          <div id="srq-results" hidden aria-live="polite" />
        </>
      ),
      foot: (
        <>
          <button className="btn btn-secondary" data-close="" id="srq_cancel">
            {L('Cancel', 'إلغاء')}
          </button>
          <button className="btn btn-primary" id="srq_save">
            {L('Submit request', 'تقديم الطلب')}
          </button>
        </>
      ),
      onMount(el) {
        const group = () => API.GROUP_KINDS.includes(el.querySelector('#srq_kind').value);
        const mode = () => {
          const baptism = el.querySelector('#srq_kind').value === 'baptism';
          el.querySelector('#srq-child-choice').hidden = !baptism;
          if (!baptism) el.querySelector('#srq-new-child').checked = false;
          const manual = baptism && el.querySelector('#srq-new-child').checked;
          el.querySelector('#srq-child-fields').hidden = !manual;
          el.querySelector('#srq-existing').hidden = manual || group();
          el.querySelector('#srq-group').hidden = !group();
          const couple = el.querySelector('#srq_kind').value === 'marriage';
          el.querySelector('#srq-couple').hidden = !couple;
          el.querySelector('[data-srq-label="one"]').hidden = couple;
          el.querySelector('[data-srq-label="couple"]').hidden = !couple;
        };
        el.querySelector('#srq_kind').addEventListener('change', mode);
        el.querySelector('#srq-new-child').addEventListener('change', mode);
        mode();
        /* One operation id per version of the group request: pressing again after a lost answer resends the
           same id (the API returns the stored results), while any change to the form starts a new one. */
        let operationId = newOperationId();
        const renew = () => (operationId = newOperationId());
        el.addEventListener('input', renew);
        el.addEventListener('change', renew);
        el.querySelector('#srq_save').addEventListener('click', async () => {
          if (!group()) return;
          const people = selectedIds(el.querySelector('#srq_people'));
          if (!people.length) return toast(L('Add at least one candidate', 'أضف مرشّحاً واحداً على الأقل'), '', 'warning');
          const btn = el.querySelector('#srq_save');
          btn.disabled = true;
          const value = sel => el.querySelector(sel).value.trim();
          try {
            const result = await API.createSacramentBatch({
              operationId,
              kind: el.querySelector('#srq_kind').value,
              people,
              requestedDate: el.querySelector('#srq_date').value,
              facts: {
                requestNotes: value('#srq_notes'),
                requestedCelebrant: value('#srq_celebrant'),
                requestedCelebrantAr: value('#srq_celebrantAr'),
                requestedPlace: value('#srq_place'),
                requestedPlaceAr: value('#srq_placeAr')
              }
            });
            if (!result.failedCount) {
              closeOverlays();
              location.hash = '#/requests';
              bus.refresh();
              return toast(
                L(`${result.createdCount} requests submitted`, `قُدّم ${result.createdCount} طلباً`),
                L('Each waits for the priest to accept or decline it.', 'ينتظر كل طلب قبول الكاهن أو رفضه.'),
                'success'
              );
            }
            showBatchResults(el, result);
            bus.refresh();
            toast(
              L(
                `${result.createdCount} submitted, ${result.failedCount} not`,
                `قُدّم ${result.createdCount}، ولم يُقدَّم ${result.failedCount}`
              ),
              L('The list in the form says why for each person.', 'تبيّن القائمة في النموذج السبب لكل شخص.'),
              'warning'
            );
          } catch (e) {
            btn.disabled = false;
            toast(L('Could not submit the requests', 'تعذّر تقديم الطلبات'), e.message, 'danger');
          }
        });
        el.querySelector('#srq_save').addEventListener('click', async () => {
          if (group()) return;
          const manual = el.querySelector('#srq-new-child').checked,
            personId = el.querySelector('#srq_person').value;
          const couple = el.querySelector('#srq_kind').value === 'marriage';
          if (
            !manual &&
            !need(
              el,
              '#srq_person',
              couple
                ? L('Choose the first spouse', 'اختر الزوج الأوّل')
                : L('Choose who receives the sacrament', 'اختر من سيقبل السرّ')
            )
          )
            return;
          const spouse = couple ? selectedIds(el.querySelector('#srq_spouse')) : [];
          if (couple) {
            if (spouse.length > 1) return toast(L('Choose one second spouse', 'اختر زوجاً ثانياً واحداً'), '', 'warning');
            if (
              !need(
                el,
                '#srq_spouse_name',
                L(
                  'Choose the second spouse from People or enter their full name',
                  'اختر الزوج الثاني من المسجّلين أو أدخل اسمه الكامل'
                ),
                v => !!v || spouse.length === 1
              )
            )
              return;
            if (spouse[0] === personId)
              return toast(L('Choose two different people', 'اختر شخصين مختلفين'), '', 'warning');
          }
          const linked = spouse[0] ? person(spouse[0]) : null;
          const partner = couple
            ? {
                partner: linked ? linked.lat || linked.ar : el.querySelector('#srq_spouse_name').value.trim(),
                partnerPersonId: linked?.id || '',
                partnerParish: el.querySelector('#srq_spouse_parish').value.trim()
              }
            : {};
          const child = manual
            ? {
                lat: el.querySelector('#srq-child-lat').value.trim(),
                born: el.querySelector('#srq-child-born').value,
                father: el.querySelector('#srq-child-father').value.trim(),
                mother: el.querySelector('#srq-child-mother').value.trim()
              }
            : null;
          if (
            manual &&
            !needAll(el, [
              ['#srq-child-lat', L('Enter the child’s English name', 'أدخل اسم الطفل بالإنكليزية')],
              ['#srq-child-born', L('Enter the birth date', 'أدخل تاريخ الولادة')]
            ])
          )
            return;
          const btn = el.querySelector('#srq_save');
          btn.disabled = true;
          const requestedDate = el.querySelector('#srq_date').value,
            requestNotes = el.querySelector('#srq_notes').value.trim();
          try {
            if (child) {
              const words = child.lat.split(/\s+/);
              await API.createChildAndSacrament({
                given: words[0],
                family: words.slice(1).join(' '),
                born: child.born,
                father: child.father,
                mother: child.mother,
                requestedDate,
                requestNotes
              });
            } else
              await API.createSacrament({
                kind: el.querySelector('#srq_kind').value,
                person: personId,
                requestedDate,
                facts: { requestNotes, ...partner }
              });
            closeOverlays();
            location.hash = '#/requests';
            bus.refresh();
            toast(
              L('Request submitted', 'قُدّم الطلب'),
              L('It waits for the priest to accept or decline it.', 'ينتظر الطلب قبول الكاهن أو رفضه.'),
              'success'
            );
          } catch (e) {
            btn.disabled = false;
            toast(L('Could not submit request', 'تعذّر تقديم الطلب'), e.message, 'danger');
          }
        });
      }
    })
  );
  /* The celebration date and the celebrant. The API calls this "scheduling": it is what ends preparation. */
  host.querySelectorAll('[data-prep-edit]').forEach(btn =>
    btn.addEventListener('click', () => {
      const record = SACRAMENTS.find(s => s.id === btn.dataset.prepEdit);
      if (!record) return;
      const scheduled = record.apiStatus === 'Scheduled';
      openDrawer({
        title: scheduled
          ? L('Change the celebration date', 'تغيير موعد الاحتفال')
          : L('Set the celebration', 'تحديد الاحتفال'),
        sub: L(
          'The date must be in the future and a celebrant must be named. Changing a confirmed date needs a reason, which stays in the history.',
          'يجب أن يكون الموعد في المستقبل وأن يُذكر المحتفل. تغيير موعد مؤكَّد يحتاج سبباً يبقى في السجل.'
        ),
        body: (
          <>
            <p className="t-caption dim">
              {(isAr() ? person(record.person)?.ar : person(record.person)?.lat) || ''} · {kindLabel(record.kind)}
            </p>
            <div className="formgrid">
              <C.Field
                label={L('Celebration date', 'تاريخ الاحتفال')}
                id="prep_date"
                type="date"
                value={record.date || ''}
                req={true}
              />
              {timeSelect('prep_time', record.time || '')}
            </div>
            <div className="formgrid">
              <C.Field
                label={L('Celebrant', 'المحتفل')}
                id="prep_celebrant"
                value={record.celebrantName || (record.celebrantNameAr ? '' : record.requestedCelebrant) || ''}
              />
              <C.Field
                label={L('Celebrant · Arabic', 'المحتفل · بالعربية')}
                id="prep_celebrantAr"
                value={record.celebrantNameAr || (record.celebrantName ? '' : record.requestedCelebrantAr) || ''}
                ar={true}
                dir="rtl"
              />
            </div>
            {(record.requirements || []).some(r => !r.met) && record.requirementsBlockScheduling ? (
              <p className="help-error">
                {L(
                  'The parish confirms a date only when every preparation requirement is met.',
                  'لا تؤكّد الرعية الموعد إلا بعد استيفاء كل متطلبات التحضير.'
                )}
              </p>
            ) : (
              ''
            )}
            {scheduled ? (
              <C.Textarea label={L('Reason for the change', 'سبب التغيير')} id="prep_reason" max={500} />
            ) : (
              ''
            )}
          </>
        ),
        foot: (
          <>
            <button className="btn btn-secondary" data-close="">
              {L('Close', 'إغلاق')}
            </button>
            <button className="btn btn-primary" id="prep_save">
              {scheduled ? L('Change the date', 'تغيير الموعد') : L('Confirm the date', 'تأكيد الموعد')}
            </button>
          </>
        ),
        onMount(el) {
          el.querySelector('#prep_save').addEventListener('click', async () => {
            if (
              !needAll(el, [
                ['#prep_date', L('Enter a date', 'أدخل التاريخ')],
                ...(scheduled ? [['#prep_reason', L('Enter a reason', 'أدخل السبب')]] : [])
              ])
            )
              return;
            // either spelling names the celebrant; neither is filled in from the other
            if (
              !el.querySelector('#prep_celebrantAr').value.trim() &&
              !need(el, '#prep_celebrant', L('Name the celebrant', 'اذكر المحتفل'))
            )
              return;
            try {
              if (scheduled)
                await API.sacramentAction(record.id, 'reschedule', {
                  reason: el.querySelector('#prep_reason').value.trim()
                });
              await API.sacramentAction(record.id, 'schedule', {
                scheduledAt: API.toUtc(el.querySelector('#prep_date').value, el.querySelector('#prep_time').value),
                celebrantName: el.querySelector('#prep_celebrant').value.trim(),
                celebrantNameAr: el.querySelector('#prep_celebrantAr').value.trim()
              });
              closeOverlays();
              bus.refresh();
              toast(L('Celebration confirmed', 'تأكّد الاحتفال'), '', 'success');
            } catch (e) {
              toast(L('Could not save the date', 'تعذّر حفظ الموعد'), e.message, 'danger');
            }
          });
        }
      });
    })
  );
  host.querySelectorAll('[data-prep-cancel]').forEach(btn =>
    btn.addEventListener('click', () =>
      openModal({
        title: L('Cancel this preparation?', 'إلغاء هذا التحضير؟'),
        sub: L('The request and its history remain available.', 'يبقى الطلب وسجله متاحين.'),
        body: (
          <>
            <C.Textarea label={L('Reason', 'السبب')} id="prep_reason" max={500} />
            {sharedNote(SACRAMENTS.find(s => s.id === btn.dataset.prepCancel))}
          </>
        ),
        foot: (
          <>
            <button className="btn btn-secondary" data-close="">
              {L('Keep', 'إبقاء')}
            </button>
            <button className="btn btn-primary" id="prep_cancel_confirm">
              {L('Cancel preparation', 'إلغاء التحضير')}
            </button>
          </>
        ),
        onMount(el) {
          el.querySelector('#prep_cancel_confirm').addEventListener('click', async () => {
            if (!need(el, '#prep_reason', L('Enter a reason', 'أدخل السبب'))) return;
            try {
              await API.sacramentAction(btn.dataset.prepCancel, 'cancel', {
                reason: el.querySelector('#prep_reason').value.trim()
              });
              closeOverlays();
              bus.refresh();
            } catch (e) {
              toast(L('Could not cancel preparation', 'تعذّر إلغاء التحضير'), e.message, 'danger');
            }
          });
        }
      })
    )
  );
};
