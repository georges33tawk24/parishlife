/* Purpose: a request's progress bar (owner, 2 December 2026): each step with its date and time, who took it (display name and role:
   the priest, the parish office, a super admin, the applicant) and, on the line joining two finished steps, the time between them
   ("2 days"). Who and when come from the request's own history (GET requests/{id}/progress); a failed read leaves the dates the case
   itself carries. Used by the member's request page and the office's case view.
   Main members: RequestSteps, elapsed (a duration in words, English or Arabic), roleText. */
import { useEffect, useState } from 'react';
import { t } from '../../../lib/i18n.js';
import { Icon } from '../../ui/ui.jsx';
import { getProgress } from '../../model/modules/requests.js';

const L = t;

/* Arabic counts take the dual and the plural forms: 1 يوم واحد, 2 يومان, 3–10 أيام, 11+ يومًا. */
const UNITS = {
  minute: ['minute', 'minutes', 'دقيقة واحدة', 'دقيقتان', 'دقائق', 'دقيقة'],
  hour: ['hour', 'hours', 'ساعة واحدة', 'ساعتان', 'ساعات', 'ساعة'],
  day: ['day', 'days', 'يوم واحد', 'يومان', 'أيام', 'يومًا'],
  month: ['month', 'months', 'شهر واحد', 'شهران', 'أشهر', 'شهرًا']
};
const count = (n, unit) => {
  const [one, many, ar1, ar2, arFew, arMany] = UNITS[unit];
  return L(`${n} ${n === 1 ? one : many}`, n === 1 ? ar1 : n === 2 ? ar2 : `${n} ${n <= 10 ? arFew : arMany}`);
};

/** The time between two moments in words: "under a minute", "45 minutes", "3 hours", "2 days", "4 months". */
export function elapsed(from, to) {
  const ms = new Date(to) - new Date(from);
  if (!Number.isFinite(ms) || ms < 0) return '';
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return L('under a minute', 'أقل من دقيقة');
  if (minutes < 60) return count(minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return count(hours, 'hour');
  const days = Math.floor(hours / 24);
  if (days < 60) return count(days, 'day');
  return count(Math.floor(days / 30), 'month');
}

/** Who took a step, by role; the applicant reads "You" on their own page. */
export const roleText = (role, self) =>
  ({
    Applicant: self ? L('You', 'أنت') : L('Applicant', 'مقدّم الطلب'),
    Requester: L('Requester', 'مقدّم الطلب'),
    Priest: L('Priest', 'الكاهن'),
    ParishOffice: L('Parish office', 'مكتب الرعية'),
    SuperAdmin: L('Super admin', 'المشرف العام')
  })[role] || role;

/* labels: the step names; actions: the API action completing each (stepActions); done: how many are finished; closed: the request
   ended before the last step; note(i, at): the line under a step (its moment, or what it waits for); self: the applicant's own page. */
export function RequestSteps({ requestId, labels, actions, done, closed, note, times = [], self = false }) {
  const [rows, setRows] = useState([]);
  useEffect(() => {
    let live = true;
    getProgress(requestId).then(
      list => live && setRows(list || []),
      () => live && setRows([])
    );
    return () => void (live = false);
  }, [requestId]);
  // the latest time each step's action was taken (a returned request can be accepted again)
  const taken = actions.map(action => rows.filter(row => row.action === action).at(-1) || null);
  const moment = i => (i < done ? taken[i]?.at || times[i] || '' : '');
  return (
    <ol className={`steps${closed ? ' closed' : ''}`}>
      {labels.map((label, i) => {
        const at = moment(i),
          before = i > 0 ? moment(i - 1) : '',
          gap = at && before ? elapsed(before, at) : '',
          by = i < done && taken[i] ? [taken[i].actorName, roleText(taken[i].actorRole, self)].filter(Boolean) : [],
          text = note(i, at);
        return (
          <li key={i} className={i < done ? 'done' : i === done && !closed ? 'now' : ''}>
            {gap ? (
              <span className="gap" title={L('Time between the two steps', 'الوقت بين الخطوتين')}>
                {gap}
              </span>
            ) : null}
            <span className="dot" aria-hidden="true">
              {i < done ? <Icon name="check" size={13} /> : i + 1}
            </span>
            <span className="step-text">
              <span className="lbl">{label}</span>
              {text ? <span className="when">{text}</span> : null}
              {by.length ? (
                <span className="who">
                  <bdi>{by[0]}</bdi>
                  {by[1] ? ` · ${by[1]}` : ''}
                </span>
              ) : null}
            </span>
            <span className="sr-only">
              {i < done
                ? L('done', 'منجز')
                : i === done && !closed
                  ? L('current step', 'الخطوة الحالية')
                  : L('not yet', 'لم يحن بعد')}
              {gap ? ` · ${L('after', 'بعد')} ${gap}` : ''}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
