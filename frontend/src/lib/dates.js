/* Calendar dates on the device's own clock and time zone (not UTC, so a screen opened after midnight in Beirut shows today, not
   yesterday). Main functions: pad (two digits), isoDate (a Date as YYYY-MM-DD) and todayIso (today's date, or one so many days away). */

export const pad = n => String(n).padStart(2, '0');

export const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const todayIso = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return isoDate(d);
};
