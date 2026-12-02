/* Purpose: the Volunteers screen. "Who serves" lists the upcoming volunteer places the API holds (an event, a role
   and how many people) by date and event, with each person's answer; Assign invites a member of the place's
   ministry (found by search), and a coordinator confirms, releases or removes people. Also the volunteer list,
   sign-up sheets and hours; for a group leader, the members and attendance of the groups they lead.
   Main members: volunteers (the page), volunteers.mount (the leader's and the list's buttons), assignForm,
   removeForm, ministryRoleForm, volDrawer.
   Not offered here: creating a volunteer place (the API has it, this screen not yet), reminders sent outside
   ParishLife and swap requests (neither is in the API). */
import { Select } from '../../ui/components.jsx';
import { css, nodesOr } from '../../ui/html.js';
import { t, isAr, fmtDate, fmtLong } from '../../../lib/i18n.js';
import { is, bus } from '../../model/store.js';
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
  Stat,
  TabBar
} from '../../ui/ui.jsx';
import * as C from '../../ui/components.jsx';
import * as CR from '../../shared/record-editor.jsx';
import { PeopleSearch, selectedIds, searchList } from '../../shared/people-search.jsx';
import { memberAdd } from './groups-dialogs.jsx';
import { GROUPS, groupInfo, VOLUNTEERS, SIGNUP_SHEETS, person, group } from '../../model/data.js';
import {
  inviteVolunteer,
  volunteerAction,
  sheetAction,
  createPlace,
  coordinates
} from '../../model/modules/ministries.js';
import { reload as readAgain } from '../../model/persist.js';
import { keys as GROUP_KEYS } from '../../model/modules/ministries.js';
import { memberAttendancePct } from './parish-life-shared.jsx';

/* Display only: an empty twin falls back to the other language (never when saving). */
const L = (en, ar) => t(en || ar, ar || en);

const MINISTRY_ROLES = [
  ['President', 'رئيس'],
  ['Vice President', 'نائب رئيس'],
  ['Secretary', 'أمين السرّ'],
  ['Treasurer', 'أمين الصندوق'],
  ['Responsible of Apostolic Mission', 'وكيل الرسالة'],
  ['Responsible for Christian Education', 'وكيل التنشئة والثقافة المسيحية'],
  ['Social Media Manager', 'وكيل الإعلام'],
  ['Consultant', 'مستشار'],
  ['Advisor', 'موجّه'],
  ['Group Monitor', 'مسؤول فريق'],
  ['Trainer', 'مدرّب في معهد التنشئة والتدريب'],
  ['Trainee', 'طالب في معهد التنشئة والتدريب'],
  ['Member', 'عضو']
];

const VTABS = () => [
  ['', 'Who serves', 'من يخدم'],
  ['people', 'Volunteers', 'المتطوّعون', VOLUNTEERS.length],
  ['sheets', 'Sign-up sheets', 'لوائح التطوّع', SIGNUP_SHEETS.length],
  ['hours', 'Hours', 'الساعات']
];

export function volunteers(tab = '') {
  if (is('leader')) {
    const managed = GROUPS,
      unique = [...new Set(managed.flatMap(g => groupInfo(g.id).roster.map(r => r.p)))];
    const held = managed.flatMap(g => groupInfo(g.id).meetings.filter(m => m.done));
    return (
      <>
        <PageHead
          crumbs={[{ label: L('My ministry', 'خدمتي') }, { label: L('Volunteers', 'المتطوّعون') }]}
          title={L('Ministry volunteers', 'متطوعو الخدمة')}
          sub={L('Members and attendance in the groups you lead.', 'الأعضاء والحضور في المجموعات التي تقودها.')}
        />
        <div className="stats" style={{ margin: '20px 0' }}>
          <Stat k={L('Members', 'الأعضاء')} v={unique.length} d={L('across my groups', 'في مجموعاتي')} />{' '}
          <Stat k={L('Groups', 'المجموعات')} v={managed.length} d={L('I lead', 'أقودها')} />{' '}
          <Stat k={L('Meetings held', 'اجتماعات أُقيمت')} v={held.length} d={L('across my groups', 'في مجموعاتي')} />
        </div>{' '}
        {nodesOr(
          managed.map((g, k) => {
            const d = groupInfo(g.id);
            return (
              <Panel
                key={k}
                title={L(g.name, g.ar)}
                more={
                  <>
                    <a className="btn btn-secondary btn-dense" href={`#/groups/${g.id}/roster`}>
                      {L('Open roster', 'افتح اللائحة')}
                    </a>{' '}
                    <button className="btn btn-primary btn-dense" data-leader-add={g.id}>
                      {L('Add member', 'إضافة عضو')}
                    </button>
                  </>
                }
              >
                <div className="toolbar">
                  <b>{L('Role assignments', 'إسناد الأدوار')}</b>
                  <button className="btn btn-primary btn-dense" data-role-assign={g.id}>
                    <Icon name="plus" size={15} />
                    {L('Assign role', 'إسناد دور')}
                  </button>
                </div>{' '}
                {d.roles.map(([pid, en, ar], i) => (
                  <div key={i} className="listrow">
                    <span className="grow">
                      {L(person(pid)?.lat || pid, person(pid)?.ar || pid)}
                      <small>{L(en, ar)}</small>
                    </span>
                    <button
                      className="btn-icon"
                      data-role-remove={`${g.id}|${i}`}
                      aria-label={L('Remove assignment', 'إزالة الإسناد')}
                    >
                      <Icon name="trash" size={16} />
                    </button>
                  </div>
                ))}{' '}
                <div className="divider" />
                <Table
                  cols={[
                    { label: L('Member', 'العضو') },
                    { label: L('Role', 'الدور') },
                    { label: L('Attendance', 'الحضور'), cls: 'num' }
                  ]}
                  rows={d.roster.map(r => ({
                    cells: [
                      L(person(r.p)?.lat || r.p, person(r.p)?.ar || r.p),
                      L(r.role, r.roleAr),
                      memberAttendancePct(d.meetings, r.p)
                    ]
                  }))}
                />
              </Panel>
            );
          }),
          <Empty
            glyph="groups"
            title={L('No groups assigned', 'لا مجموعات مخصصة')}
            body={L('Ask the parish office to assign a ministry.', 'اطلب من مكتب الرعية تخصيص خدمة.')}
          />
        )}
      </>
    );
  }
  const head = (
    <>
      <PageHead
        crumbs={[{ label: L('Parish life', 'حياة الرعية') }, { label: L('Volunteers', 'المتطوّعون') }]}
        title={L('Volunteers', 'المتطوّعون')}
        sub={L(
          'Who serves at each upcoming event. Volunteers answer in their member portal.',
          'من يخدم في كل حدث قادم. يجيب المتطوّعون من بوابة العضو.'
        )}
        actions={
          <>
            <button className="btn btn-secondary" data-vol-place="" onClick={() => placeForm()}>
              <Icon name="plus" size={17} />
              {L('New place', 'مركز جديد')}
            </button>{' '}
            <button className="btn btn-primary" data-vol-assign="" onClick={() => assignForm()}>
              <Icon name="plus" size={17} />
              {L('Assign a volunteer', 'إسناد متطوّع')}
            </button>
          </>
        }
      />
      <TabBar base="volunteers" items={VTABS()} active={tab} />
    </>
  );
  if (tab === 'people')
    return (
      <>
        {head}
        <div className="tabbody">
          {(() => {
            const miss = VOLUNTEERS.filter(v => v.clearance === 'missing').length,
              exp = VOLUNTEERS.filter(v => v.clearance === 'expiring').length;
            return miss || exp ? (
              <C.InlineAlert
                tone="warning"
                title={L(
                  `${miss} clearance${miss === 1 ? ' is' : 's are'} missing and ${exp} expire${exp === 1 ? 's' : ''} within 30 days`,
                  `${miss} إفادة ناقصة و${exp} تنتهي خلال ٣٠ يوماً`
                )}
                body={L(
                  'Anyone without a valid safeguarding clearance cannot be scheduled to a team that works with children.',
                  'من لا يحمل إفادة حماية سارية لا يمكن إسناده إلى فريق يعمل مع الأطفال.'
                )}
              />
            ) : (
              ''
            );
          })()}{' '}
          <div>
            <Table
              cols={[
                { label: L('Volunteer', 'المتطوّع'), sort: true },
                { label: L('Skills', 'المهارات'), cls: 'hide-sm' },
                { label: L('Available', 'التوفّر'), cls: 'hide-md' },
                { label: L('Safeguarding', 'الحماية'), cls: 'shrink' },
                { label: L('Hours', 'الساعات'), cls: 'num', sort: true },
                { label: '', cls: 'shrink' }
              ]}
              rows={VOLUNTEERS.map(v => ({
                cells: [
                  <Who p={person(v.p)} />,
                  <span className="row" style={{ gap: '4px', flexWrap: 'wrap' }}>
                    {(isAr() ? v.skillsAr : v.skills).map((s, i) => (
                      <span key={i} className="chip">
                        {s}
                      </span>
                    ))}
                  </span>,
                  <span className="dim t-caption">{v.avail.join(' · ')}</span>,
                  v.clearance === 'valid' ? (
                    <Pill label={L('Valid', 'سارية')} tone="success" />
                  ) : v.clearance === 'expiring' ? (
                    <Pill label={L('Expiring', 'تنتهي قريباً')} tone="warning" mark="st-wait" />
                  ) : v.clearance === 'missing' ? (
                    <Pill label={L('Missing', 'ناقصة')} tone="danger" />
                  ) : (
                    <span className="dimmer">—</span>
                  ),
                  <span className="num">{v.hours}</span>,
                  <span className="row" style={{ gap: '6px', justifyContent: 'flex-end' }}>
                    <button className="btn btn-secondary btn-dense" data-vol={v.p}>
                      {L('Open', 'فتح')}
                    </button>
                    {CR.recBtn('volunteer', v.p)}
                  </span>
                ]
              }))}
              empty={
                <Empty
                  glyph="vol"
                  title={L('No volunteers yet', 'لا متطوّعين بعد')}
                  body={L(
                    'People appear here once they are assigned to a volunteer place.',
                    'يظهر الأشخاص هنا بعد إسنادهم إلى مركز تطوّع.'
                  )}
                />
              }
            />
          </div>{' '}
          <p className="t-caption dim" style={{ marginTop: '16px' }}>
            {L(
              'A high load is flagged for a human to look at. ParishLife does not diagnose burnout and never penalises anyone automatically.',
              'يُعلَّم العبء المرتفع لينظر فيه إنسان. ولا يشخّص «حياة الرعية» الإنهاك ولا يعاقب أحداً تلقائياً.'
            )}
          </p>
        </div>
      </>
    );
  if (tab === 'sheets')
    return (
      <>
        {head}
        <div className="tabbody">
          <div className="toolbar">
            <button className="btn btn-secondary" data-act="rec-new:sheet" style={{ marginInlineStart: 'auto' }}>
              <Icon name="plus" size={17} />
              {L('New sign-up sheet', 'لائحة تطوّع جديدة')}
            </button>
          </div>{' '}
          {SIGNUP_SHEETS.length ? (
            ''
          ) : (
            <Empty
              glyph="vol"
              title={L('No sign-up sheets', 'لا لوائح تطوّع')}
              body={L(
                'Open one when the parish needs hands for a date — readers, servers, a lunch team.',
                'افتح واحدة حين تحتاج الرعية إلى أيادٍ لموعد — قرّاء، خدّام، فريق غداء.'
              )}
            />
          )}{' '}
          {SIGNUP_SHEETS.map((s, i) => (
            <section key={i} className="panel">
              <div className="panel-b">
                <div className="row" style={{ gap: '12px', flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: '200px' }}>
                    <b style={{ font: '600 15px/21px var(--sans)' }}>{L(s.what, s.whatAr)}</b>{' '}
                    <div className="t-caption dim" style={{ marginTop: '3px' }}>
                      {L('closes', 'يقفل')} {fmtDate(s.deadline)}
                    </div>
                  </div>{' '}
                  {s.taken >= s.slots ? (
                    <Status k="ready" />
                  ) : (
                    <Pill label={`${s.slots - s.taken} ${L('left', 'متبقٍ')}`} tone="warning" />
                  )}
                  {CR.recBtn('sheet', s.id)}
                </div>{' '}
                <span className="meter" style={{ marginTop: '12px' }}>
                  <i style={css(`width:${Math.round((s.taken / s.slots) * 100)}%`)} />
                </span>{' '}
                <div className="row" style={{ gap: '8px', marginTop: '14px' }}>
                  <span className="t-caption dim">
                    {s.taken} / {s.slots} {L('places taken', 'مركزاً مأخوذاً')}
                  </span>{' '}
                  <button
                    className="btn btn-secondary btn-dense"
                    style={{ marginInlineStart: 'auto' }}
                    data-act={`sheet-open:${s.id}`}
                  >
                    {L('Manage participants', 'إدارة المشاركين')}
                  </button>{' '}
                  <button className="btn btn-primary btn-dense" data-act={`sheet-open:${s.id}`}>
                    {L('Open sheet', 'فتح اللائحة')}
                  </button>
                </div>
              </div>
            </section>
          ))}
        </div>
      </>
    );
  if (tab === 'hours')
    return (
      <>
        {head}
        <div style={{ marginTop: '20px' }} className="splitview">
          <Panel title={L('Service hours, this year', 'ساعات الخدمة، هذه السنة')}>
            <C.BarChart
              rows={VOLUNTEERS.map(v => ({
                label: isAr() ? person(v.p).ar : person(v.p).lat,
                v: v.hours,
                max: 140,
                text: `${v.hours} h`
              }))}
            />
          </Panel>{' '}
          <div className="sidecol">
            <Panel title={L('Recognition', 'التقدير')}>
              <p className="t-body dim" style={{ fontSize: '14px' }}>
                {L(
                  'Optional and never automatic. A parish can thank people; ParishLife will not rank them.',
                  'اختياري وغير تلقائي أبداً. تستطيع الرعية أن تشكر؛ ولن يرتّب «حياة الرعية» أحداً.'
                )}
              </p>{' '}
              <button className="btn btn-secondary btn-dense" style={{ marginTop: '12px' }} data-act="print">
                {L('Print thank-you cards', 'طباعة بطاقات شكر')}
              </button>
            </Panel>
          </div>
        </div>
      </>
    );

  /* Who serves: the upcoming places by date, then by event; each place with its people and what is next. */
  const places = upcoming();
  const days = [];
  for (const s of places) {
    const key = new Date(s.startsAt).toLocaleDateString('sv-SE');
    let d = days.at(-1);
    if (!d || d.key !== key) days.push((d = { key, at: s.startsAt, events: [] }));
    const ek = `${s.what}|${s.startsAt}|${s.location}`;
    let e = d.events.at(-1);
    if (!e || e.key !== ek) d.events.push((e = { key: ek, s, places: [] }));
    e.places.push(s);
  }
  const team = places.flatMap(s => s.team);
  const confirmed = s => s.team.filter(a => a.status === 'Confirmed').length;
  return (
    <>
      {head}
      <div className="stats" style={{ margin: '20px 0 24px' }}>
        <Stat k={L('Upcoming places', 'المراكز القادمة')} v={places.length} d={L('roles to fill', 'أدوار للتغطية')} />{' '}
        <Stat
          k={L('Confirmed', 'مؤكَّد')}
          v={team.filter(a => a.status === 'Confirmed').length}
          d={L('people serving', 'أشخاص يخدمون')}
        />{' '}
        <Stat
          k={L('Still needed', 'ما زال مطلوباً')}
          v={places.reduce((n, s) => n + Math.max(0, s.slots - confirmed(s)), 0)}
          d={L('places without a confirmed person', 'مراكز بلا شخص مؤكَّد')}
        />{' '}
        <Stat
          k={L('Waiting for you', 'بانتظارك')}
          v={team.filter(a => ['AwaitingConfirmation', 'CancellationRequested'].includes(a.status)).length}
          d={L('to confirm or release', 'للتأكيد أو الإعفاء')}
        />
      </div>{' '}
      {days.length ? (
        days.map(d => (
          <Panel key={d.key} title={fmtLong(d.at)} tight={true}>
            {d.events.map(e => (
              <div key={e.key} className="vol-event">
                <div className="vol-event-h">
                  <b>{L(e.s.what, e.s.whatAr)}</b>
                  <span className="t-caption dim">
                    {[clock(e.s.startsAt), e.s.location].filter(Boolean).join(' · ')}
                  </span>
                </div>
                {e.places.map(s => (
                  <div key={s.id} className="listrow vol-place" data-place={s.id}>
                    <span className="vol-place-what">
                      <b>{s.position}</b>
                      <small>
                        {ministryName(s)} ·{' '}
                        {L(`${confirmed(s)} of ${s.slots} confirmed`, `${confirmed(s)} من ${s.slots} مؤكَّد`)}
                      </small>
                    </span>
                    <span className="vol-team">
                      {s.team.length ? (
                        s.team.map(a => <Serving key={a.id} s={s} a={a} />)
                      ) : (
                        <span className="t-caption dim">{L('No one assigned yet', 'لم يُسند أحد بعد')}</span>
                      )}
                    </span>
                    <span className="vol-place-act">
                      {s.status === 'Open' ? (
                        <button
                          className="btn btn-primary btn-dense"
                          data-vol-assign={s.id}
                          onClick={() => assignForm(s.id)}
                        >
                          <Icon name="plus" size={15} />
                          {L('Assign', 'إسناد')}
                        </button>
                      ) : s.status === 'Draft' ? (
                        <button
                          className="btn btn-secondary btn-dense"
                          onClick={e =>
                            step(
                              e.currentTarget,
                              () => sheetAction(s, 'open'),
                              L('Opened for volunteers', 'فُتح للمتطوّعين'),
                              s.ministryId
                            )
                          }
                        >
                          {L('Open for volunteers', 'فتحه للمتطوّعين')}
                        </button>
                      ) : (
                        <span className="t-caption dim">{L('Closed to new volunteers', 'مغلق أمام متطوّعين جدد')}</span>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </Panel>
        ))
      ) : (
        <Empty
          glyph="vol"
          title={L('No upcoming volunteer places', 'لا مراكز تطوّع قادمة')}
          body={L(
            'A volunteer place is an event, a role and how many people it needs. None is coming up in the ministries you coordinate.',
            'مركز التطوّع هو حدث ودور وعدد الأشخاص المطلوبين. لا شيء قادم في الخدمات التي تنسّقها.'
          )}
        />
      )}{' '}
      <C.InlineAlert
        tone="info"
        title={L('How assigning works', 'كيف يتمّ الإسناد')}
        body={L(
          'New place adds an event, a role and how many people it needs. Assign invites a current member of that place’s ministry; they answer in their member portal, and once they accept, confirm them here. No reminder is sent outside ParishLife.',
          '«مركز جديد» يضيف حدثاً ودوراً وعدد الأشخاص المطلوبين. الإسناد يدعو عضواً حالياً في خدمة ذلك المركز؛ يجيب من بوابة العضو، وبعد قبوله أكّده هنا. لا يُرسَل أي تذكير خارج ParishLife.'
        )}
      />
    </>
  );
}

/* ---------- who serves: helpers, a person on a place, and the forms ---------- */

/* The places still to come, in time order (a place without a time sorts last). */
const upcoming = () =>
  SIGNUP_SHEETS.filter(s => s.startsAt && Date.parse(s.endsAt || s.startsAt) >= Date.now()).sort(
    (a, b) =>
      a.startsAt.localeCompare(b.startsAt) ||
      String(a.what).localeCompare(String(b.what)) ||
      String(a.position).localeCompare(String(b.position))
  );
const clock = at => new Date(at).toLocaleTimeString(isAr() ? 'ar' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
const ministryName = s => L(group(s.ministryId)?.name || '', group(s.ministryId)?.ar || '');
const nameOf = id =>
  person(id) ? L(person(id).lat, person(id).ar) : L('Someone not listed in People', 'شخص غير مدرج في السجل');
const placeLabel = s =>
  `${fmtDate(s.startsAt)} ${clock(s.startsAt)} · ${L(s.what, s.whatAr)} · ${s.position} (${ministryName(s)})`;

/* each answer the API records, in plain words, with its tone */
const SERVING = {
  Invited: ['Invited, waiting for their answer', 'مدعوّ، بانتظار ردّه', 'warning'],
  AwaitingConfirmation: ['Accepted, confirm it', 'قَبِل، أكّد الإسناد', 'warning'],
  Confirmed: ['Confirmed', 'مؤكَّد', 'success'],
  CancellationRequested: ['Asked to step down', 'طلب الانسحاب', 'warning'],
  Declined: ['Declined', 'اعتذر', 'danger'],
  Completed: ['Served', 'خدم', 'success']
};

/* After a change the API accepted: read the place's group again (not the whole parish, about 130 requests: I-30), so the
   page shows what is stored. */
async function reload(done, ministryId) {
  await readAgain(GROUP_KEYS, { ministryId }).catch(e =>
    toast(L('The page could not reload', 'تعذّر تحديث الصفحة'), e.message, 'warning')
  );
  bus.refresh();
  toast(done, '', 'success');
}
/* One call from a button on the page; the button waits, and a refusal is shown with the API's words. */
async function step(button, call, done, ministryId) {
  button.disabled = true;
  try {
    await call();
  } catch (e) {
    button.disabled = false;
    return toast(L('Not done', 'لم يتم'), e.message, 'danger');
  }
  await reload(done, ministryId);
}

function Serving({ s, a }) {
  const [en, ar, tone] = SERVING[a.status] || [a.status, a.status, ''];
  return (
    <span className="vol-person" data-assignment={a.id}>
      <span className="grow">{nameOf(a.p)}</span>
      <Pill label={L(en, ar)} tone={tone} />
      {a.status === 'AwaitingConfirmation' ? (
        <button
          className="btn btn-secondary btn-dense"
          onClick={e =>
            step(e.currentTarget, () => volunteerAction(s, a, 'confirm'), L('Confirmed', 'أُكّد'), s.ministryId)
          }
        >
          {L('Confirm', 'تأكيد')}
        </button>
      ) : null}
      {a.status === 'CancellationRequested' ? (
        <button
          className="btn btn-secondary btn-dense"
          onClick={e =>
            step(e.currentTarget, () => volunteerAction(s, a, 'approve-cancel'), L('Released', 'أُعفي'), s.ministryId)
          }
        >
          {L('Release', 'إعفاء')}
        </button>
      ) : null}
      {['Invited', 'AwaitingConfirmation', 'Confirmed'].includes(a.status) ? (
        <button className="btn btn-ghost btn-dense" onClick={() => removeForm(s, a)}>
          {L('Remove', 'إزالة')}
        </button>
      ) : null}
    </span>
  );
}

/* Assign: choose the place, then search that ministry's current members (the API accepts no one else). Each person
   chosen is invited; they answer in their member portal. */
/* A new volunteer place (owner, 28 November 2026): a ministry the account coordinates, the event, the role, when, where and how
   many people; opened for volunteers at once unless kept as a draft. */
function placeForm() {
  const mine = GROUPS.filter(g => coordinates(g.id));
  if (!mine.length)
    return toast(
      L('No ministry to add a place to', 'لا خدمة لإضافة مركز إليها'),
      L(
        'You add places in the ministries whose volunteers you coordinate.',
        'تُضيف المراكز في الخدمات التي تنسّق متطوّعيها.'
      ),
      'warning'
    );
  const today = new Date().toISOString().slice(0, 10);
  openDrawer({
    title: L('New volunteer place', 'مركز تطوّع جديد'),
    sub: L(
      'An event, a role and how many people it needs. Then assign people, or let members sign up.',
      'حدث ودور وعدد الأشخاص المطلوبين. ثم أسنِد أشخاصاً، أو دع الأعضاء يسجّلون.'
    ),
    body: (
      <>
        <div className="formrow">
          <label className="label" htmlFor="vp_ministry">
            {L('Ministry', 'الخدمة')}
          </label>
          <Select id="vp_ministry">
            {mine.map(g => (
              <option key={g.id} value={g.id}>
                {L(g.name, g.ar || g.name)}
              </option>
            ))}
          </Select>
        </div>
        <C.Field label={L('Event', 'الحدث')} id="vp_title" req={true} max={300} />
        <C.Field
          label={L('Event in Arabic (optional)', 'الحدث بالعربية (اختياري)')}
          id="vp_titleAr"
          dir="rtl"
          max={300}
        />
        <C.Field
          label={L('Role (for example Reader, Usher, Choir)', 'الدور (مثلاً قارئ، مُرشد، جوقة)')}
          id="vp_position"
          req={true}
          max={200}
        />
        <div className="formgrid">
          <C.Field label={L('Date', 'التاريخ')} id="vp_date" type="date" req={true} value={today} />
          <C.Field label={L('People needed', 'عدد الأشخاص')} id="vp_capacity" type="number" req={true} value="2" />
          <C.Field label={L('From', 'من')} id="vp_from" type="time" req={true} value="10:00" />
          <C.Field label={L('To', 'إلى')} id="vp_to" type="time" req={true} value="11:30" />
        </div>
        <C.Field label={L('Where (optional)', 'المكان (اختياري)')} id="vp_location" max={300} />
        <C.Textarea
          label={L('What they need to know (optional)', 'ما يجب أن يعرفوه (اختياري)')}
          id="vp_requirements"
          max={2000}
        />
        <label className="check">
          <input type="checkbox" id="vp_self" />
          <span>{L('Members of the ministry may sign up themselves', 'يمكن لأعضاء الخدمة التسجيل بأنفسهم')}</span>
        </label>
        <label className="check">
          <input type="checkbox" id="vp_open" defaultChecked />
          <span>{L('Open it for volunteers now', 'افتحه للمتطوّعين الآن')}</span>
        </label>
        <p className="help-error" role="alert" id="vp_error" hidden></p>
      </>
    ),
    foot: (
      <>
        <button className="btn btn-secondary" data-close="">
          {L('Cancel', 'إلغاء')}
        </button>
        <button className="btn btn-primary" id="vp_go" style={{ marginInlineStart: 'auto' }}>
          {L('Add the place', 'إضافة المركز')}
        </button>
      </>
    ),
    onMount(el) {
      const value = id => el.querySelector('#' + id).value.trim(),
        error = el.querySelector('#vp_error'),
        go = el.querySelector('#vp_go');
      const say = text => {
        error.textContent = text;
        error.hidden = !text;
      };
      go.addEventListener('click', async () => {
        const capacity = Number(value('vp_capacity'));
        if (!value('vp_title') || !value('vp_position') || !value('vp_date') || !value('vp_from') || !value('vp_to'))
          return say(L('Fill in the event, the role, the date and the times.', 'املأ الحدث والدور والتاريخ والأوقات.'));
        if (value('vp_to') <= value('vp_from'))
          return say(L('The end time comes after the start.', 'وقت الانتهاء بعد وقت البدء.'));
        if (!(capacity >= 1 && capacity <= 500)) return say(L('Between 1 and 500 people.', 'بين ١ و٥٠٠ شخص.'));
        say('');
        go.disabled = true;
        const ministryId = value('vp_ministry');
        try {
          await createPlace(
            ministryId,
            {
              title: value('vp_title'),
              titleAr: value('vp_titleAr'),
              position: value('vp_position'),
              date: value('vp_date'),
              from: value('vp_from'),
              to: value('vp_to'),
              location: value('vp_location'),
              capacity,
              selfSignup: el.querySelector('#vp_self').checked,
              requirements: value('vp_requirements')
            },
            el.querySelector('#vp_open').checked
          );
        } catch (e) {
          go.disabled = false;
          return say(e.message);
        }
        closeOverlays();
        await reload(L('Place added', 'أُضيف المركز'), ministryId);
      });
    }
  });
}

function assignForm(placeId = '') {
  const open = upcoming().filter(s => s.status === 'Open');
  if (!open.length)
    return toast(
      L('No place is open for volunteers', 'لا مركز مفتوح للمتطوّعين'),
      L('Open a place first, on its row.', 'افتح مركزاً أولاً، من سطره.'),
      'warning'
    );
  const chosenPlace = () => open.find(s => s.id === document.getElementById('va_place')?.value) || open[0];
  const candidates = s => {
    const there = new Set(s.team.filter(a => a.status !== 'Declined').map(a => a.p));
    return groupInfo(s.ministryId)
      .roster.filter(r => !there.has(r.p))
      .map(r => person(r.p) || { id: r.p, lat: r.p, ar: r.p });
  };
  openDrawer({
    title: L('Assign a volunteer', 'إسناد متطوّع'),
    sub: L(
      'Each person chosen is invited and answers in their member portal; then you confirm them.',
      'كل شخص يُختار يُدعى ويجيب من بوابة العضو؛ ثم تؤكّده أنت.'
    ),
    body: (
      <>
        <div className="formrow">
          <label className="label" htmlFor="va_place">
            {L('Place (event and role)', 'المركز (الحدث والدور)')}
          </label>
          <Select id="va_place" defaultValue={open.some(s => s.id === placeId) ? placeId : open[0].id}>
            {open.map(s => (
              <option key={s.id} value={s.id}>
                {placeLabel(s)}
              </option>
            ))}
          </Select>
        </div>{' '}
        <PeopleSearch
          id="va_people"
          label={L('Who serves', 'من يخدم')}
          req
          help={L(
            'Only current members of that place’s ministry can serve there.',
            'وحدهم الأعضاء الحاليون في خدمة ذلك المركز يمكنهم الخدمة فيه.'
          )}
          search={(q, cursor) => searchList(candidates(chosenPlace()))(q, cursor)}
        />
        <p className="help-error" role="alert" id="va_error" hidden></p>
      </>
    ),
    foot: (
      <>
        <button className="btn btn-secondary" data-close="">
          {L('Cancel', 'إلغاء')}
        </button>
        <button className="btn btn-primary" id="va_go" style={{ marginInlineStart: 'auto' }}>
          {L('Assign', 'إسناد')}
        </button>
      </>
    ),
    onMount(el) {
      const go = el.querySelector('#va_go'),
        error = el.querySelector('#va_error');
      const say = text => {
        error.textContent = text;
        error.hidden = !text;
      };
      go.addEventListener('click', async () => {
        const s = chosenPlace(),
          ids = selectedIds(el.querySelector('#va_people'));
        if (!ids.length) return say(L('Search and choose at least one person.', 'ابحث واختر شخصاً واحداً على الأقل.'));
        say('');
        go.disabled = true;
        let invited = 0;
        try {
          for (const id of ids) {
            await inviteVolunteer(s, id);
            invited += 1;
          }
        } catch (e) {
          go.disabled = false;
          say((invited ? L(`${invited} invited. Then: `, `دُعي ${invited}. ثم: `) : '') + e.message);
          if (invited)
            readAgain(GROUP_KEYS, { ministryId: s.ministryId }).then(
              () => bus.refresh(),
              () => {}
            );
          return;
        }
        closeOverlays();
        await reload(L(`${invited} invited`, `دُعي ${invited}`), s.ministryId);
      });
    }
  });
}

/* Remove someone from a place: the API needs the reason. */
function removeForm(s, a) {
  openModal({
    title: L('Remove from this place?', 'إزالة من هذا المركز؟'),
    body: (
      <>
        <p>
          <b>{nameOf(a.p)}</b> · {s.position} · {fmtLong(s.startsAt)}
        </p>
        <C.Textarea label={L('Reason', 'السبب')} id="vr_reason" max={400} />
        <p className="help-error" role="alert" id="vr_error" hidden></p>
      </>
    ),
    foot: (
      <>
        <button className="btn btn-secondary" data-close="">
          {L('Keep them', 'إبقاؤه')}
        </button>
        <button className="btn btn-danger" id="vr_go" style={{ marginInlineStart: 'auto' }}>
          {L('Remove', 'إزالة')}
        </button>
      </>
    ),
    onMount(el) {
      const go = el.querySelector('#vr_go'),
        error = el.querySelector('#vr_error');
      go.addEventListener('click', async () => {
        const reason = el.querySelector('#vr_reason').value.trim();
        error.hidden = !!reason;
        if (!reason) return (error.textContent = L('Write the reason first.', 'اكتب السبب أولاً.'));
        go.disabled = true;
        try {
          await volunteerAction(s, a, 'cancel', reason);
        } catch (e) {
          go.disabled = false;
          error.textContent = e.message;
          error.hidden = false;
          return;
        }
        closeOverlays();
        await reload(L('Removed from the place', 'أُزيل من المركز'), s.ministryId);
      });
    }
  });
}

volunteers.mount = host => {
  if (is('leader')) {
    host
      .querySelectorAll('[data-leader-add]')
      .forEach(b => b.addEventListener('click', () => memberAdd(b.dataset.leaderAdd)));
    host
      .querySelectorAll('[data-role-assign]')
      .forEach(b => b.addEventListener('click', () => ministryRoleForm(b.dataset.roleAssign)));
    host.querySelectorAll('[data-role-remove]').forEach(b =>
      b.addEventListener('click', () => {
        const [gid, index] = b.dataset.roleRemove.split('|'),
          d = groupInfo(gid);
        d.roles.splice(Number(index), 1);
        bus.refresh();
      })
    );
    return;
  }
  host.querySelectorAll('[data-vol]').forEach(b => b.addEventListener('click', () => volDrawer(b.dataset.vol)));
};

function ministryRoleForm(gid) {
  const d = groupInfo(gid);
  openDrawer({
    title: L('Assign ministry role', 'إسناد دور في الخدمة'),
    sub: L(group(gid)?.name || '', group(gid)?.ar || ''),
    body: (
      <>
        <div className="formrow">
          <label className="label" htmlFor="role_name">
            {L('Role', 'الدور')}
          </label>
          <Select id="role_name">
            {MINISTRY_ROLES.map(([en, ar], i) => (
              <option key={i} value={en}>
                {L(en, ar)}
              </option>
            ))}
          </Select>
        </div>
        <div className="formrow">
          <label className="label" htmlFor="role_person">
            {L('Group member', 'عضو المجموعة')}
          </label>
          <Select id="role_person">
            {d.roster.map((r, i) => (
              <option key={i} value={r.p}>
                {L(person(r.p)?.lat || r.p, person(r.p)?.ar || r.p)}
              </option>
            ))}
          </Select>
        </div>
      </>
    ),
    foot: (
      <>
        <button className="btn btn-secondary" data-close="">
          {L('Cancel', 'إلغاء')}
        </button>
        <button className="btn btn-primary" id="role_save">
          {L('Assign', 'إسناد')}
        </button>
      </>
    ),
    onMount(el) {
      el.querySelector('#role_save').addEventListener('click', () => {
        const pid = el.querySelector('#role_person').value,
          en = el.querySelector('#role_name').value,
          ar = MINISTRY_ROLES.find(([name]) => name === en)?.[1] || en;
        if (!pid) return toast(L('Choose a group member', 'اختر عضواً من المجموعة'), '', 'warning');
        if (d.roles.some(([personId, role]) => personId === pid && role === en))
          return toast(L('Already assigned', 'الدور مسند مسبقاً'), '', 'warning');
        d.roles.push([pid, en, ar]);
        closeOverlays();
        bus.refresh();
        toast(L('Role assigned', 'أُسند الدور'), '', 'success');
      });
    }
  });
}

function volDrawer(id) {
  const v = VOLUNTEERS.find(x => x.p === id),
    p = person(id);
  if (!v || !p) return;
  openDrawer({
    title: isAr() ? p.ar : p.lat,
    sub: L('Volunteer record — skills, availability and eligibility', 'سجل متطوّع — المهارات والتوفّر والأهلية'),
    body: (
      <>
        <dl className="dl">
          <dt>{L('Skills', 'المهارات')}</dt>
          <dd>{(isAr() ? v.skillsAr : v.skills).join(', ')}</dd>
          <dt>{L('Available', 'التوفّر')}</dt>
          <dd>{v.avail.join(' · ')}</dd>
          <dt>{L('Training', 'التدريب')}</dt>
          <dd>{v.training.join(', ') || '—'}</dd>
          <dt>{L('Service hours', 'ساعات الخدمة')}</dt>
          <dd className="mono">{v.hours}</dd>
          <dt>{L('Assignments', 'الإسنادات')}</dt>
          <dd className="mono">{v.assignments}</dd>
        </dl>{' '}
        <div className="divider" />{' '}
        {v.clearance === 'valid' ? (
          <C.InlineAlert
            tone="success"
            title={L('Safeguarding clearance valid', 'إفادة الحماية سارية')}
            body={L(`Until ${fmtDate(v.until)}.`, `حتى ${fmtDate(v.until)}.`)}
          />
        ) : v.clearance === 'expiring' ? (
          <C.InlineAlert
            tone="warning"
            title={L('Clearance expires soon', 'الإفادة تنتهي قريباً')}
            body={L(
              `Expires ${fmtDate(v.until)}. Renew before the next rota.`,
              `تنتهي ${fmtDate(v.until)}. جدّدها قبل المناوبة التالية.`
            )}
          />
        ) : !v.clearance ? (
          <C.InlineAlert
            tone="info"
            title={L('Clearance is not recorded here', 'الإفادة غير مسجّلة هنا')}
            body={L(
              'ParishLife does not hold safeguarding clearances for volunteers yet.',
              'لا تحتفظ حياة الرعية بإفادات الحماية للمتطوّعين بعد.'
            )}
          />
        ) : (
          <C.InlineAlert
            tone="danger"
            title={L('No safeguarding clearance on file', 'لا إفادة حماية في الملف')}
            body={L(
              'Cannot be scheduled to any team that works with children.',
              'لا يمكن إسناده إلى أي فريق يعمل مع الأطفال.'
            )}
          />
        )}{' '}
        <p className="t-caption dim" style={{ marginTop: '14px' }}>
          {L(
            'Who may see this documentation is controlled separately from who may schedule the team.',
            'من يرى هذه المستندات يُضبط بمعزل عمّن يجدول الفريق.'
          )}
        </p>
      </>
    ),
    foot: (
      <>
        <button className="btn btn-danger-quiet" data-act={`rec-del:volunteer|${id}`}>
          <Icon name="trash" size={16} />
          {L('Remove', 'إزالة')}
        </button>{' '}
        <button className="btn btn-secondary" data-close="" style={{ marginInlineStart: 'auto' }}>
          {L('Close', 'إغلاق')}
        </button>{' '}
        <button className="btn btn-primary" data-act={`vol-edit:${id}`}>
          {L('Edit', 'تعديل')}
        </button>
      </>
    )
  });
}
