/* Services and activities: service plans with their items, requests for a service, and plan
   templates. */
import { Select } from '../../ui/components.jsx';
import { htmlAttrs, paint } from '../../ui/html.js';
import { t, isAr, fmtDate, fmtLong } from '../../../lib/i18n.js';
import { is, S } from '../../model/store.js';
import {
  Icon,
  PageHead,
  Panel,
  Who,
  Status,
  Pill,
  Table,
  Empty,
  openDrawer,
  openModal,
  closeOverlays,
  toast,
  Avatar,
  TabBar,
  Paged
} from '../../ui/ui.jsx';
import * as C from '../../ui/components.jsx';
import {
  servicePlanNew,
  serviceTemplateDelete,
  serviceTemplateEdit,
  slides,
  svcRequestOpen,
  planStep,
  templateStep
} from './services-dialogs.jsx';
import { meetingNew } from './groups-dialogs.jsx';
import { need } from '../../shared/dialogs.jsx';
import {
  allPlans,
  workingPlan,
  planDirty,
  savePlanDraft,
  normalizePlanOrder,
  planTotalMinutes
} from '../../model/planning.js';
import {
  PEOPLE,
  GROUPS,
  groupInfo,
  VENUES,
  SERVICE_REQUESTS,
  SERVICE_TEMPLATES,
  MUSIC,
  person,
  venue,
  group
} from '../../model/data.js';
import { addMin, meetingKind } from './parish-life-shared.jsx';
import { planCelebrants } from '../../model/modules/calendar.js';
import { session } from '../../model/api.js';

const L = (en, ar) => t(en, ar);

const STABS = () => [
  ['', 'This plan', 'هذه الخدمة'],
  ['requests', 'Requests', 'الطلبات', SERVICE_REQUESTS.filter(r => r.status === 'pending').length],
  ['templates', 'Templates', 'القوالب']
];

/* A plan moves by review steps, each a call to the API: [action, label, the API statuses it applies to]. */
const STEPS = [
  ['submit', 'Submit for review', 'إرسال للمراجعة', ['Draft', 'Returned']],
  ['approve', 'Approve', 'اعتماد', ['ReadyForReview']],
  ['return', 'Return', 'إعادة', ['ReadyForReview']],
  ['complete', 'Mark completed', 'تم إنجازها', ['Approved']],
  ['cancel', 'Cancel plan', 'إلغاء الخطة', ['Draft', 'Returned', 'ReadyForReview', 'Approved']]
];
const ISSUES = {
  CelebrantRequired: ['A celebrant is needed.', 'يلزم محتفل.'],
  Overtime: ['The items run past the end of the event.', 'البنود تتجاوز نهاية الحدث.'],
  MusicUnavailable: ['A hymn in the plan is no longer available.', 'لحن في الخطة لم يعد متاحاً.'],
  UnassignedRole: ['A required item has nobody assigned.', 'بند مطلوب بلا مكلّف.'],
  FixedStartConflict: ['An item’s fixed start clashes with the items before it.', 'بدء ثابت لبند يتعارض مع ما قبله.']
};
const issueText = code => {
  const [en, ar] = ISSUES[code.split(':')[0]] || [code, code];
  return L(en, ar) + ' ';
};

/* the preparation states a request can be in, for requests saved without their Arabic */
const PREP_AR = { 'documents missing': 'مستندات ناقصة', 'awaiting venue': 'بانتظار القاعة' };

export function services(tab = '', planId = '') {
  if (is('leader')) {
    const meetings = GROUPS.flatMap(g => groupInfo(g.id).meetings.map(m => ({ g, m }))).sort((a, b) =>
      (a.m.d + a.m.t).localeCompare(b.m.d + b.m.t)
    );
    return (
      <>
        <PageHead
          crumbs={[{ label: L('My ministry', 'خدمتي') }, { label: L('Services & Activities', 'الخدمات والأنشطة') }]}
          title={L('Services & Activities', 'الخدمات والأنشطة')}
          sub={L('Plan your group meetings and the music for each one.', 'خطّط لاجتماعات مجموعتك والموسيقى لكل اجتماع.')}
          actions={
            <button className="btn btn-primary" data-leader-meeting-new="" disabled={!GROUPS.length}>
              <Icon name="plus" size={17} />
              {L('Add meeting', 'إضافة اجتماع')}
            </button>
          }
        />
        <div className="toolbar" style={{ margin: '16px 0' }}>
          <span className="t-caption dim">
            {L(
              'Choose a group meeting to manage its details and attendance.',
              'اختر اجتماع مجموعة لإدارة التفاصيل والحضور.'
            )}
          </span>
        </div>{' '}
        {GROUPS.map((g, i) => (
          <Panel key={i} title={L(g.name, g.ar)} tight={true}>
            <Table
              cols={[
                { label: L('Meeting', 'الاجتماع') },
                { label: L('When', 'الموعد') },
                { label: L('Type / place', 'النوع / المكان') },
                { label: L('Music', 'الموسيقى') },
                { label: '', cls: 'shrink' }
              ]}
              rows={meetings
                .filter(row => row.g.id === g.id)
                .map(({ m }) => ({
                  cells: [
                    <b>{m.title || L('Ministry meeting', 'اجتماع الخدمة')}</b>,
                    `${fmtDate(m.d)} · ${m.t}`,
                    `${meetingKind(m)}${m.place ? ` · ${m.place}` : ''}`,
                    (m.hymns || [])
                      .map(id => MUSIC.find(item => item.id === id))
                      .filter(Boolean)
                      .map(h => L(h.title, h.ar))
                      .join(', ') || '—',
                    <a className="btn btn-secondary btn-dense" href={`#/groups/${g.id}/meetings`}>
                      {L('Open meeting', 'افتح الاجتماع')}
                    </a>
                  ]
                }))}
            />
          </Panel>
        ))}{' '}
        {!meetings.length ? (
          <Empty
            glyph="events"
            title={L('No meetings yet', 'لا اجتماعات بعد')}
            body={L('Schedule one from your group page.', 'جدول اجتماعاً من صفحة مجموعتك.')}
          />
        ) : (
          ''
        )}
      </>
    );
  }
  const savedPlan = tab === 'plan' ? allPlans().find(p => p.id === planId) : null;
  if (tab === 'plan' && !savedPlan)
    return (
      <>
        <PageHead
          title={L('Plan not found', 'الخطة غير موجودة')}
          crumbs={[{ label: L('Services & Activities', 'الخدمات والأنشطة'), href: '#/services' }]}
        />
        <a className="btn btn-secondary" href="#/services">
          {L('All plans', 'كل الخطط')}
        </a>
      </>
    );
  const canEdit = is('priest', 'secretary');
  const plan = savedPlan ? (canEdit ? workingPlan(savedPlan.id) : savedPlan) : null;
  const total = plan ? planTotalMinutes(plan) : 0;
  const head = (
    <>
      <PageHead
        crumbs={[
          { label: L('Parish life', 'حياة الرعية') },
          { label: L('Services & Activities', 'الخدمات والأنشطة'), href: tab === 'plan' ? '#/services' : undefined }
        ]}
        title={plan ? L(plan.title, plan.titleAr) : L('Services & Activities', 'الخدمات والأنشطة')}
        sub={
          !plan
            ? L(
                'Choose a plan to open, or create one from a reusable template. Ceremonies are separate from official registers.',
                'تُخطَّط الاحتفالات هنا؛ والسجل الرسمي يُنشأ منفصلاً في سجلات الأسرار'
              )
            : `${plan.date ? fmtLong(new Date(plan.date)) + ' · ' : ''}${total} ${L('minutes', 'دقيقة')}`
        }
        actions={
          plan ? (
            <>
              <a className="btn btn-secondary" href="#/services">
                {L('All plans', 'كل الخطط')}
              </a>{' '}
              <button className="btn btn-secondary" id="slides">
                <Icon name="doc" size={17} />
                {L('Generate slides', 'توليد العرض')}
              </button>{' '}
              <button className="btn btn-secondary" data-act="print">
                <Icon name="print" size={17} />
                {L('Print order', 'طباعة الترتيب')}
              </button>{' '}
              {canEdit ? (
                <>
                  <button className="btn btn-secondary" data-plan-add="">
                    <Icon name="plus" size={17} />
                    {L('Add item', 'إضافة بند')}
                  </button>{' '}
                  <button className="btn btn-primary" data-plan-save="" disabled={!planDirty()}>
                    <Icon name="check" size={17} />
                    {L('Save plan', 'حفظ الخطة')}
                  </button>
                </>
              ) : (
                ''
              )}
            </>
          ) : canEdit ? (
            <button className="btn btn-primary" data-plan-new="">
              <Icon name="plus" size={17} />
              {L('New plan', 'خطة جديدة')}
            </button>
          ) : (
            ''
          )
        }
      />
      {plan ? '' : <TabBar base="services" items={STABS()} active={tab} />}
    </>
  );
  if (tab === '') {
    const f = S.ui.serviceFilter || {};
    const plans = allPlans().filter(
      p =>
        (!f.status || p.status === f.status) &&
        (!f.from || (p.date && p.date >= f.from)) &&
        (!f.to || (p.date && p.date <= f.to)) &&
        (!f.search || `${p.title} ${p.titleAr}`.toLocaleLowerCase().includes(f.search.toLocaleLowerCase()))
    );
    return (
      <>
        {head}
        <div className="tabbody">
          <div className="toolbar" style={{ marginBottom: '16px', gap: '10px', flexWrap: 'wrap' }}>
            <label className="formrow" style={{ margin: 0, minWidth: '220px', flex: 1 }}>
              <span className="label">{L('Find a service', 'ابحث عن خدمة')}</span>
              <input
                className="input"
                data-service-filter="search"
                defaultValue={f.search || ''}
                placeholder={L('Name', 'الاسم')}
              />
            </label>{' '}
            <label className="formrow" style={{ margin: 0 }}>
              <span className="label">{L('Status', 'الحالة')}</span>
              <Select defaultValue={f.status} data-service-filter="status">
                {[
                  ['', 'All statuses', 'كل الحالات'],
                  ['draft', 'Draft', 'مسودة'],
                  ['scheduled', 'In review', 'قيد المراجعة'],
                  ['ready', 'Approved', 'معتمد'],
                  ['completed', 'Completed', 'منجز'],
                  ['cancelled', 'Cancelled', 'ملغى']
                ].map(([v, en, ar], i) => (
                  <option key={i} value={v}>
                    {L(en, ar)}
                  </option>
                ))}
              </Select>
            </label>{' '}
            <label className="formrow" style={{ margin: 0 }}>
              <span className="label">{L('From', 'من')}</span>
              <input className="input" type="date" data-service-filter="from" defaultValue={f.from || ''} />
            </label>{' '}
            <label className="formrow" style={{ margin: 0 }}>
              <span className="label">{L('Through', 'حتى')}</span>
              <input className="input" type="date" data-service-filter="to" defaultValue={f.to || ''} />
            </label>
          </div>{' '}
          <p className="t-caption dim" style={{ marginBottom: '10px' }}>
            {plans.length} {L('plans shown', 'خطط معروضة')}
          </p>
          <Table
            cols={[
              { label: L('Service', 'الخدمة') },
              { label: L('When', 'الموعد') },
              { label: L('Type', 'النوع') },
              { label: L('Status', 'الحالة') },
              { label: '', cls: 'shrink' }
            ]}
            rows={plans
              .slice()
              .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
              .map(p => ({
                cells: [
                  <b>{L(p.title, p.titleAr)}</b>,
                  <span className="mono">{p.date ? `${fmtDate(p.date)} ${p.time || ''}` : '—'}</span>,
                  p.planType === 'Activity' ? L('Activity', 'نشاط') : L('Liturgy', 'ليتورجيا'),
                  <Status k={p.status || 'scheduled'} />,
                  <a className="btn btn-secondary btn-dense" href={`#/services/plan/${p.id}`}>
                    {L('Open plan', 'فتح الخطة')}
                  </a>
                ]
              }))}
          />
        </div>
      </>
    );
  }
  if (tab === 'requests')
    return (
      <>
        {head}
        <div className="tabbody">
          <Table
            cols={[
              { label: L('Ceremony', 'الاحتفال') },
              { label: L('Requested by', 'مقدَّم من') },
              { label: L('Date', 'التاريخ') },
              { label: L('Preparation', 'التحضير'), cls: 'hide-sm' },
              { label: L('Status', 'الحالة'), cls: 'shrink' },
              { label: '', cls: 'shrink' }
            ]}
            rows={SERVICE_REQUESTS.map(r => ({
              cells: [
                <b>{L(r.kind, r.kindAr)}</b>,
                <Who p={person(r.by)} />,
                <span className="mono dim">{fmtDate(r.date)}</span>,
                r.prep === 'complete' ? (
                  <Pill label={L('Complete', 'مكتمل')} tone="success" />
                ) : (
                  <Pill label={L(r.prep, r.prepAr || PREP_AR[r.prep] || r.prep)} tone="warning" />
                ),
                <Status k={r.status} />,
                <button className="btn btn-secondary btn-dense" data-act={`svc-request:${r.id}`}>
                  {L('Open', 'فتح')}
                </button>
              ]
            }))}
          />{' '}
          <div className="tabbody">
            <Panel title={L('Request a ceremony', 'طلب احتفال')}>
              <Paged className="gridcards">
                {[
                  ['Mass', 'قدّاس', 'service'],
                  ['Wedding', 'إكليل', 'sacr'],
                  ['Baptism', 'معمودية', 'sacr'],
                  ['Funeral', 'جنّاز', 'sacr'],
                  ['Prayer meeting', 'لقاء صلاة', 'groups'],
                  ['Retreat', 'خلوة', 'events'],
                  ['Special celebration', 'احتفال خاص', 'events']
                ].map(([en, ar, ic], i) => (
                  <button
                    key={i}
                    className="card card-flat"
                    style={{ cursor: 'pointer', textAlign: 'start' }}
                    data-act={`svc-request-new:${en}|${ar}`}
                  >
                    <div className="row" style={{ gap: '10px' }}>
                      <Icon name={ic} size={19} cls="dimmer" />
                      <b style={{ font: '500 14px/20px var(--sans)' }}>{L(en, ar)}</b>
                    </div>
                  </button>
                ))}
              </Paged>
            </Panel>
          </div>
        </div>
      </>
    );
  if (tab === 'templates')
    return (
      <>
        {head}
        <div className="tabbody">
          <div className="toolbar" style={{ marginBottom: '12px' }}>
            <span className="t-caption dim">
              {L(
                'A template is structure only, with no people or fixed times. It must be approved before plans can start from it.',
                'القالب بنية فقط، بلا أشخاص أو أوقات ثابتة. يجب اعتماده قبل أن تبدأ الخطط منه.'
              )}
            </span>{' '}
            {canEdit ? (
              <button className="btn btn-primary btn-dense" data-service-template-new="">
                <Icon name="plus" size={15} />
                {L('New template', 'قالب جديد')}
              </button>
            ) : (
              ''
            )}
          </div>
          <Table
            cols={[
              { label: L('Template', 'القالب') },
              { label: L('Items', 'البنود'), cls: 'num' },
              { label: L('Status', 'الحالة') },
              { label: '', cls: 'shrink' }
            ]}
            rows={SERVICE_TEMPLATES.map(tpl => ({
              cells: [
                <b>{L(tpl.name, tpl.ar)}</b>,
                <span className="num">{tpl.order?.length || 0}</span>,
                <Status k={tpl.status || 'draft'} />,
                <span className="row" style={{ gap: '6px', justifyContent: 'flex-end' }}>
                  {canEdit ? (
                    <>
                      {tpl.apiStatus === 'Approved' ? (
                        <button className="btn btn-secondary btn-dense" data-act={`svc-tpl:${tpl.id}`}>
                          {L('Use', 'استعمال')}
                        </button>
                      ) : (
                        STEPS.filter(
                          ([a, , , from]) => ['submit', 'approve'].includes(a) && from.includes(tpl.apiStatus)
                        ).map(([action, en, ar], i) => (
                          <button
                            key={i}
                            className="btn btn-secondary btn-dense"
                            data-template-step={`${tpl.id}|${action}`}
                          >
                            {L(en, ar)}
                          </button>
                        ))
                      )}{' '}
                      <C.IconBtn
                        ico="edit"
                        label={L('Edit template', 'تعديل القالب')}
                        data-service-template-edit={tpl.id}
                      />{' '}
                      <C.IconBtn
                        ico="trash"
                        label={L('Delete template', 'حذف القالب')}
                        data-service-template-delete={tpl.id}
                      />
                    </>
                  ) : (
                    ''
                  )}
                </span>
              ]
            }))}
          />
        </div>
      </>
    );
  const rows = plan.order.map((o, oi) => {
    const hymn = o.musicId ? MUSIC.find(h => h.id === o.musicId) : null;
    return (
      <div
        key={oi}
        className="oos-row"
        data-service-row={oi}
        draggable={canEdit ? 'true' : undefined}
        style={{ padding: '14px 16px', minHeight: '70px', gap: '14px' }}
      >
        <span className="dur">
          {oi + 1}. {o.start || '—'} · {o.dur}'
        </span>{' '}
        <span className="body">
          <b>{L(o.t, o.ar)}</b>
          {o.note || o.noteAr ? <span className="note">{L(o.note || o.noteAr, o.noteAr || o.note)}</span> : ''}
        </span>{' '}
        <span className="who-s">
          <span className="t-caption dim">
            {[o.role, hymn ? L(hymn.title, hymn.ar) : '', o.whoName].filter(Boolean).join(' · ')}
          </span>{' '}
          {canEdit ? (
            <>
              {
                <C.IconBtn
                  ico="chevD"
                  label={L('Move up', 'نقل للأعلى')}
                  {...htmlAttrs(`data-svc-step="${oi}|-1" style="transform:rotate(180deg)" ${oi ? '' : 'disabled'}`)}
                />
              }{' '}
              {
                <C.IconBtn
                  ico="chevD"
                  label={L('Move down', 'نقل للأسفل')}
                  {...htmlAttrs(`data-svc-step="${oi}|1" ${oi < plan.order.length - 1 ? '' : 'disabled'}`)}
                />
              }{' '}
              {<C.IconBtn ico="edit" label={L('Edit item', 'تعديل البند')} data-plan-item={oi} />}
            </>
          ) : (
            ''
          )}
        </span>
      </div>
    );
  });
  return (
    <>
      {head}
      <div className="splitview">
        <div>
          {canEdit ? (
            <div className="row" style={{ gap: '8px', marginBottom: '10px', flexWrap: 'wrap' }}>
              <span className={`pill ${planDirty() ? 'pill-warning' : 'pill-success'}`} aria-live="polite">
                {planDirty()
                  ? L('Unsaved changes', 'تغييرات غير محفوظة')
                  : L('All changes saved', 'كل التغييرات محفوظة')}
              </span>{' '}
              <span className="t-caption dim">
                {L('Total planned duration', 'المدة الإجمالية للخطة')}: {total} {L('minutes', 'دقيقة')}
              </span>
            </div>
          ) : (
            ''
          )}{' '}
          {/* The review steps, in plain sight (owner, 28 November 2026): the next step as the main button, cancelling
              as a danger button. A plan with unsaved changes is saved first. */}
          {canEdit && STEPS.some(([, , , from]) => from.includes(plan.apiStatus)) ? (
            <div className="panel" style={{ marginBottom: '14px' }}>
              <div className="panel-b row" style={{ gap: '10px', flexWrap: 'wrap' }}>
                <span className="row" style={{ gap: '8px' }}>
                  <span className="t-caption dim">{L('Status', 'الحالة')}</span>
                  <Status k={plan.status || 'scheduled'} />
                </span>
                <span className="row" style={{ gap: '8px', flexWrap: 'wrap', marginInlineStart: 'auto' }}>
                  {STEPS.filter(([, , , from]) => from.includes(plan.apiStatus)).map(([action, en, ar]) => (
                    <button
                      key={action}
                      className={`btn ${action === 'cancel' ? 'btn-danger' : action === 'return' ? 'btn-secondary' : 'btn-primary'}`}
                      data-plan-step={action}
                      disabled={planDirty()}
                    >
                      <Icon name={action === 'cancel' ? 'close' : action === 'return' ? 'chevL' : 'check'} size={17} />
                      {L(en, ar)}
                    </button>
                  ))}
                </span>
                {planDirty() ? (
                  <p className="t-caption dim" style={{ flexBasis: '100%', margin: 0 }}>
                    {L('Save the plan first, then send it on or cancel it.', 'احفظ الخطة أولاً، ثم أرسلها أو ألغِها.')}
                  </p>
                ) : null}
              </div>
            </div>
          ) : (
            ''
          )}{' '}
          <Panel
            title={L('Order of service', 'ترتيب الخدمة')}
            tight={true}
            more={
              canEdit ? (
                <button className="btn btn-ghost btn-dense" data-save-template="">
                  {L('Save as template', 'حفظ كقالب')}
                </button>
              ) : (
                ''
              )
            }
          >
            {rows || (
              <p className="t-caption dim">
                {L('No items yet. Add one or start from a template.', 'لا بنود بعد. أضف بنداً أو ابدأ من قالب.')}
              </p>
            )}
          </Panel>{' '}
          {canEdit ? (
            <p className="t-caption dim" style={{ marginTop: '6px' }}>
              {L(
                'Items follow their scheduled times. Drag or use the arrow buttons to change the order; then choose Save plan.',
                'تتبع البنود أوقاتها المحدّدة. اسحب أو استخدم الأسهم لتغيير الترتيب، ثم اختر حفظ الخطة.'
              )}
            </p>
          ) : (
            ''
          )}
        </div>{' '}
        <div className="sidecol">
          <Panel
            title={L('Details', 'التفاصيل')}
            more={
              <>
                {canEdit ? (
                  <button className="btn btn-ghost btn-dense" data-plan-edit="">
                    {L('Edit details', 'تعديل التفاصيل')}
                  </button>
                ) : (
                  ''
                )}
                <a href="#/volunteers">{L('Open rota', 'افتح المناوبات')}</a>
              </>
            }
            tight={true}
          >
            <dl className="dl">
              <dt>{L('Date and time', 'التاريخ والوقت')}</dt>
              <dd>
                {plan.date
                  ? `${fmtDate(plan.date)} ${plan.time || ''}`
                  : L('Its event is outside the loaded months', 'حدثها خارج الأشهر المحمّلة')}
              </dd>
              <dt>{L('Type', 'النوع')}</dt>
              <dd>{plan.planType === 'Activity' ? L('Activity', 'نشاط') : L('Liturgy', 'ليتورجيا')}</dd>
              <dt>{L('Celebrant', 'المحتفل')}</dt>
              <dd>
                {plan.celebrantAccountId ? plan.celebrantName || L('Chosen', 'معيّن') : L('Not chosen', 'غير معيّن')}
              </dd>
              <dt>{L('Coordinator', 'المنسّق')}</dt>
              <dd>{plan.coordinatorName || '—'}</dd>
              <dt>{L('Language', 'اللغة')}</dt>
              <dd>{plan.language || '—'}</dd>
              <dt>{L('Status', 'الحالة')}</dt>
              <dd>
                <Status k={plan.status || 'scheduled'} />
              </dd>
              {plan.returnReason ? (
                <>
                  <dt>{L('Returned because', 'أُعيدت لأن')}</dt>
                  <dd>{plan.returnReason}</dd>
                </>
              ) : (
                ''
              )}
            </dl>
            {plan.issues?.length ? (
              <C.InlineAlert
                tone="warning"
                title={L('Needs attention before approval', 'تحتاج إلى معالجة قبل الاعتماد')}
                body={plan.issues.map(issueText).join(' ')}
              />
            ) : (
              ''
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}

const savedPlanNow = () => allPlans().find(p => p.id === S.params[1]);

services.mount = host => {
  if (S.params[0] === 'requests' && S.params[1] && !is('leader')) svcRequestOpen(decodeURIComponent(S.params[1]));
  host.querySelectorAll('[data-service-filter]').forEach(input =>
    input.addEventListener(input.type === 'text' ? 'input' : 'change', () => {
      const key = input.dataset.serviceFilter,
        value = input.value,
        pos = input.selectionStart;
      S.ui.serviceFilter = { ...(S.ui.serviceFilter || {}), [key]: value };
      paint(host, services(''));
      services.mount(host);
      if (input.type === 'text') {
        const replacement = host.querySelector(`[data-service-filter="${key}"]`);
        replacement?.focus();
        replacement?.setSelectionRange(pos, pos);
      }
    })
  );
  if (is('leader')) {
    host.querySelector('[data-leader-meeting-new]')?.addEventListener('click', () => {
      if (GROUPS.length === 1) return meetingNew(GROUPS[0].id);
      openModal({
        title: L('Choose ministry', 'اختر الخدمة'),
        body: (
          <Paged className="gridcards">
            {GROUPS.map((g, i) => (
              <button
                key={i}
                className="panel card-link"
                style={{ cursor: 'pointer', textAlign: 'start', padding: '18px' }}
                data-leader-group={g.id}
              >
                <b>{L(g.name, g.ar)}</b>
              </button>
            ))}
          </Paged>
        ),
        foot: (
          <button className="btn btn-secondary" data-close="">
            {L('Cancel', 'إلغاء')}
          </button>
        ),
        onMount(el) {
          el.querySelectorAll('[data-leader-group]').forEach(button =>
            button.addEventListener('click', () => {
              closeOverlays();
              meetingNew(button.dataset.leaderGroup);
            })
          );
        }
      });
    });
    return;
  }
  const redraw = () => {
    if (S.route === 'services' && S.params[0] === 'plan') {
      paint(host, services(...S.params));
      services.mount(host);
    }
  };
  host.querySelector('[data-plan-new]')?.addEventListener('click', () => servicePlanNew());
  host.querySelector('[data-plan-edit]')?.addEventListener('click', () => editPlanDetails(redraw));
  host.querySelector('[data-plan-add]')?.addEventListener('click', () => editPlanItem(-1, redraw));
  host
    .querySelectorAll('[data-plan-item]')
    .forEach(b => b.addEventListener('click', () => editPlanItem(Number(b.dataset.planItem), redraw)));
  host.querySelector('[data-plan-save]')?.addEventListener('click', async () => {
    const button = host.querySelector('[data-plan-save]');
    if (button) button.disabled = true;
    if (await savePlanDraft()) {
      redraw();
      toast(L('Plan saved', 'حُفظت الخطة'), '', 'success');
    } else {
      if (button) button.disabled = false;
      toast(
        L('Plan was not saved', 'لم تُحفظ الخطة'),
        L('Check the save error and retry.', 'تحقّق من خطأ الحفظ وأعد المحاولة.'),
        'danger'
      );
    }
  });
  host.querySelector('[data-save-template]')?.addEventListener('click', () => {
    if (planDirty())
      return toast(
        L('Save the plan first', 'احفظ الخطة أولاً'),
        L('The template will use the saved order.', 'سيستخدم القالب الترتيب المحفوظ.'),
        'warning'
      );
    serviceTemplateEdit('', true);
  });
  host
    .querySelectorAll('[data-plan-step]')
    .forEach(b => b.addEventListener('click', () => planStep(savedPlanNow(), b.dataset.planStep)));
  host
    .querySelectorAll('[data-template-step]')
    .forEach(b => b.addEventListener('click', () => templateStep(...b.dataset.templateStep.split('|'))));
  host.querySelector('[data-service-template-new]')?.addEventListener('click', () => serviceTemplateEdit());
  host
    .querySelectorAll('[data-service-template-edit]')
    .forEach(b => b.addEventListener('click', () => serviceTemplateEdit(b.dataset.serviceTemplateEdit)));
  host
    .querySelectorAll('[data-service-template-delete]')
    .forEach(b => b.addEventListener('click', () => serviceTemplateDelete(b.dataset.serviceTemplateDelete)));
  host.querySelectorAll('[data-svc-step]').forEach(b =>
    b.addEventListener('click', () => {
      const [i, delta] = b.dataset.svcStep.split('|').map(Number),
        order = workingPlan(S.params[1]).order,
        j = i + delta;
      if (j < 0 || j >= order.length) return;
      [order[i], order[j]] = [order[j], order[i]];
      normalizePlanOrder(workingPlan(S.params[1]), 'reflow');
      redraw();
      host.querySelector(`[data-svc-step="${j}|${delta}"]`)?.focus();
    })
  );
  let dragged = -1;
  host.querySelectorAll('[data-service-row]').forEach(row => {
    row.addEventListener('dragstart', e => {
      dragged = Number(row.dataset.serviceRow);
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(dragged));
    });
    row.addEventListener('dragover', e => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
    });
    row.addEventListener('drop', e => {
      e.preventDefault();
      const to = Number(row.dataset.serviceRow),
        order = workingPlan(S.params[1]).order;
      if (dragged < 0 || dragged === to || !order[dragged]) return;
      order.splice(to, 0, ...order.splice(dragged, 1));
      dragged = -1;
      normalizePlanOrder(workingPlan(S.params[1]), 'reflow');
      redraw();
    });
    row.addEventListener('dragend', () => {
      dragged = -1;
    });
  });
  host.querySelector('#slides')?.addEventListener('click', () => {
    if (planDirty())
      return toast(
        L('Save the plan first', 'احفظ الخطة أولاً'),
        L('Slides use the saved order.', 'تستخدم الشرائح الترتيب المحفوظ.'),
        'warning'
      );
    slides();
  });
};

function editPlanDetails(redraw) {
  const plan = workingPlan(S.params[1]);
  if (!plan) return;
  openDrawer({
    title: L('Edit plan details', 'تعديل تفاصيل الخطة'),
    sub: L(
      'The date and time come from the plan’s event. Change them on the calendar.',
      'التاريخ والوقت من حدث الخطة. غيّرهما في الرزنامة.'
    ),
    body: (
      <>
        <C.Field label={L('Service name', 'اسم الخدمة')} id="pd_title" req={true} value={plan.title} />{' '}
        <C.Field label={L('Arabic name', 'الاسم بالعربية')} id="pd_title_ar" ar={true} value={plan.titleAr || ''} />{' '}
        <div className="formgrid">
          <div className="formrow">
            <label className="label" htmlFor="pd_type">
              {L('Type', 'النوع')}
            </label>
            <Select defaultValue={plan.planType || 'Liturgy'} id="pd_type">
              <option value="Liturgy">{L('Liturgy (needs a celebrant)', 'ليتورجيا (تحتاج محتفلاً)')}</option>
              <option value="Activity">{L('Activity', 'نشاط')}</option>
            </Select>
          </div>{' '}
          <C.Field
            label={L('Language', 'اللغة')}
            id="pd_language"
            value={plan.language || ''}
            ph="ar"
            help={L('A short code, for example ar or syr.', 'رمز قصير، مثل ar أو syr.')}
          />
        </div>{' '}
        {plan.eventId ? (
          <div className="formrow">
            <label className="label" htmlFor="pd_celebrant">
              {L('Celebrant', 'المحتفل')}
            </label>
            <Select defaultValue={plan.celebrantAccountId || ''} id="pd_celebrant">
              <option value="">{L('Not chosen', 'غير معيّن')}</option>
              {plan.celebrantAccountId ? (
                <option value={plan.celebrantAccountId}>{plan.celebrantName || L('Chosen', 'معيّن')}</option>
              ) : (
                ''
              )}
            </Select>
            <span className="help" id="pd_celebrant_help">
              {L('Loading the parish’s current priests…', 'جارٍ تحميل كهنة الرعية الحاليين…')}
            </span>
          </div>
        ) : (
          ''
        )}
      </>
    ),
    foot: (
      <>
        <button className="btn btn-secondary" data-close="">
          {L('Cancel', 'إلغاء')}
        </button>
        <button className="btn btn-primary" id="pd_stage">
          {L('Apply changes', 'تطبيق التغييرات')}
        </button>
      </>
    ),
    onMount(el) {
      const choose = el.querySelector('#pd_celebrant');
      if (choose)
        // the current priests come from the API; their names from the shared lookup
        planCelebrants(session.parishId)
          .then(rows => {
            for (const r of rows)
              if (r.accountId !== plan.celebrantAccountId) {
                const option = document.createElement('option');
                option.value = r.accountId;
                option.textContent = r.name || L('A current priest', 'كاهن حالي');
                choose.append(option);
              }
            el.querySelector('#pd_celebrant_help').textContent = rows.length
              ? ''
              : L('No current priest of this parish is available.', 'لا كاهن حالياً في هذه الرعية.');
          })
          .catch(error => {
            el.querySelector('#pd_celebrant_help').textContent = error.message;
          });
      el.querySelector('#pd_stage').addEventListener('click', () => {
        if (!need(el, '#pd_title', L('Name the plan', 'سمّ الخطة'))) return;
        const title = el.querySelector('#pd_title').value.trim();
        Object.assign(plan, {
          title,
          titleAr: el.querySelector('#pd_title_ar').value.trim() || null,
          language: el.querySelector('#pd_language').value.trim(),
          planType: el.querySelector('#pd_type').value
        });
        if (choose) {
          plan.celebrantAccountId = choose.value || null;
          plan.celebrantName = choose.value ? choose.selectedOptions[0]?.textContent || '' : '';
        }
        closeOverlays();
        redraw();
      });
    }
  });
}

function editPlanItem(index, redraw) {
  const plan = workingPlan(S.params[1]);
  if (!plan) return;
  const item = index >= 0 ? plan.order[index] : null;
  openDrawer({
    title: item ? L('Edit service item', 'تعديل بند الخدمة') : L('Add service item', 'إضافة بند للخدمة'),
    sub: L(
      'Items run one after another from the start of the event. People are assigned in the rota.',
      'تتتابع البنود من بداية الحدث. يُكلَّف الأشخاص في المناوبات.'
    ),
    body: (
      <>
        <div className="formgrid">
          <C.Field label={L('Item', 'البند')} id="pi_title" req={true} value={item?.t || ''} />{' '}
          <C.Field
            label={L('Arabic item name', 'اسم البند بالعربية')}
            id="pi_title_ar"
            ar={true}
            value={item?.ar || ''}
          />
        </div>{' '}
        <C.Field label={L('Duration (minutes)', 'المدة (دقائق)')} id="pi_dur" type="number" value={item?.dur || 3} />{' '}
        <div className="formgrid">
          <C.Field label={L('Responsible role', 'الدور المسؤول')} id="pi_role" value={item?.role || ''} />{' '}
          <div className="formrow">
            <label className="label" htmlFor="pi_audience">
              {L('Who sees the instructions', 'من يرى التعليمات')}
            </label>
            <Select defaultValue={item?.audience || 'Clergy'} id="pi_audience">
              <option value="Clergy">{L('Clergy', 'الإكليروس')}</option>
              <option value="Team">{L('The team', 'الفريق')}</option>
              <option value="Everyone">{L('Everyone', 'الجميع')}</option>
            </Select>
          </div>
        </div>{' '}
        <div className="formrow">
          <label className="label" htmlFor="pi_music">
            {L('Hymn', 'اللحن')}
          </label>
          <Select defaultValue={item?.musicId || ''} id="pi_music">
            <option value="">{L('None', 'بلا')}</option>
            {MUSIC.map((h, i) => (
              <option key={i} value={h.id}>
                {L(h.title, h.ar)}
              </option>
            ))}
          </Select>
        </div>{' '}
        <C.Field label={L('Instructions', 'تعليمات')} id="pi_note" value={item?.note || ''} />{' '}
        <C.Field
          label={L('Arabic instructions', 'التعليمات بالعربية')}
          id="pi_note_ar"
          ar={true}
          value={item?.noteAr || ''}
        />{' '}
        <C.CheckRow
          label={L('Required — someone must be assigned', 'مطلوب — يجب تكليف أحد')}
          id="pi_required"
          checked={!!item?.required}
        />
      </>
    ),
    foot: (
      <>
        {item ? (
          <button className="btn btn-danger-quiet" id="pi_delete">
            {L('Remove item', 'إزالة البند')}
          </button>
        ) : (
          ''
        )}{' '}
        <button className="btn btn-secondary" data-close="">
          {L('Cancel', 'إلغاء')}
        </button>
        <button className="btn btn-primary" id="pi_stage">
          {L('Apply changes', 'تطبيق التغييرات')}
        </button>
      </>
    ),
    onMount(el) {
      el.querySelector('#pi_stage').addEventListener('click', () => {
        if (
          !need(el, '#pi_title', L('Name the item', 'سمّ البند')) ||
          !need(el, '#pi_dur', L('Enter a positive duration', 'أدخل مدة موجبة'), v => Number(v) > 0)
        )
          return;
        const fields = {
          t: el.querySelector('#pi_title').value.trim(),
          ar: el.querySelector('#pi_title_ar').value.trim() || null,
          noteAr: el.querySelector('#pi_note_ar').value.trim() || null,
          dur: String(Number(el.querySelector('#pi_dur').value)),
          role: el.querySelector('#pi_role').value.trim(),
          audience: el.querySelector('#pi_audience').value,
          musicId: el.querySelector('#pi_music').value || null,
          note: el.querySelector('#pi_note').value.trim(),
          required: el.querySelector('#pi_required').checked
        };
        if (item) Object.assign(item, fields);
        else plan.order.push({ who: null, assignedAccountId: null, start: '', ...fields });
        normalizePlanOrder(plan, 'reflow');
        closeOverlays();
        redraw();
      });
      el.querySelector('#pi_delete')?.addEventListener('click', () => {
        plan.order.splice(index, 1);
        normalizePlanOrder(plan, 'reflow');
        closeOverlays();
        redraw();
      });
    }
  });
}
