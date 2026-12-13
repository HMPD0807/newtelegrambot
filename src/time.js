// Date helpers. Everything runs in India time (IST = UTC+05:30, no daylight saving),
// and dates are plain 'YYYY-MM-DD' strings so they compare and store cleanly.

const IST_OFFSET_MS = 330 * 60 * 1000;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function ist(nowMs) {
  const d = new Date(nowMs + IST_OFFSET_MS);
  return {
    date: d.toISOString().slice(0, 10),
    day: d.getUTCDate(),
    dow: d.getUTCDay(), // 0 = Sunday
    minutes: d.getUTCHours() * 60 + d.getUTCMinutes(),
  };
}

/** Milliseconds for an IST wall-clock time, e.g. istToMs('2026-12-14', '09:00'). */
export function istToMs(date, hhmm = '00:00') {
  return Date.parse(`${date}T${hhmm}:00Z`) - IST_OFFSET_MS;
}

export function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function dayOfWeek(date) {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export function mondayOf(date) {
  return addDays(date, -((dayOfWeek(date) + 6) % 7));
}

export function daysBetween(a, b) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

export function monthsBetween(a, b) {
  const [ay, am] = a.split('-').map(Number);
  const [by, bm] = b.split('-').map(Number);
  return (by - ay) * 12 + (bm - am);
}

export function daysInMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function toMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** '2026-12-14' -> '14 Dec' */
export function fmtDate(date) {
  const [, m, d] = date.split('-').map(Number);
  return `${d} ${MONTHS[m - 1][0].toUpperCase()}${MONTHS[m - 1].slice(1)}`;
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** '2026-12-14' -> 'Mon 14' */
export function fmtDay(date) {
  return `${DAYS[dayOfWeek(date)]} ${Number(date.slice(8, 10))}`;
}

/** 'mon'/'monday' -> 0 ... 'sun'/'sunday' -> 6, else null */
export function weekdayIndex(token) {
  const i = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].indexOf(String(token).toLowerCase().slice(0, 3));
  return i >= 0 && /^[a-z]+$/i.test(token) ? i : null;
}

/** '2026-12' -> 'December 2026' */
export function fmtMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-IN', { month: 'long', timeZone: 'UTC' }) + ` ${y}`;
}

/**
 * Understands: today, tomorrow, 15, 15-12, 15/12, 15-12-2026, 15dec, 15-dec, 15 dec (pass as one token).
 * Dates without a year pick the next occurrence (or a recent one up to ~2 months back).
 */
export function parseDate(token, today) {
  const t = token.toLowerCase().replace(/(st|nd|rd|th)$/, '');
  if (t === 'today') return today;
  if (t === 'tomorrow' || t === 'tmrw' || t === 'kal') return addDays(today, 1);

  let day, month, year;
  let m = t.match(/^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{2,4}))?$/);
  if (m) {
    day = +m[1]; month = +m[2]; year = m[3] ? +m[3] : null;
  } else if ((m = t.match(/^(\d{1,2})[-/. ]?([a-z]{3,9})(?:[-/. ]?(\d{2,4}))?$/))) {
    day = +m[1];
    month = MONTHS.indexOf(m[2].slice(0, 3)) + 1;
    year = m[3] ? +m[3] : null;
    if (month === 0) return null;
  } else if ((m = t.match(/^(\d{1,2})$/))) {
    day = +m[1]; month = +today.slice(5, 7); year = +today.slice(0, 4);
    const candidate = makeDate(year, month, day);
    if (candidate && candidate < addDays(today, -7)) {
      month += 1;
      if (month > 12) { month = 1; year += 1; }
    }
  } else {
    return null;
  }

  if (year !== null && year < 100) year += 2000;
  if (year === null) {
    year = +today.slice(0, 4);
    const candidate = makeDate(year, month, day);
    if (candidate && candidate < addDays(today, -60)) year += 1;
  }
  return makeDate(year, month, day);
}

function makeDate(y, m, d) {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const s = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s ? s : null;
}
