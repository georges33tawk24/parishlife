/* Purpose: a group's usual meetings as structured fields in the group form (owner, 2 December 2026): the days of the week (one or
   several), the time, how often (weekly, every two weeks, monthly) and an optional place. The API writes the English and Arabic texts
   members read from them, so nothing is typed twice.
   Main members: MeetingScheduleField (draws the fields inside #cf_schedule, as the record editor expects), readSchedule (what the
   fields hold: null when no day is ticked), scheduleProblem (the form's check), DAYS. */
import { t } from '../../../lib/i18n.js';
import { Select } from '../../ui/components.jsx';

const L = t;

export const DAYS = [
  ['Monday', 'Monday', 'الاثنين'],
  ['Tuesday', 'Tuesday', 'الثلاثاء'],
  ['Wednesday', 'Wednesday', 'الأربعاء'],
  ['Thursday', 'Thursday', 'الخميس'],
  ['Friday', 'Friday', 'الجمعة'],
  ['Saturday', 'Saturday', 'السبت'],
  ['Sunday', 'Sunday', 'الأحد']
];
const FREQUENCIES = [
  ['Weekly', 'Every week', 'كل أسبوع'],
  ['Biweekly', 'Every two weeks', 'كل أسبوعين'],
  ['Monthly', 'Once a month', 'مرة في الشهر']
];

/** The fields; `schedule` is the group's current one ({ days, time, frequency, place }) or null; `legacy` its older free text. */
export function MeetingScheduleField({ schedule, legacy = '' }) {
  const s = schedule || { days: [], time: '', frequency: 'Weekly', place: '' };
  return (
    <fieldset id="cf_schedule" className="formrow" style={{ gridColumn: '1/-1', border: 0, padding: 0, margin: 0 }}>
      <legend className="label">{L('Usual meetings', 'الاجتماعات المعتادة')}</legend>
      <div className="row" style={{ gap: '6px 16px', flexWrap: 'wrap' }} role="group" aria-label={L('Days', 'الأيام')}>
        {DAYS.map(([v, en, ar]) => (
          <label key={v} className="check" style={{ margin: 0 }}>
            <input type="checkbox" name="schedule-day" defaultValue={v} defaultChecked={s.days.includes(v)} />{' '}
            <span>{L(en, ar)}</span>
          </label>
        ))}
      </div>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,160px),1fr))',
          gap: '12px',
          marginTop: '12px'
        }}
      >
        <label className="formrow" style={{ margin: 0 }}>
          <span className="label">{L('Time', 'الوقت')}</span>
          <input className="input" type="time" name="schedule-time" defaultValue={s.time} step="300" />
        </label>
        <div className="formrow" style={{ margin: 0 }}>
          <label className="label" htmlFor="cf_schedule_frequency">
            {L('How often', 'كم مرة')}
          </label>
          <Select id="cf_schedule_frequency" name="schedule-frequency" defaultValue={s.frequency || 'Weekly'}>
            {FREQUENCIES.map(([v, en, ar]) => (
              <option key={v} value={v}>
                {L(en, ar)}
              </option>
            ))}
          </Select>
        </div>
        <label className="formrow" style={{ margin: 0 }}>
          <span className="label">
            {L('Place', 'المكان')} <span className="opt">{L('(optional)', '(اختياري)')}</span>
          </span>
          <input
            className="input"
            name="schedule-place"
            defaultValue={s.place || ''}
            maxLength="200"
            placeholder={L('For example: parish hall', 'مثلاً: قاعة الرعية')}
          />
        </label>
      </div>
      <span className="help">
        {legacy && !schedule
          ? L(
              `Until now: "${legacy}". Choose the days and time to replace it.`,
              `حتى الآن: «${legacy}». اختر الأيام والوقت لاستبداله.`
            )
          : L(
              'Members see it written in English and Arabic automatically. Leave every day unticked for no usual meeting.',
              'يراه الأعضاء مكتوباً بالعربية والإنكليزية تلقائياً. اترك الأيام كلها بلا تحديد إن لم يكن هناك اجتماع معتاد.'
            )}
      </span>
    </fieldset>
  );
}

/** What the fields hold: { days, time, frequency, place }, or null when no day is ticked. */
export function readSchedule(node) {
  const days = [...node.querySelectorAll('input[name="schedule-day"]:checked')].map(c => c.value);
  if (!days.length) return null;
  return {
    days,
    time: node.querySelector('input[name="schedule-time"]').value,
    frequency: node.querySelector('select[name="schedule-frequency"]').value || 'Weekly',
    place: node.querySelector('input[name="schedule-place"]').value.trim()
  };
}

/** The form's check: days ticked need a time. */
export const scheduleProblem = schedule =>
  schedule && !/^([01]\d|2[0-3]):[0-5]\d$/.test(schedule.time || '')
    ? L('Choose the meeting time.', 'اختر وقت الاجتماع.')
    : null;
