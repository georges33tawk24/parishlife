/* Purpose: the archdiocese's liturgical calendar. The list of its versions with what can be done to each (edit and approve a
   draft; correct or withdraw an approved one), the editor of one version, and who may prepare drafts for the bishop. The days
   are typed or pasted from the archdiocese's own calendar: nothing is computed or suggested. Only the bishop (or a super admin
   in his place) approves, withdraws and names the people who prepare.
   An edit not saved yet is kept while the person looks at another page, and the browser asks before closing the tab.
   Main member: CalendarSection. */
import { useState } from 'react';
import { ListSkeleton, Pill, openDrawer, toast } from '../../ui/ui.jsx';
import { IconBtn, Select } from '../../ui/components.jsx';
import { DrawerForm } from '../../ui/forms.jsx';
import { session } from '../../model/api.js';
import * as D from '../../model/modules/archdiocese.js';
import { fmtDate, t } from '../../../lib/i18n.js';
import { useLoad } from './use-load.js';
import { L, Row, Rows, Section, Fields, openForm } from './workspace-forms.jsx';
import { AccountSearch, pickedAccount } from './appointment-fields.jsx';

const MAX_DAYS = 1000;
const statusPill = status => {
  const words = {
    Draft: [L('Draft', 'مسودة'), 'warning'],
    Approved: [L('Approved', 'معتمدة'), 'success'],
    Superseded: [L('Replaced', 'مستبدلة'), ''],
    Withdrawn: [L('Withdrawn', 'مسحوبة'), 'danger']
  }[status] || [status, ''];
  return <Pill label={words[0]} tone={words[1]} />;
};
const day = iso => fmtDate(iso && new Date(iso + 'T12:00:00'));

/* The one calendar being edited, kept outside the screen so leaving the page does not lose it: { account, archdiocese, value,
   saved }. Only the account that started it sees it again (a shared computer). */
let kept = null;
const mine = () => (kept && kept.account === session.accountUser?.id ? kept : null);
const dirty = () => !!mine() && JSON.stringify(kept.value) !== kept.saved;
if (typeof window !== 'undefined')
  window.addEventListener('beforeunload', ev => {
    if (!dirty()) return;
    ev.preventDefault();
    ev.returnValue = '';
  });

const blank = () => {
  const year = new Date().getFullYear() + 1;
  return {
    id: crypto.randomUUID(),
    version: null,
    rite: '',
    year: String(year),
    source: '',
    versionLabel: '',
    validFrom: `${year}-01-01`,
    validTo: `${year}-12-31`,
    allows: '',
    corrects: null,
    reason: '',
    days: []
  };
};
const fromRow = ({ value: c, version }) => ({
  id: c.id,
  version,
  rite: c.rite,
  year: String(c.year),
  source: c.source,
  versionLabel: c.versionLabel,
  validFrom: c.validFrom,
  validTo: c.validTo,
  allows: c.allowsParishExceptions ? 'true' : 'false',
  corrects: c.correctsCalendarId || null,
  reason: c.correctionReason || '',
  days: (c.entries || []).map(D.fromEntry)
});
const correctionOf = row => ({
  ...fromRow(row),
  id: crypto.randomUUID(),
  version: null,
  versionLabel: '',
  corrects: row.value.id,
  reason: ''
});

export function CalendarSection({ archdiocese }) {
  const { data, error, reload } = useLoad(() => D.listCalendars(archdiocese.id), [archdiocese.id]);
  const [, draw] = useState(0);
  const [viewing, setViewing] = useState(null);
  const editing = mine()?.archdiocese === archdiocese.id ? kept : null;
  const edit = value => {
    const start = () => {
      kept = { account: session.accountUser?.id, archdiocese: archdiocese.id, value, saved: JSON.stringify(value) };
      setViewing(null);
      draw(n => n + 1);
    };
    if (!dirty()) return start();
    openForm({
      title: L('Leave the unsaved calendar?', 'ترك الروزنامة غير المحفوظة؟'),
      intro: L(
        'Another calendar has changes that are not saved. Opening this one discards them.',
        'في روزنامة أخرى تغييرات غير محفوظة. فتح هذه يلغيها.'
      ),
      label: L('Discard them', 'إلغاؤها'),
      saved: '',
      fields: [],
      save: async () => start()
    });
  };
  const close = () => {
    kept = null;
    draw(n => n + 1);
  };
  const act = (row, action) => {
    const approve = action === 'approve';
    openForm({
      title: approve ? L('Approve the calendar', 'اعتماد الروزنامة') : L('Withdraw the calendar', 'سحب الروزنامة'),
      sub: `${row.value.rite} · ${row.value.year}`,
      intro: approve
        ? L(
            'Every parish website then shows these days. An approved calendar cannot be edited, only corrected by a new version.',
            'تعرض مواقع كل الرعايا هذه الأيام عندئذٍ. لا تُعدَّل الروزنامة المعتمدة، بل تُصحَّح بنسخة جديدة.'
          )
        : L(
            'Parish websites stop showing it at once. This cannot be undone.',
            'تتوقف مواقع الرعايا عن عرضها فوراً. لا يمكن التراجع عن ذلك.'
          ),
      label: approve ? L('Approve', 'اعتماد') : L('Withdraw', 'سحب'),
      saved: approve ? L('Calendar approved', 'اعتُمدت الروزنامة') : L('Calendar withdrawn', 'سُحبت الروزنامة'),
      fields: [
        {
          name: 'reason',
          label: approve ? L('Note (optional)', 'ملاحظة (اختيارية)') : L('Reason', 'السبب'),
          type: 'textarea',
          required: !approve
        }
      ],
      save: v => D.actCalendar(archdiocese.id, row.value.id, row.version, action, v.reason),
      done: reload
    });
  };
  if (editing)
    return (
      <Editor
        key={editing.value.id}
        archdiocese={archdiocese}
        draft={editing}
        redraw={() => draw(n => n + 1)}
        close={close}
        saved={reload}
      />
    );
  if (viewing)
    return (
      <Section
        title={`${viewing.value.rite} · ${viewing.value.year}`}
        actions={
          <button type="button" className="btn btn-secondary btn-dense" onClick={() => setViewing(null)}>
            {L('Back', 'رجوع')}
          </button>
        }
      >
        <p className="help">
          {viewing.value.versionLabel} · {viewing.value.source}
        </p>
        <Days days={(viewing.value.entries || []).map(D.fromEntry)} />
      </Section>
    );
  const button = (label, fn, kind = 'secondary') => (
    <button type="button" className={`btn btn-${kind} btn-dense`} onClick={fn}>
      {label}
    </button>
  );
  return (
    <>
      <Section
        title={L('Liturgical calendar', 'الروزنامة الطقسية')}
        actions={
          <button
            type="button"
            className="btn btn-primary btn-dense"
            data-calendar-new=""
            onClick={() => edit(blank())}
          >
            {L('New calendar', 'روزنامة جديدة')}
          </button>
        }
      >
        {error ? <p className="alert alert-danger">{error}</p> : null}
        {!data && !error ? <ListSkeleton /> : null}
        {data ? (
          <Rows
            head={[L('Calendar', 'الروزنامة'), L('Details', 'التفاصيل'), '']}
            empty={L('No calendar yet.', 'لا روزنامة بعد.')}
          >
            {data.map(row => {
              const c = row.value;
              return (
                <Row
                  key={c.id}
                  data-calendar={c.id}
                  title={
                    <>
                      {c.rite} · <bdi>{c.year}</bdi> {statusPill(c.status)}
                    </>
                  }
                  lines={[
                    c.versionLabel,
                    `${day(c.validFrom)} – ${day(c.validTo)} · ${c.entries.length} ${c.entries.length === 1 ? L('day', 'يوم') : L('days', 'أيام')}`,
                    c.correctionReason ? L('Correction: ', 'تصحيح: ') + c.correctionReason : '',
                    c.withdrawnReason ? L('Withdrawn: ', 'سُحبت: ') + c.withdrawnReason : ''
                  ]}
                  actions={
                    c.status === 'Draft' ? (
                      <>
                        {button(L('Edit', 'تعديل'), () => edit(fromRow(row)))}
                        {archdiocese.bishop && c.entries.length
                          ? button(L('Approve', 'اعتماد'), () => act(row, 'approve'), 'primary')
                          : null}
                      </>
                    ) : (
                      <>
                        {button(L('View', 'عرض'), () => setViewing(row))}
                        {c.status === 'Approved' ? button(L('Correct', 'تصحيح'), () => edit(correctionOf(row))) : null}
                        {c.status === 'Approved' && archdiocese.bishop
                          ? button(L('Withdraw', 'سحب'), () => act(row, 'withdraw'), 'ghost')
                          : null}
                      </>
                    )
                  }
                />
              );
            })}
          </Rows>
        ) : null}
      </Section>
      {archdiocese.bishop ? <Delegates archdiocese={archdiocese} /> : null}
    </>
  );
}

/* Who may prepare drafts for the bishop. */
function Delegates({ archdiocese }) {
  const { data, error, reload } = useLoad(() => D.getDelegates(archdiocese.id), [archdiocese.id]);
  const ids = (data?.delegates || []).map(d => d.accountId);
  const add = () =>
    openForm({
      title: L('Add a person', 'إضافة شخص'),
      sub: L('Prepares the calendar', 'يحضّر الروزنامة'),
      intro: L(
        'They prepare drafts; the bishop approves them. They need a verified account that signs in with an authenticator.',
        'يحضّر المسودات ويعتمدها المطران. يلزمه حساب موثّق يدخل بتطبيق المصادقة.'
      ),
      fields: [{ name: 'who', type: 'node', node: <AccountSearch archdioceseId={archdiocese.id} /> }],
      save: async v => D.saveDelegates(archdiocese.id, data.version, [...new Set([...ids, pickedAccount(v)])]),
      done: reload
    });
  const remove = d =>
    openForm({
      title: L('Remove', 'إزالة') + ' · ' + d.displayName,
      intro: L(
        'They can no longer prepare the calendar. The drafts they made stay.',
        'لن يتمكّن من تحضير الروزنامة بعد الآن. تبقى المسودات التي أعدّها.'
      ),
      label: L('Remove', 'إزالة'),
      fields: [],
      save: () =>
        D.saveDelegates(
          archdiocese.id,
          data.version,
          ids.filter(x => x !== d.accountId)
        ),
      done: reload
    });
  return (
    <Section
      title={L('People who prepare it', 'من يحضّرها')}
      actions={
        data && ids.length < 10 ? (
          <button type="button" className="btn btn-secondary btn-dense" data-delegate-add="" onClick={add}>
            {L('Add a person', 'إضافة شخص')}
          </button>
        ) : null
      }
    >
      {error ? <p className="alert alert-danger">{error}</p> : null}
      {data ? (
        <Rows
          head={[L('Name', 'الاسم'), '', '']}
          empty={L('Nobody yet. You can name up to 10 people.', 'لا أحد بعد. يمكنك تسمية حتى 10 أشخاص.')}
        >
          {data.delegates.map(d => (
            <Row
              key={d.accountId}
              data-delegate={d.accountId}
              title={d.displayName || L('Unknown account', 'حساب غير معروف')}
              actions={
                <button type="button" className="btn btn-ghost btn-dense" onClick={() => remove(d)}>
                  {L('Remove', 'إزالة')}
                </button>
              }
            />
          ))}
        </Rows>
      ) : null}
    </Section>
  );
}

const sorted = days => [...days].sort((a, b) => a.date.localeCompare(b.date));

/* One version: its details, then its days. */
function Editor({ archdiocese, draft, redraw, close, saved }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const v = draft.value;
  const put = part => {
    draft.value = { ...draft.value, ...part };
    redraw();
  };
  const unsaved = dirty();
  const save = async ev => {
    ev.preventDefault();
    const outside = v.days.filter(d => d.date < v.validFrom || d.date > v.validTo).length;
    if (outside)
      return setError(
        L(`${outside} of the days fall outside the dates above.`, `${outside} من الأيام خارج التاريخين أعلاه.`)
      );
    setBusy(true);
    setError('');
    const sent = v;
    try {
      const row = await D.saveCalendar(archdiocese.id, sent.id, {
        version: sent.version,
        rite: sent.rite,
        year: Number(sent.year),
        source: sent.source,
        versionLabel: sent.versionLabel,
        validFrom: sent.validFrom,
        validTo: sent.validTo,
        allowsParishExceptions: sent.allows === 'true',
        correctsCalendarId: sent.corrects,
        correctionReason: sent.corrects ? sent.reason : null,
        entries: sent.days.map(D.toEntry)
      });
      const now = fromRow(row);
      draft.saved = JSON.stringify(now);
      // what was typed while it was saving stays, as a change to the saved draft
      draft.value = draft.value === sent ? now : { ...draft.value, id: now.id, version: now.version };
      toast(L('Draft saved', 'حُفظت المسودة'), '', 'success');
      saved();
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };
  const leave = () => {
    if (!unsaved) return close();
    openForm({
      title: L('Leave without saving?', 'المغادرة دون حفظ؟'),
      intro: L('Your changes since the last save are lost.', 'تضيع تغييراتك منذ آخر حفظ.'),
      label: L('Leave', 'مغادرة'),
      saved: '',
      fields: [],
      save: async () => close()
    });
  };
  const text = (name, label, more = {}) => (
    <label className="formrow">
      <span className="label">{label}</span>
      <input
        className="input"
        name={name}
        value={v[name]}
        required
        onChange={ev => put({ [name]: ev.target.value })}
        {...more}
      />
    </label>
  );
  const dayForm = (old, index) =>
    openDrawer({
      title: old ? L('Edit the day', 'تعديل اليوم') : L('Add a day', 'إضافة يوم'),
      body: (
        <DayForm
          start={old}
          from={v.validFrom}
          to={v.validTo}
          save={d => {
            const days = old ? draft.value.days.map((x, n) => (n === index ? d : x)) : [...draft.value.days, d];
            put({ days: sorted(days) });
          }}
        />
      )
    });
  const paste = () =>
    openDrawer({
      title: L('Paste from a spreadsheet', 'لصق من جدول'),
      body: (
        <PasteForm
          from={v.validFrom}
          to={v.validTo}
          have={v.days}
          add={days => put({ days: sorted([...draft.value.days, ...days]) })}
        />
      )
    });
  const title = v.corrects
    ? L('Correct the calendar', 'تصحيح الروزنامة')
    : v.version
      ? L('Edit the draft', 'تعديل المسودة')
      : L('New calendar', 'روزنامة جديدة');
  return (
    <form onSubmit={save} data-calendar-editor="">
      <Section
        title={title}
        actions={
          <button type="button" className="btn btn-secondary btn-dense" onClick={leave}>
            {L('Back', 'رجوع')}
          </button>
        }
      >
        <div className="formgrid">
          {text('rite', L('Rite', 'الطقس'), { maxLength: 120, readOnly: !!v.corrects })}
          {text('year', L('Year', 'السنة'), {
            type: 'number',
            min: 1900,
            max: 2200,
            dir: 'ltr',
            readOnly: !!v.corrects
          })}
          {text('validFrom', L('First day', 'أول يوم'), { type: 'date' })}
          {text('validTo', L('Last day', 'آخر يوم'), { type: 'date', min: v.validFrom })}
          {text('source', L('Where the days come from', 'مصدر الأيام'), { maxLength: 500 })}
          {text('versionLabel', L('Version name', 'اسم النسخة'), { maxLength: 60 })}
          {v.corrects ? text('reason', L('What is corrected', 'ما الذي صُحِّح'), { maxLength: 1000 }) : null}
        </div>
        <fieldset className="choice-list">
          <legend className="label">
            {L('May a parish priest add his own feast days?', 'هل يمكن لكاهن الرعية إضافة أعياد خاصة برعيته؟')}
          </legend>
          <div className="toolbar u-mx-0">
            {[
              ['true', L('Yes', 'نعم')],
              ['false', L('No', 'لا')]
            ].map(([value, label]) => (
              <label key={value} className="check">
                <input
                  type="radio"
                  name="allows"
                  value={value}
                  required
                  checked={v.allows === value}
                  onChange={() => put({ allows: value })}
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
      </Section>
      <Section
        title={
          <>
            {L('Days', 'الأيام')} <span className="badge">{v.days.length}</span>
          </>
        }
        actions={
          <>
            <button type="button" className="btn btn-secondary btn-dense" data-day-paste="" onClick={paste}>
              {L('Paste from a spreadsheet', 'لصق من جدول')}
            </button>{' '}
            <button
              type="button"
              className="btn btn-secondary btn-dense"
              data-day-add=""
              disabled={v.days.length >= MAX_DAYS}
              onClick={() => dayForm(null)}
            >
              {L('Add a day', 'إضافة يوم')}
            </button>
          </>
        }
      >
        <Days
          days={v.days}
          onEdit={i => dayForm(v.days[i], i)}
          onRemove={i => put({ days: v.days.filter((_, n) => n !== i) })}
        />
      </Section>
      <div className="arch-foot arch-foot-bar">
        <button type="submit" className="btn btn-primary" disabled={busy || !unsaved} data-calendar-save="">
          {L('Save the draft', 'حفظ المسودة')}
        </button>
        <span className="help" role="status">
          {unsaved
            ? L('Changes not saved yet.', 'تغييرات غير محفوظة بعد.')
            : v.version
              ? L('All saved. The bishop approves it from the list.', 'كل شيء محفوظ. يعتمدها المطران من القائمة.')
              : ''}
        </span>
        <p className="help-error" role="alert">
          {error}
        </p>
      </div>
    </form>
  );
}

/* The days as a table, a month at a time once there are many. */
function Days({ days, onEdit, onRemove }) {
  const months = [...new Set(days.map(d => d.date.slice(0, 7)))];
  const [month, setMonth] = useState('');
  const many = days.length > 40;
  const picked = months.includes(month) ? month : many ? months[0] : '';
  const shown = days.map((d, i) => [d, i]).filter(([d]) => !picked || d.date.startsWith(picked));
  const monthName = m =>
    new Date(m + '-15T12:00:00').toLocaleDateString(t('en-GB', 'ar-LB'), { month: 'long', year: 'numeric' });
  return (
    <>
      {months.length > 1 ? (
        <div className="toolbar ws-bar u-mx-0">
          <label htmlFor="day-month">{L('Month', 'الشهر')}</label>
          <Select id="day-month" value={picked} onChange={ev => setMonth(ev.target.value)}>
            {many ? null : <option value="">{L('All', 'الكل')}</option>}
            {months.map(m => (
              <option key={m} value={m}>
                {monthName(m)}
              </option>
            ))}
          </Select>
        </div>
      ) : null}
      <Rows head={[L('Day', 'اليوم'), L('Details', 'التفاصيل'), '']} empty={L('No days yet.', 'لا أيام بعد.')}>
        {shown.map(([d, i]) => (
          <Row
            key={i}
            data-day={d.date}
            title={
              <>
                {d.displayColor ? <span className="arch-color" style={{ background: d.displayColor }} /> : null}
                {t(d.en || d.ar, d.ar || d.en)}
              </>
            }
            lines={[
              day(d.date),
              t(d.rank || d.rankAr, d.rankAr || d.rank),
              t(d.season || d.seasonAr, d.seasonAr || d.season)
            ]}
            actions={
              onEdit ? (
                <>
                  <button type="button" className="btn btn-ghost btn-dense" onClick={() => onEdit(i)}>
                    {L('Edit', 'تعديل')}
                  </button>
                  <IconBtn
                    type="button"
                    ico="trash"
                    label={L('Remove', 'إزالة') + ' · ' + t(d.en || d.ar, d.ar || d.en)}
                    onClick={() => onRemove(i)}
                  />
                </>
              ) : null
            }
          />
        ))}
      </Rows>
    </>
  );
}

function DayForm({ start, from, to, save }) {
  const [color, setColor] = useState(start?.displayColor || '');
  const optional = (name, label) => ({ name, label, value: start?.[name], required: false });
  return (
    <DrawerForm
      label={L('Done', 'تم')}
      save={async v => {
        if (!v.en.trim() && !v.ar.trim())
          throw new Error(L('Write its name in English or Arabic.', 'اكتب اسمه بالعربية أو الإنكليزية.'));
        if (!v.date || v.date < from || v.date > to)
          throw new Error(
            L(`Choose a date from ${day(from)} to ${day(to)}.`, `اختر تاريخاً من ${day(from)} إلى ${day(to)}.`)
          );
        save({
          date: v.date,
          ...Object.fromEntries(['en', 'ar', 'rank', 'rankAr', 'season', 'seasonAr'].map(k => [k, v[k].trim()])),
          displayColor: color
        });
      }}
    >
      <Fields
        fields={[
          { name: 'date', label: L('Date', 'التاريخ'), type: 'date', value: start?.date || from },
          optional('en', L('Name in English', 'الاسم بالإنكليزية')),
          optional('ar', L('Name in Arabic', 'الاسم بالعربية')),
          optional('rank', L('Rank in English (optional)', 'الرتبة بالإنكليزية (اختياري)')),
          optional('rankAr', L('Rank in Arabic (optional)', 'الرتبة بالعربية (اختياري)')),
          optional('season', L('Season in English (optional)', 'الزمن بالإنكليزية (اختياري)')),
          optional('seasonAr', L('Season in Arabic (optional)', 'الزمن بالعربية (اختياري)'))
        ]}
      />
      <label className="check">
        <input
          type="checkbox"
          checked={!!color}
          onChange={ev => setColor(ev.target.checked ? start?.displayColor || '#FFFFFF' : '')}
        />
        {L('Show a colour', 'إظهار لون')}
      </label>
      {color ? (
        <p>
          <input
            type="color"
            value={color}
            aria-label={L('Colour', 'اللون')}
            onChange={ev => setColor(ev.target.value.toUpperCase())}
          />
        </p>
      ) : null}
    </DrawerForm>
  );
}

function PasteForm({ from, to, have, add }) {
  const [text, setText] = useState('');
  const { days, bad } = D.parseDays(text, from, to);
  const fresh = days.filter((d, i) => ![...have, ...days.slice(0, i)].some(x => D.sameDay(x, d)));
  const again = days.length - fresh.length;
  const why = {
    date: L('the date is not clear', 'التاريخ غير واضح'),
    period: L('the date is outside the calendar', 'التاريخ خارج الروزنامة'),
    title: L('there is no name', 'لا اسم'),
    long: L('the text is too long', 'النص طويل جداً'),
    color: L('the colour must look like #AABBCC', 'اللون يجب أن يكون مثل #AABBCC')
  };
  return (
    <DrawerForm
      label={fresh.length ? L(`Add ${fresh.length} days`, `إضافة ${fresh.length} أيام`) : L('Add', 'إضافة')}
      buttonProps={{ 'data-paste-add': '', ...(fresh.length ? {} : { disabled: true }) }}
      save={async () => {
        if (have.length + fresh.length > MAX_DAYS)
          throw new Error(L(`A calendar holds up to ${MAX_DAYS} days.`, `تتّسع الروزنامة لـ${MAX_DAYS} يوم كحد أقصى.`));
        add(fresh);
      }}
    >
      <p className="help">
        {L(
          'Copy the rows from Excel or Google Sheets and paste them here. The columns, in this order: date, name in English, name in Arabic, rank, rank in Arabic, season, season in Arabic, colour. Only the date and one name are needed.',
          'انسخ الصفوف من Excel أو Google Sheets والصقها هنا. الأعمدة بهذا الترتيب: التاريخ، الاسم بالإنكليزية، الاسم بالعربية، الرتبة، الرتبة بالعربية، الزمن، الزمن بالعربية، اللون. يكفي التاريخ واسم واحد.'
        )}
      </p>
      <p className="help">
        {L(
          'Write dates day first, like 6/1/2027 for 6 January.',
          'اكتب التاريخ باليوم أولاً، مثل 6/1/2027 لـ6 كانون الثاني.'
        )}
      </p>
      <label className="formrow">
        <span className="label">{L('The rows', 'الصفوف')}</span>
        <textarea
          className="textarea arch-paste"
          rows="12"
          dir="auto"
          value={text}
          onChange={ev => setText(ev.target.value)}
        />
      </label>
      <div role="status">
        {text.trim() ? (
          <p className="help">
            {L(`${fresh.length} days found.`, `${fresh.length} أيام وُجدت.`)}{' '}
            {again ? L(`${again} already in the calendar.`, `${again} موجودة في الروزنامة.`) : ''}
          </p>
        ) : null}
        {bad.length ? (
          <ul className="arch-bad">
            {bad.slice(0, 8).map(b => (
              <li key={b.line}>
                {L('Line', 'السطر')} {b.line}: {why[b.why]}
              </li>
            ))}
            {bad.length > 8 ? <li>{L(`and ${bad.length - 8} more`, `و${bad.length - 8} غيرها`)}</li> : null}
          </ul>
        ) : null}
      </div>
    </DrawerForm>
  );
}
