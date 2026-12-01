/* The parish calendar: month, week and list views of the parish's events and the approved liturgical days,
   printing the month, and the event drawer (when, status, audience, publication) with new, edit, repeat and
   the lifecycle steps. A new event is saved as a draft; the form can also show it to parishioners at once
   (confirm) and on the public site (publish), and open registration (its form is created as a draft).
   Main members: calendar (the page and its mount), eventDrawer, eventForm, afterCreate, templateDrawer,
   fromTemplate.
   The API stores a title and its optional Arabic twin, kind, start and end with a time zone, an audience
   (public, parish, private), a description and its Arabic twin, and a status. The Templates tab manages event
   templates, which only prefill a new draft. Rooms, capacity, RSVPs and tasks have no calendar route, so the
   drawer does not offer them. */
import { Select } from '../../ui/components.jsx';
import { CalendarView } from '../../ui/collection.jsx';
import { t, fmtDate, fmtLong } from '../../../lib/i18n.js';
import { is, S, bus, canSee } from '../../model/store.js';
import { Icon, PageHead, Pill, Empty, Table, openDrawer, closeOverlays, toast } from '../../ui/ui.jsx';
import * as C from '../../ui/components.jsx';
import { need } from '../../shared/dialogs.jsx';
import { printWeekDialog, priestScheduleDialog } from './schedules.jsx';
import { EVENTS, EVENT_DETAIL, EVENT_TEMPLATES, FEASTS, PARISH, SERVICE_PLANS } from '../../model/data.js';
import { hydrate, persist } from '../../model/persist.js';
import { confirmAndPublish, defaultZone, wantRange } from '../../model/modules/calendar.js';
import { act, draftRegistration, WINDOW_AFTER } from '../../model/modules/registrations.js';
import { selectRegistration } from '../../model/event-workflows.js';
import { eventStep } from './calendar-dialogs.jsx';

const L = (en, ar) => t(en, ar);

const today = () => new Date().toLocaleDateString('sv-SE');

/* The API's audiences. A private event shows other people only as "Busy". */
const AUDIENCES = () => [
  ['public', L('Public — parish calendar', 'عام — رزنامة الرعية')],
  ['parish', L('Parish members', 'أعضاء الرعية')],
  ['private', L('Private — only me; others see “Busy”', 'خاص — أنا فقط؛ والآخرون يرون «مشغول»')]
];
const STATUS = {
  Draft: ['Draft', 'مسودة'],
  Confirmed: ['Confirmed', 'مثبّت'],
  Cancelled: ['Cancelled', 'ملغى'],
  Busy: ['Busy', 'مشغول'],
  Tentative: ['Tentative', 'مبدئي'],
  Restricted: ['Restricted', 'مقيّد']
};
const canEdit = () => is('priest', 'secretary');

/* Events are loaded a few months at a time (model/modules/calendar.js). The calendar names the days it shows
   and the range widens to them; loads run one at a time and one more follows a move made meanwhile, so an
   older load can never finish last and replace the days now shown. */
let loading = false,
  again = false;
async function reload() {
  if (loading) {
    again = true;
    return;
  }
  loading = true;
  try {
    do {
      again = false;
      await hydrate();
    } while (again);
  } finally {
    loading = false;
  }
  bus.refresh();
}

/* The events, then the liturgical days (a feast has no time and opens nothing). */
const calendarItems = () => [
  ...EVENTS.map(e => ({
    ...e,
    date: e.d,
    time: e.t,
    title: L(e.title, e.titleAr),
    subtitle: e.status === 'Cancelled' ? L('Cancelled', 'ملغى') : '',
    status: [L(...(STATUS[e.status] || [e.status, e.status])), e.published ? L('Published', 'منشور') : '']
      .filter(Boolean)
      .join(' · ')
  })),
  ...Object.entries(FEASTS).map(([date, titles]) => ({
    id: `feast:${date}`,
    date,
    time: '',
    title: L(...titles),
    subtitle: L('Liturgical calendar', 'الرزنامة الطقسية')
  }))
];

export function calendar(tab = '') {
  const head = (
    <PageHead
      crumbs={[{ label: L('Parish life', 'حياة الرعية') }, { label: L('Calendar', 'الرزنامة') }]}
      title={L('Calendar', 'الرزنامة')}
      sub={L(
        'The parish’s events with the approved liturgical calendar. Private events show to others only as “Busy”.',
        'أحداث الرعية مع الرزنامة الطقسية المعتمدة. الأحداث الخاصة تظهر للآخرين «مشغول» فقط.'
      )}
      actions={
        <>
          {is('priest') ? (
            <button className="btn btn-secondary" id="priest-schedule">
              <Icon name="print" size={17} />
              {L('Priest schedule', 'جدول الكهنة')}
            </button>
          ) : (
            ''
          )}{' '}
          {tab === 'templates' ? (
            ''
          ) : (
            <button className="btn btn-secondary" id="calprint">
              <Icon name="print" size={17} />
              {L('Print month', 'طباعة الشهر')}
            </button>
          )}{' '}
          <button className="btn btn-secondary" id="printweek">
            <Icon name="print" size={17} />
            {L('My schedule', 'جدولي')}
          </button>{' '}
          {canEdit() ? (
            <button className="btn btn-primary" id="newev">
              <Icon name="plus" size={17} />
              {L('New event', 'حدث جديد')}
            </button>
          ) : (
            ''
          )}
        </>
      }
    />
  );
  if (tab === 'templates')
    return (
      <>
        {head}
        <div className="tabbody">
          <div className="toolbar" style={{ marginBottom: '12px' }}>
            <span className="t-caption dim">
              {L(
                'A template fills in a new event draft: its name, kind, audience, usual time and length. It never changes an event.',
                'القالب يملأ مسودة حدث جديد: اسمه ونوعه وجمهوره ووقته المعتاد ومدته. لا يغيّر أي حدث.'
              )}
            </span>{' '}
            {canEdit() ? (
              <button className="btn btn-primary btn-dense" id="evtpl_new">
                <Icon name="plus" size={15} />
                {L('New template', 'قالب جديد')}
              </button>
            ) : (
              ''
            )}
          </div>
          {EVENT_TEMPLATES.length ? (
            <Table
              cols={[
                { label: L('Template', 'القالب') },
                { label: L('Usual time', 'الوقت المعتاد') },
                { label: L('Length', 'المدة'), cls: 'num' },
                { label: L('Who can see it', 'من يراه') },
                { label: '', cls: 'shrink' }
              ]}
              rows={EVENT_TEMPLATES.map(x => ({
                cells: [
                  <b>{L(x.name, x.nameAr)}</b>,
                  <span className="mono">{x.startTime || '—'}</span>,
                  <span className="num">{L(`${x.duration} min`, `${x.duration} د`)}</span>,
                  AUDIENCES().find(([v]) => v === x.visibility)?.[1] || '',
                  canEdit() ? (
                    <span className="row" style={{ gap: '6px', justifyContent: 'flex-end' }}>
                      <button className="btn btn-secondary btn-dense" data-evtpl-use={x.id}>
                        {L('Use', 'استعمال')}
                      </button>{' '}
                      <C.IconBtn ico="edit" label={L('Edit template', 'تعديل القالب')} data-evtpl-edit={x.id} />{' '}
                      <C.IconBtn ico="trash" label={L('Archive template', 'أرشفة القالب')} data-evtpl-archive={x.id} />
                    </span>
                  ) : (
                    ''
                  )
                ]
              }))}
            />
          ) : (
            <Empty
              glyph="events"
              title={L('No event templates yet', 'لا قوالب أحداث بعد')}
              body={L(
                'Save the events the parish repeats as templates, then start new drafts from them.',
                'احفظ الأحداث التي تتكرّر في الرعية كقوالب، ثم ابدأ مسودات جديدة منها.'
              )}
            />
          )}
        </div>
      </>
    );
  S.ui.sharedCalendar ||= { mode: tab === 'week' ? 'week' : tab === 'agenda' ? 'list' : 'month' };
  return (
    <>
      {head}
      <div data-unified-calendar="">
        <CalendarView
          events={calendarItems()}
          state={S.ui.sharedCalendar}
          onOpen={id => eventDrawer(id)}
          onPeriod={(first, last) => wantRange(first, last, reload)}
          printTitle={L(PARISH.name, PARISH.nameAr)}
        />
      </div>
    </>
  );
}

calendar.mount = host => {
  host.querySelector('#priest-schedule')?.addEventListener('click', priestScheduleDialog);
  host.querySelector('#newev')?.addEventListener('click', () => eventDrawer(null, true));
  host.querySelector('#printweek')?.addEventListener('click', printWeekDialog);
  /* prints the month grid (calendar-view.css lays it out for paper) */
  host.querySelector('#calprint')?.addEventListener('click', () => {
    closeOverlays();
    if (S.ui.sharedCalendar.mode !== 'month') {
      S.ui.sharedCalendar.mode = 'month';
      bus.refresh();
    }
    setTimeout(() => window.print(), 300);
  });
  host.querySelector('#evtpl_new')?.addEventListener('click', () => templateDrawer(null));
  host
    .querySelectorAll('[data-evtpl-edit]')
    .forEach(b => b.addEventListener('click', () => templateDrawer(b.getAttribute('data-evtpl-edit'))));
  host.querySelectorAll('[data-evtpl-use]').forEach(b =>
    b.addEventListener('click', () => {
      const x = EVENT_TEMPLATES.find(y => y.id === b.getAttribute('data-evtpl-use'));
      if (x) eventDrawer(null, true, fromTemplate(x));
    })
  );
  host.querySelectorAll('[data-evtpl-archive]').forEach(b =>
    b.addEventListener('click', async () => {
      const at = EVENT_TEMPLATES.findIndex(y => y.id === b.getAttribute('data-evtpl-archive'));
      if (at < 0) return;
      const [x] = EVENT_TEMPLATES.splice(at, 1);
      if (await persist()) toast(L('Template archived', 'أُرشف القالب'), L(x.name, x.nameAr), 'success');
      bus.refresh();
    })
  );
};

/* A template → the new-event drawer's starting values (no id, so it is created as a new draft). The end
   is the usual start plus the length, kept on the same day. */
function fromTemplate(x) {
  const start = x.startTime || '12:00',
    [h, m] = start.split(':').map(Number),
    end = Math.min(h * 60 + m + (Number(x.duration) || 60), 23 * 60 + 59);
  return {
    title: x.name,
    titleAr: x.nameAr,
    apiKind: x.apiKind,
    visibility: x.visibility,
    t: start,
    to: `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`,
    description: x.description,
    descriptionAr: x.descriptionAr
  };
}

/* Create or edit an event template; saving goes to the API and the list shows what it stored. */
function templateDrawer(id) {
  const x = EVENT_TEMPLATES.find(y => y.id === id);
  openDrawer({
    title: x ? L('Edit event template', 'تعديل قالب الحدث') : L('New event template', 'قالب حدث جديد'),
    body: (
      <>
        <div className="formgrid">
          <C.Field label={L('Name', 'الاسم')} req={true} id="et_name" value={x?.name || ''} />{' '}
          <C.Field label={L('Arabic name', 'الاسم بالعربية')} id="et_name_ar" value={x?.nameAr || ''} ar={true} />
        </div>{' '}
        <div className="formgrid">
          <div className="formrow">
            <label htmlFor="et_kind" className="label">
              {L('Kind', 'النوع')}
            </label>{' '}
            <Select defaultValue={x?.apiKind || 'ParishActivity'} id="et_kind">
              <option value="ParishActivity">{L('Parish activity', 'نشاط رعوي')}</option>
              <option value="Appointment">{L('Appointment (private)', 'موعد (خاص)')}</option>
            </Select>
          </div>{' '}
          <div className="formrow">
            <label className="label" htmlFor="et_visibility">
              {L('Who can see it', 'من يراه')}
            </label>{' '}
            <Select id="et_visibility" defaultValue={x?.visibility || 'parish'}>
              {AUDIENCES().map(([v, label], i) => (
                <option key={i} value={v}>
                  {label}
                </option>
              ))}
            </Select>
          </div>{' '}
          <C.Field label={L('Usual start', 'البدء المعتاد')} type="time" id="et_start" value={x?.startTime || ''} />{' '}
          <C.Field
            label={L('Length (minutes)', 'المدة (دقائق)')}
            type="number"
            id="et_duration"
            value={x?.duration || 60}
          />
        </div>{' '}
        <C.Textarea label={L('Description', 'الوصف')} id="et_desc" max={2000} value={x?.description || ''} />{' '}
        <C.Textarea
          label={L('Arabic description', 'الوصف بالعربية')}
          id="et_desc_ar"
          max={2000}
          value={x?.descriptionAr || ''}
        />
      </>
    ),
    foot: (
      <>
        <button className="btn btn-secondary" data-close="">
          {L('Cancel', 'إلغاء')}
        </button>{' '}
        <button className="btn btn-primary" id="et_ok" style={{ marginInlineStart: 'auto' }}>
          {x ? L('Save changes', 'حفظ التعديلات') : L('Create template', 'إنشاء القالب')}
        </button>
      </>
    ),
    onMount(el) {
      const v = sel => el.querySelector(sel)?.value ?? '';
      el.querySelector('#et_ok').addEventListener('click', async () => {
        if (!need(el, '#et_name', L('Give the template a name', 'أعطِ القالب اسماً'))) return;
        if (!need(el, '#et_duration', L('Enter a positive length', 'أدخل مدة موجبة'), d => Number(d) > 0)) return;
        const fields = {
          name: v('#et_name').trim(),
          nameAr: v('#et_name_ar').trim() || null,
          apiKind: v('#et_kind'),
          visibility: v('#et_kind') === 'Appointment' ? 'private' : v('#et_visibility'),
          startTime: v('#et_start'),
          duration: Number(v('#et_duration')),
          description: v('#et_desc').trim(),
          descriptionAr: v('#et_desc_ar').trim() || null
        };
        if (x) Object.assign(x, fields);
        else EVENT_TEMPLATES.push({ id: 'tpl-' + Date.now().toString(36), icon: 'events', kind: 'event', ...fields });
        const button = el.querySelector('#et_ok');
        button.disabled = true;
        if (await persist()) {
          closeOverlays();
          bus.refresh();
          toast(x ? L('Template saved', 'حُفظ القالب') : L('Template created', 'أُنشئ القالب'), fields.name, 'success');
        } else button.disabled = false;
      });
    }
  });
}

function eventForm(pre) {
  const zone = pre?.tz || defaultZone(EVENTS);
  const kind = pre?.apiKind || 'ParishActivity';
  return (
    <>
      <C.Field
        label={L('Title', 'العنوان')}
        req={true}
        id="ev_t"
        value={pre?.title || ''}
        ph={L('Parish lunch', 'غداء الرعية')}
      />{' '}
      <C.Field label={L('Arabic title', 'العنوان بالعربية')} id="ev_t_ar" value={pre?.titleAr || ''} ar={true} />{' '}
      <div className="formgrid">
        <div className="formrow">
          <label htmlFor="ev_cat" className="label">
            {L('Kind', 'النوع')}
          </label>{' '}
          <Select defaultValue={kind} id="ev_cat">
            <option value="ParishActivity">{L('Parish activity', 'نشاط رعوي')}</option>
            {pre?.id ? null : <option value="Mass">{L('Mass or liturgy', 'قداس أو ليتورجيا')}</option>}
            <option value="Appointment">{L('Appointment (private)', 'موعد (خاص)')}</option>
          </Select>
        </div>{' '}
        <div className="formrow">
          <label className="label" htmlFor="ev_visibility">
            {L('Who can see it', 'من يراه')}
          </label>{' '}
          <Select id="ev_visibility" defaultValue={pre?.visibility || 'public'}>
            {AUDIENCES().map(([v, label], i) => (
              <option key={i} value={v}>
                {label}
              </option>
            ))}
          </Select>
        </div>{' '}
        <C.Field label={L('Date', 'التاريخ')} type="date" req={true} value={pre?.d || today()} id="ev_d" />{' '}
        <C.Field label={L('From', 'من')} type="time" value={pre?.t || '12:00'} id="ev_from" />{' '}
        <C.Field label={L('To', 'إلى')} type="time" value={pre?.to || '14:00'} id="ev_to" />{' '}
        <C.Field
          label={L('Time zone', 'المنطقة الزمنية')}
          id="ev_tz"
          value={zone}
          ph="Asia/Beirut"
          help={L('The parish’s clock, for example Asia/Beirut.', 'توقيت الرعية، مثل Asia/Beirut.')}
        />
      </div>{' '}
      <C.Textarea label={L('Description', 'الوصف')} id="evdesc" max={2000} value={pre?.description || ''} />{' '}
      <C.Textarea
        label={L('Arabic description', 'الوصف بالعربية')}
        id="evdesc_ar"
        max={2000}
        ar={true}
        value={pre?.descriptionAr || ''}
      />{' '}
      {pre?.id ? (
        ''
      ) : (
        <div className="formgrid">
          <C.Stepper label={L('Repeat — times in all', 'التكرار — عدد المرات')} value={1} id="ev_count" />{' '}
          <C.Stepper label={L('Days between repeats', 'الأيام بين المرات')} value={7} id="ev_every" />
        </div>
      )}
      {pre?.id ? (
        ''
      ) : (
        <div className="formgrid">
          <div className="formrow">
            <label className="label" htmlFor="ev_show">
              {L('Show it to parishioners now?', 'إظهاره لأبناء الرعية الآن؟')}
            </label>{' '}
            <Select id="ev_show" defaultValue="yes">
              <option value="yes">{L('Yes', 'نعم')}</option>
              <option value="no">{L('No — keep it as a draft', 'لا — أبقِه مسودة')}</option>
            </Select>
          </div>{' '}
          <div className="formrow" data-ev-public="">
            <label className="label" htmlFor="ev_public">
              {L('Also show it on the public site?', 'إظهاره أيضاً على الموقع العام؟')}
            </label>{' '}
            <Select id="ev_public" defaultValue="yes">
              <option value="yes">{L('Yes', 'نعم')}</option>
              <option value="no">{L('No', 'لا')}</option>
            </Select>
          </div>
        </div>
      )}
      {pre?.id || !canSee('registrations') ? (
        ''
      ) : (
        <div className="formrow">
          <label className="label" htmlFor="ev_reg">
            {L('Open registration for this event?', 'فتح التسجيل لهذا الحدث؟')}
          </label>{' '}
          <Select id="ev_reg" defaultValue="no">
            <option value="no">{L('No', 'لا')}</option>
            <option value="yes">{L('Yes', 'نعم')}</option>
          </Select>{' '}
          <span className="help">
            {L(
              'Yes creates its registration form as a draft. Complete it under Registrations, then open it. A repeated event gets one for its first date.',
              'نعم تُنشئ استمارة التسجيل كمسودة. أكملها في التسجيلات ثم افتحها. الحدث المتكرّر يحصل على استمارة لموعده الأول.'
            )}
          </span>
        </div>
      )}
    </>
  );
}

/* After a new event is saved: the events the save created (known: the ids before it; a series makes several)
   are shown to parishioners and on the public site when asked, then get a registration form when asked. */
/* A new Mass: one draft Liturgy plan for each of its dates, which is what makes an event a Mass for the API (I-21); the plan
   then takes the celebrant and the order of service in Services. */
async function planLiturgies(title, known) {
  const created = EVENTS.filter(x => !known.has(x.id) && x.title === title);
  for (const e of created)
    SERVICE_PLANS.push({
      id: 'new-' + e.id,
      eventId: e.id,
      title: e.title,
      titleAr: e.titleAr || null,
      date: e.d,
      time: e.t,
      planType: 'Liturgy',
      templateId: null,
      celebrantAccountId: null,
      status: 'draft',
      order: []
    });
  if (created.length && !(await persist()))
    toast(
      L('The Mass plans were not created', 'لم تُنشأ خطط القداس'),
      L('In Services, create a Liturgy plan for each date.', 'في الخدمات، أنشئ خطة ليتورجيا لكل موعد.'),
      'warning'
    );
}

async function afterCreate(title, known, { show, publish, register }) {
  const created = EVENTS.filter(x => !known.has(x.id) && x.title === title).sort((a, b) =>
    (a.d + a.t).localeCompare(b.d + b.t)
  );
  if (show) await showEvents(created, publish);
  if (register) await openRegistration(created[0]);
}

/* Confirms each new event and, when asked, publishes it (confirmAndPublish reads the current version before
   each step). A refused step keeps the event as it is; the toast gives the API's reason and the step left,
   which the event's own Confirm and Publish buttons do later. */
async function showEvents(created, publish) {
  let refused = created.length
      ? null
      : {
          step: 'confirm',
          message: L('The new event was not found after saving.', 'لم يُعثر على الحدث الجديد بعد الحفظ.')
        },
    done = 0;
  for (const e of created) {
    refused = await confirmAndPublish(e.id, publish);
    if (refused) break;
    done++;
  }
  await hydrate();
  bus.refresh();
  if (!refused)
    return toast(
      publish
        ? L('Shown to parishioners and on the public site', 'ظاهر لأبناء الرعية وعلى الموقع العام')
        : L('Shown to parishioners', 'ظاهر لأبناء الرعية'),
      created.length > 1 ? L(`${created.length} dates`, `عدد المواعيد: ${created.length}`) : created[0].title,
      'success'
    );
  const left =
    refused.step === 'confirm'
      ? publish
        ? L('Left to do: open the event, choose Confirm, then Publish.', 'المتبقّي: افتح الحدث واختر «تثبيت» ثم «نشر».')
        : L('Left to do: open the event and choose Confirm.', 'المتبقّي: افتح الحدث واختر «تثبيت».')
      : L('Left to do: open the event and choose Publish.', 'المتبقّي: افتح الحدث واختر «نشر».');
  toast(
    refused.step === 'confirm'
      ? L('Saved as a draft, not yet shown to parishioners', 'حُفظ كمسودة ولم يظهر بعد لأبناء الرعية')
      : L('Shown to parishioners, not yet on the public site', 'ظاهر لأبناء الرعية وليس بعد على الموقع العام'),
    [
      refused.message,
      created.length > 1
        ? L(`${done} of ${created.length} dates done.`, `أُنجز ${done} من ${created.length} مواعيد.`)
        : '',
      left
    ]
      .filter(Boolean)
      .join(' '),
    'warning'
  );
}

/* "Open registration": the new event's registration form is created as a draft with starting terms
   (draftRegistration, the call the Registrations page makes) and the office is told where to complete it.
   A series gets the form for its first date. */
async function openRegistration(created) {
  const there = {
    action: { label: L('Open Registrations', 'فتح التسجيلات'), fn: () => (location.hash = '#/registrations') }
  };
  const failed = () =>
    toast(
      L('The event is saved, but its registration form is not', 'حُفظ الحدث لكن لم تُنشأ استمارة التسجيل'),
      L('Create it under Registrations with New form.', 'أنشئها في التسجيلات عبر «استمارة جديدة».'),
      'warning',
      there
    );
  if (!created || !(await act(() => draftRegistration(created.id)))) return failed();
  selectRegistration(created.id);
  bus.refresh();
  const later = (new Date(`${created.d}T12:00:00`) - Date.now()) / 86400000 > WINDOW_AFTER;
  toast(
    L('Registration form created as a draft', 'أُنشئت استمارة التسجيل كمسودة'),
    `${fmtDate(created.d)} · ${
      later
        ? L(
            `Registrations lists it from ${WINDOW_AFTER} days before the event; complete and open it then.`,
            `تظهر في التسجيلات قبل الحدث بـ${WINDOW_AFTER} يوماً؛ أكملها وافتحها حينها.`
          )
        : L(
            'Find it under Registrations: set the places, fee and questions, then open registration.',
            'تجدها في التسجيلات: حدّد الأماكن والرسم والأسئلة ثم افتح التسجيل.'
          )
    }`,
    'success',
    there
  );
}

function eventDrawer(id, isNew = false, pre = null) {
  const e = EVENTS.find(x => x.id === id);
  if (!isNew && !e) return;
  if (isNew)
    return openDrawer({
      large: true,
      title: pre?.id ? L('Edit event', 'تعديل الحدث') : L('New event', 'حدث جديد'),
      sub: pre?.id
        ? L('Only a draft can be changed.', 'يمكن تعديل المسودة فقط.')
        : L(
            'Parishioners see it once it is confirmed, and the public site once it is published. Choose below whether to do that now; otherwise it stays a draft.',
            'يراه أبناء الرعية بعد تثبيته، ويظهر على الموقع العام بعد نشره. اختر أدناه إن كنت تريد ذلك الآن؛ وإلا يبقى مسودة.'
          ),
      body: eventForm(pre),
      foot: (
        <>
          <button className="btn btn-secondary" data-close="">
            {L('Cancel', 'إلغاء')}
          </button>{' '}
          <button className="btn btn-primary" id="ok" style={{ marginInlineStart: 'auto' }}>
            {pre?.id ? L('Save changes', 'حفظ التعديلات') : L('Create event', 'إنشاء الحدث')}
          </button>
        </>
      ),
      onMount(el) {
        const v = sel => el.querySelector(sel)?.value ?? '';
        /* the public-site question applies to a public event that is shown at all */
        const publicRow = el.querySelector('[data-ev-public]');
        const sync = () => {
          if (publicRow) publicRow.hidden = v('#ev_visibility') !== 'public' || v('#ev_show') !== 'yes';
        };
        const kindChanged = () => {
          // appointments are private in the API
          if (v('#ev_cat') === 'Appointment') el.querySelector('#ev_visibility').value = 'private';
          sync();
        };
        el.querySelector('#ev_cat').addEventListener('change', kindChanged);
        el.querySelector('#ev_visibility').addEventListener('change', sync);
        el.querySelector('#ev_show')?.addEventListener('change', sync);
        sync();
        el.querySelector('#ok').addEventListener('click', async () => {
          if (!need(el, '#ev_t', L('Give the event a title', 'أعطِ الحدث عنواناً'))) return;
          if (!need(el, '#ev_to', L('Ends before it starts', 'ينتهي قبل أن يبدأ'), to => to > v('#ev_from'))) return;
          if (!need(el, '#ev_tz', L('Enter a time zone', 'أدخل المنطقة الزمنية'))) return;
          const mass = v('#ev_cat') === 'Mass'; // a parish activity with a Liturgy plan (I-21)
          const fields = {
            title: v('#ev_t').trim(),
            titleAr: v('#ev_t_ar').trim() || null,
            apiKind: mass ? 'ParishActivity' : v('#ev_cat'),
            kind: mass ? 'mass' : 'event',
            d: v('#ev_d'),
            endsOn: v('#ev_d'),
            t: v('#ev_from'),
            to: v('#ev_to'),
            tz: v('#ev_tz').trim(),
            visibility: v('#ev_cat') === 'Appointment' ? 'private' : v('#ev_visibility'),
            description: v('#evdesc').trim(),
            descriptionAr: v('#evdesc_ar').trim() || null
          };
          const copies = Math.max(1, Math.min(52, Number(v('#ev_count')) || 1)),
            every = Math.max(1, Math.min(366, Number(v('#ev_every')) || 7));
          const register = v('#ev_reg') === 'yes',
            show = v('#ev_show') === 'yes',
            publish = show && fields.visibility === 'public' && v('#ev_public') === 'yes';
          if (
            register &&
            !need(
              el,
              '#ev_reg',
              L(
                'Registration needs a parish activity that the parish or the public can see',
                'التسجيل يحتاج إلى نشاط رعوي يراه أبناء الرعية أو العموم'
              ),
              () => fields.apiKind === 'ParishActivity' && fields.visibility !== 'private'
            )
          )
            return;
          const known = new Set(EVENTS.map(x => x.id));
          wantRange(fields.d, fields.d); // the reload after saving then includes the event's month
          if (pre?.id) {
            const ev = EVENTS.find(x => x.id === pre.id);
            Object.assign(ev, fields);
            if (EVENT_DETAIL[ev.id])
              Object.assign(EVENT_DETAIL[ev.id], { desc: fields.description, descAr: fields.descriptionAr });
          } else
            EVENTS.push({
              id: 'draft-' + Date.now().toString(36),
              status: 'Draft',
              published: false,
              version: '',
              venue: null,
              ...fields,
              ...(copies > 1 ? { repeat: { count: copies, intervalDays: every } } : {})
            });
          const button = el.querySelector('#ok');
          button.disabled = true;
          if (await persist()) {
            closeOverlays();
            S.ui.sharedCalendar = { ...(S.ui.sharedCalendar || { mode: 'month' }), date: fields.d };
            bus.refresh();
            toast(
              pre?.id ? L('Event updated', 'حُدّث الحدث') : L('Event created', 'أُنشئ الحدث'),
              `${fields.title} · ${fmtDate(fields.d)} ${fields.t}`,
              'success'
            );
            if (mass) await planLiturgies(fields.title, known);
            if (!pre?.id && (show || register)) afterCreate(fields.title, known, { show, publish, register });
          } else button.disabled = false;
        });
      }
    });
  const editable = canEdit() && !e.redacted;
  const [stEn, stAr] = STATUS[e.status] || [e.status, e.status];
  const audience = AUDIENCES().find(([v]) => v === e.visibility)?.[1] || '';
  openDrawer({
    large: true,
    title: L(e.title, e.titleAr),
    sub: `${fmtLong(new Date(e.d))} · ${e.t}${e.to ? `–${e.to}` : ''}`,
    body: e.redacted ? (
      <p className="help">
        {L(
          'This time is taken by an event you cannot see. Only the time is shown.',
          'هذا الوقت محجوز بحدث لا يمكنك رؤيته. يظهر الوقت فقط.'
        )}
      </p>
    ) : (
      <>
        <dl className="dl">
          <dt>{L('Status', 'الحالة')}</dt>
          <dd>
            <Pill label={L(stEn, stAr)} /> {e.published ? <Pill label={L('Published', 'منشور')} tone="success" /> : ''}
          </dd>
          <dt>{L('Who can see it', 'من يراه')}</dt>
          <dd>{audience}</dd>
          <dt>{L('Time zone', 'المنطقة الزمنية')}</dt>
          <dd className="mono">{e.tz}</dd>
          {e.seriesId ? (
            <>
              <dt>{L('Repeats', 'التكرار')}</dt>
              <dd>{L('One of a series', 'من سلسلة')}</dd>
            </>
          ) : (
            ''
          )}
          {e.reason ? (
            <>
              <dt>{L('Last reason', 'آخر سبب')}</dt>
              <dd>{e.reason}</dd>
            </>
          ) : (
            ''
          )}
        </dl>{' '}
        <h4 className="t-ui" style={{ marginTop: '14px' }}>
          {L('Details', 'التفاصيل')}
        </h4>{' '}
        {e.description || e.descriptionAr ? (
          <p className="t-body dim" style={{ fontSize: '14px', marginTop: '6px' }}>
            {L(e.description || e.descriptionAr, e.descriptionAr || e.description)}
          </p>
        ) : (
          <p className="help">{L('No details recorded.', 'لا تفاصيل مسجّلة.')}</p>
        )}
        {e.status === 'Draft' && e.visibility !== 'public' ? (
          ''
        ) : e.status === 'Confirmed' && e.visibility !== 'public' ? (
          <p className="help">{L('Only public events can be published.', 'الأحداث العامة فقط يمكن نشرها.')}</p>
        ) : (
          ''
        )}
      </>
    ),
    foot: (
      <>
        <button className="btn btn-secondary" data-close="">
          {L('Close', 'إغلاق')}
        </button>{' '}
        {editable ? (
          <>
            <button className="btn btn-secondary" data-act={`event-dup:${e.id}`}>
              {L('Duplicate', 'نسخ')}
            </button>{' '}
            {e.status !== 'Cancelled' ? (
              <button className="btn btn-danger-quiet" data-act={`event-cancel:${e.id}`}>
                {L('Cancel event', 'إلغاء الحدث')}
              </button>
            ) : (
              ''
            )}{' '}
            {e.published ? (
              <button className="btn btn-secondary" id="evunpub">
                {L('Unpublish', 'إلغاء النشر')}
              </button>
            ) : e.status === 'Confirmed' && e.visibility === 'public' ? (
              <button className="btn btn-secondary" id="evpub">
                {L('Publish', 'نشر')}
              </button>
            ) : (
              ''
            )}{' '}
            {e.status === 'Draft' ? (
              <>
                {e.startsAt && new Date(e.startsAt) <= new Date() ? (
                  // the API refuses to confirm an event already under way: say so instead of offering the button
                  <span className="help">
                    {L('Already started: edit its date to confirm it.', 'بدأ بالفعل: عدّل تاريخه لتثبيته.')}
                  </span>
                ) : (
                  <button className="btn btn-secondary" id="evconfirm">
                    {L('Confirm', 'تثبيت')}
                  </button>
                )}{' '}
                <button className="btn btn-primary" style={{ marginInlineStart: 'auto' }} id="evedit">
                  {L('Edit', 'تعديل')}
                </button>
              </>
            ) : (
              ''
            )}
          </>
        ) : (
          ''
        )}
      </>
    ),
    onMount(el) {
      el.querySelector('#evedit')?.addEventListener('click', () => eventDrawer(e.id, true, e));
      el.querySelector('#evconfirm')?.addEventListener('click', () => eventStep(e.id, 'confirm'));
      el.querySelector('#evpub')?.addEventListener('click', () => eventStep(e.id, 'publish'));
      el.querySelector('#evunpub')?.addEventListener('click', () => eventStep(e.id, 'unpublish'));
    }
  });
}
