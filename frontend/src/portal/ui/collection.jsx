/* Shared collection controls: the month, week and list calendar every schedule uses.
   Main members: CalendarView. A month day keeps a fixed height (a few events, then "+N more"); the day's
   button opens all its events in the side panel. The list shows the chosen month, one card per day.
   Filtering happens before paging; the list pages itself like any other collection. */
import { Fragment, useEffect } from 'react';
import { t, isAr } from '../../lib/i18n.js';
import { Paged, openDrawer } from './ui.jsx';
import { useRedraw } from '../shell/version.js';

const dayKey = date =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const SHOWN = 3; // events a month day shows; with more, it shows one fewer and "+N more"

/* The days a state shows: a week (Sunday to Saturday) or a month (the list too). The month grid adds the
   days of the months on either side that complete its first and last weeks; first and last cover those. */
function periodOf(state) {
  const mode = state.mode || 'month',
    anchor = new Date(`${state.date || dayKey(new Date())}T12:00:00`),
    y = anchor.getFullYear(),
    m = anchor.getMonth();
  if (mode === 'week') {
    const start = new Date(y, m, anchor.getDate() - anchor.getDay());
    const last = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    return { mode, anchor, start, end: last, offset: 0, count: 7, first: dayKey(start), last: dayKey(last) };
  }
  const start = new Date(y, m, 1),
    end = new Date(y, m + 1, 0),
    offset = mode === 'month' ? start.getDay() : 0,
    count = mode === 'month' ? Math.ceil((end.getDate() + offset) / 7) * 7 : 0;
  return {
    mode,
    anchor,
    start,
    end,
    offset,
    count,
    first: dayKey(new Date(y, m, 1 - offset)),
    last: dayKey(count ? new Date(y, m, count - offset) : end)
  };
}

/** events: [{id, title, subtitle, date|d, time|t, to, place, status}]. state: {mode, date, query, filterDate},
    kept by the caller so the calendar comes back as it was left. onOpen(id) opens an event. onPeriod(first,
    last) is told the first and last day shown ("2026-11-29") whenever they change, so the caller can load them. */
export function CalendarView({ events, state, onOpen, onPeriod, printTitle = '' }) {
  const redraw = useRedraw();
  const set = patch => {
    Object.assign(state, patch);
    // a date filter belongs to the period it was chosen in: moving elsewhere drops it instead of hiding everything
    const shown = periodOf(state);
    if (state.filterDate && (state.filterDate < shown.first || state.filterDate > shown.last)) state.filterDate = '';
    redraw();
  };
  const p = periodOf(state),
    { mode } = p;
  useEffect(() => {
    onPeriod?.(p.first, p.last);
  }, [p.first, p.last]);
  const locale = isAr() ? 'ar-LB' : 'en-GB';
  const dateLabel =
    mode === 'week'
      ? `${p.start.toLocaleDateString(locale)} – ${p.end.toLocaleDateString(locale)}`
      : p.start.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
  const longDate = key =>
    // Western digits in the spoken label, matching the day number shown on the button (axe label-content-name-mismatch).
    new Date(key + 'T12:00:00').toLocaleDateString(isAr() ? 'ar-LB-u-nu-latn' : locale, {
      weekday: 'long',
      day: 'numeric',
      month: 'long'
    });
  const query = (state.query || '').toLocaleLowerCase();
  const items = events
    .filter(
      e =>
        (!query || `${e.title || ''} ${e.subtitle || ''}`.toLocaleLowerCase().includes(query)) &&
        (!state.filterDate || (e.date || e.d) === state.filterDate)
    )
    .map(e => ({ ...e, date: e.date || e.d, time: e.time || e.t || '' }));
  const on = key => items.filter(e => e.date === key).sort((a, b) => a.time.localeCompare(b.time));
  const step = n => {
    const d = new Date(p.anchor);
    if (mode === 'week') d.setDate(d.getDate() + n * 7);
    else {
      d.setDate(1);
      d.setMonth(d.getMonth() + n);
    }
    set({ date: dayKey(d) });
  };
  const count = n => t(`${n} ${n === 1 ? 'event' : 'events'}`, `عدد الأحداث: ${n}`);
  /* One day's events in the side panel: time, title, place and status; each opens the event. */
  const openDay = key => {
    const list = on(key);
    openDrawer({
      title: longDate(key),
      sub: list.length ? count(list.length) : '',
      body: list.length ? (
        <div className="collection-list" data-calendar-day={key}>
          {list.map(e => (
            <button
              key={e.id}
              type="button"
              className="collection-event collection-day-event"
              data-calendar-event={e.id}
              onClick={() => onOpen?.(e.id)}
            >
              {e.time ? (
                <time>
                  {e.time}
                  {e.to ? `–${e.to}` : ''}
                </time>
              ) : null}
              <b>{e.title}</b>
              {e.place || e.status || e.subtitle ? (
                <small>{[e.place, e.status || e.subtitle].filter(Boolean).join(' · ')}</small>
              ) : null}
            </button>
          ))}
        </div>
      ) : (
        <p className="help">{t('Nothing on this day.', 'لا شيء في هذا اليوم.')}</p>
      ),
      foot: (
        <button className="btn btn-secondary" data-close="">
          {t('Close', 'إغلاق')}
        </button>
      )
    });
  };
  const controls = (
    <div className="collection-toolbar">
      <div className="seg" role="group" aria-label={t('Calendar view', 'عرض الرزنامة')}>
        {[
          ['month', 'Month', 'شهر'],
          ['week', 'Week', 'أسبوع'],
          ['list', 'List', 'قائمة']
        ].map(([v, en, ar]) => (
          <button
            key={v}
            type="button"
            data-calendar-mode={v}
            aria-pressed={mode === v}
            onClick={() => set({ mode: v })}
          >
            {t(en, ar)}
          </button>
        ))}
      </div>
      <input
        className="input"
        type="search"
        data-calendar-search
        value={state.query || ''}
        placeholder={t('Search by name', 'البحث بالاسم')}
        aria-label={t('Search events', 'البحث عن الأحداث')}
        onChange={e => set({ query: e.target.value })}
      />
      <input
        className="input"
        type="date"
        data-calendar-date-filter
        value={state.filterDate || ''}
        aria-label={t('Search by date', 'البحث بالتاريخ')}
        onChange={e => set(e.target.value ? { filterDate: e.target.value, date: e.target.value } : { filterDate: '' })}
      />
      <button className="btn btn-ghost" data-calendar-clear onClick={() => set({ query: '', filterDate: '' })}>
        {t('Reset', 'إعادة ضبط')}
      </button>
    </div>
  );
  const period = (
    <div className="collection-period">
      <button
        className="btn btn-secondary"
        data-calendar-step="-1"
        aria-label={t('Previous period', 'الفترة السابقة')}
        onClick={() => step(-1)}
      >
        ‹
      </button>
      <strong>{dateLabel}</strong>
      <button
        className="btn btn-secondary"
        data-calendar-step="1"
        aria-label={t('Next period', 'الفترة التالية')}
        onClick={() => step(1)}
      >
        ›
      </button>
      <button className="btn btn-ghost" data-calendar-today onClick={() => set({ date: dayKey(new Date()) })}>
        {t('Today', 'اليوم')}
      </button>
    </div>
  );
  const heading = printTitle ? (
    <h2 className="cal-print-title">
      {printTitle} · {dateLabel}
    </h2>
  ) : null;
  /* extra: an event a month day keeps behind "+N more" (hidden on screen, printed) */
  const event = (e, extra = false) => (
    <button
      key={e.id}
      type="button"
      className={`cal-ev collection-event${extra ? ' cal-extra' : ''}`}
      data-calendar-event={e.id}
      title={[e.time, e.title, e.subtitle].filter(Boolean).join(' · ')}
      onClick={() => onOpen?.(e.id)}
    >
      <time>{e.time}</time>
      <span>{e.title}</span>
      {e.subtitle ? <small>{e.subtitle}</small> : null}
    </button>
  );
  if (mode === 'list') {
    const days = new Map();
    for (const e of items
      .filter(e => e.date >= p.first && e.date <= p.last)
      .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)))
      days.set(e.date, [...(days.get(e.date) || []), e]);
    return (
      <>
        {controls}
        {period}
        {heading}
        <Paged className="collection-list" data-paginate="">
          {days.size ? (
            [...days].map(([key, list]) => (
              <article key={key} className="collection-list-item collection-list-day" data-calendar-day={key}>
                <h3>
                  <time dateTime={key}>{longDate(key)}</time>
                </h3>
                <div className="collection-list-events">{list.map(e => event(e))}</div>
              </article>
            ))
          ) : (
            <p className="help">{t('No events in this period.', 'لا أحداث في هذه الفترة.')}</p>
          )}
        </Paged>
      </>
    );
  }
  const today = dayKey(new Date());
  return (
    <>
      {controls}
      {period}
      {heading}
      <div className="collection-calendar-scroll">
        <div className="cal collection-calendar" data-mode={mode}>
          <div className="cal-head">
            {Array.from({ length: 7 }, (_, i) => (
              <div key={i}>{new Date(2026, 9, 4 + i).toLocaleDateString(locale, { weekday: 'short' })}</div>
            ))}
          </div>
          <div className="cal-grid">
            {Array.from({ length: p.count }, (_, i) => {
              const date = new Date(p.start.getFullYear(), p.start.getMonth(), p.start.getDate() + i - p.offset),
                key = dayKey(date),
                list = on(key),
                shown = mode === 'month' && list.length > SHOWN ? SHOWN - 1 : list.length;
              return (
                <div
                  key={key}
                  className={`cal-day${mode === 'month' && date.getMonth() !== p.anchor.getMonth() ? ' out' : ''}${key === today ? ' today' : ''}`}
                >
                  <button
                    type="button"
                    className="dn"
                    aria-label={`${longDate(key)}, ${count(list.length)}`}
                    aria-current={key === today ? 'date' : undefined}
                    onClick={() => openDay(key)}
                  >
                    <time dateTime={key}>{date.getDate()}</time>
                  </button>
                  {list.map((e, n) => (
                    <Fragment key={e.id}>{event(e, n >= shown)}</Fragment>
                  ))}
                  {list.length > shown ? (
                    <button
                      type="button"
                      className="cal-more"
                      aria-label={t(
                        `${list.length - shown} more on ${longDate(key)}`,
                        `${list.length - shown} أخرى في ${longDate(key)}`
                      )}
                      onClick={() => openDay(key)}
                    >
                      {t(`+${list.length - shown} more`, `+${list.length - shown} أخرى`)}
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </>
  );
}
