import { DAILY_DUTIES, DUTIES, MOP_DUTIES } from './duties.js';
import { addDays, daysInMonth, fmtDate, fmtDay, ist, mondayOf, toMinutes } from './time.js';
import { chart, myDuties, weeklyReport } from './format.js';

/**
 * Called every few minutes (cron-job.org hits /tick). Sends whatever is due and
 * remembers it in state.sent, so running it again never double-sends.
 *
 *  Monday   09:00  weekly chart + each person's duties (also closes last week)
 *  daily    08:00  today's Kitchen & Hall people; 21:00 nudge if not done
 *  Thursday 19:00  nudge for anything not marked done (bathroom, veg, dustbin)
 *  Saturday 19:00  heads-up to tomorrow's kitchen-mop and hall-mop people
 *  Sunday   20:00  last call for anything still pending
 *  1st      10:00  DMart pair for the month (also closes last month)
 *  20th and 3 days before month end: DMart reminder if not done
 */
export function tick(e) {
  const t = ist(e.nowMs);
  const { times } = e.cfg;
  const dayIdx = (t.dow + 6) % 7; // Monday = 0
  const W = `W:${mondayOf(t.date)}`;
  const M = `M:${t.date.slice(0, 7)}`;
  const after = (hhmm) => t.minutes >= toMinutes(hhmm);
  const once = (key, fn) => {
    if (e.s.sent[key]) return;
    e.s.sent[key] = t.date;
    fn();
  };

  // ----- weekly -----
  if (dayIdx > 0 || after(times.announce)) once(`announce:${W}`, () => announceWeek(e, W));

  const p = e.s.periods[W];
  if (p && !p.closed) {
    const todays = p.slots.filter((s) => DAILY_DUTIES.includes(s.duty) && s.date === t.date);
    if (e.cfg.dailyReminders && after(times.morning)) {
      once(`morning:${t.date}`, () => {
        for (const s of todays) {
          if (!s.done) e.send(s.person, `${DUTIES[s.duty].emoji} Good morning! Today *${DUTIES[s.duty].short}* is yours. Send /done ${s.duty} when finished.`);
        }
      });
    }
    if (e.cfg.dailyReminders && after(times.daily)) {
      once(`daily:${t.date}`, () => {
        for (const s of todays) {
          if (!s.done) e.send(s.person, `${DUTIES[s.duty].emoji} Did you finish today's *${DUTIES[s.duty].short}*? Send /done ${s.duty}. Not done by tonight = missed.`);
        }
      });
    }
    if (dayIdx === 3 && after(times.midweek)) {
      once(`midweek:${W}`, () => nudge(e, p, (s) => !s.date,
        '⏰ Midweek check: still pending', 'Reply /done once finished, or /cant <duty> if you need a cover.'));
    }
    if (dayIdx === 5 && after(times.saturday)) {
      once(`saturday:${W}`, () => {
        for (const s of p.slots) {
          if (MOP_DUTIES.includes(s.duty) && !s.done) {
            e.send(s.person, `${DUTIES[s.duty].emoji} Heads-up: tomorrow (Sunday) the *${DUTIES[s.duty].short}* is yours.`);
          }
        }
      });
    }
    if (dayIdx === 6 && after(times.report)) {
      // Separate action = separate WhatsApp message, so it isn't merged/truncated with the last call.
      once(`report:${W}`, () => e.post(weeklyReport(e, W, `W:${addDays(mondayOf(t.date), 7)}`)));
    }
    if (dayIdx === 6 && after(times.final)) {
      once(`final:${W}`, () => nudge(e, p, (s) => !DAILY_DUTIES.includes(s.duty),
        '🔔 Last call for this week: still pending',
        'Reply /done tonight. Anything not done counts as missed in the tally.'));
    }
  }

  // ----- monthly (DMart) -----
  if (t.day > 1 || after(times.dmart)) once(`mstart:${M}`, () => announceMonth(e, M));
  const mp = e.s.periods[M];
  if (mp && !mp.closed && after(times.dmart)) {
    const lastCall = daysInMonth(M.slice(2)) - 3;
    for (const [day, tag] of [[e.cfg.dmartReminderDay, 'mmid'], [lastCall, 'mlate']]) {
      if (t.day === day) {
        once(`${tag}:${M}`, () => {
          for (const s of mp.slots) {
            if (!s.done) {
              const partner = mp.slots.find((x) => x !== s);
              e.send(s.person, `🛒 DMart run with ${e.name(partner.person)} isn't done yet this month. Plan a day! Reply /done dmart after.`);
            }
          }
        });
      }
    }
  }

  prune(e, t.date);
}

function nudge(e, p, filter, title, footer) {
  const byPerson = {};
  for (const s of p.slots) if (!s.done && filter(s)) (byPerson[s.person] ??= []).push(s);
  for (const [person, slots] of Object.entries(byPerson)) {
    e.send(person, `${title}:\n${slots.map((s) => `• ${DUTIES[s.duty].emoji} ${DUTIES[s.duty].label}`).join('\n')}\n\n${footer}`);
  }
}

export function announceWeek(e, W) {
  // Close every earlier week that's still open, and report how it went.
  const summary = [];
  for (const key of Object.keys(e.s.periods).sort()) {
    const old = e.s.periods[key];
    if (key[0] !== 'W' || key >= W || old.closed) continue;
    const missed = e.closePeriod(old);
    if (!missed.length) { summary.push('Last week: everything done 💯'); continue; }
    const byPerson = {};
    for (const s of missed) (byPerson[s.person] ??= []).push(DUTIES[s.duty].short + (s.date && DAILY_DUTIES.includes(s.duty) ? ` ${fmtDay(s.date)}` : ''));
    summary.push(`❌ Last week missed: ${Object.entries(byPerson).map(([id, l]) => `${e.name(id)} (${l.join(', ')})`).join('; ')}`);
  }

  const p = e.period(W);
  if (!p) {
    if (e.isPausedWeek(W)) e.post(`🏖️ Holiday week (${e.periodLabel(W)}): no duties. Everything carries forward. Enjoy!`);
    return; // holiday, or before the start date
  }
  e.applyAbsences(p); // absences added after the week was planned

  // Group: the full chart.
  e.post([
    '🌞 *Good morning! New week.*',
    '',
    chart(e, W),
    ...(summary.length ? ['', ...summary] : []),
    '',
    'Send /done when finished · /help for commands',
  ].join('\n'));

  // Each person: just their own duties.
  for (const m of e.cfg.members) {
    const mine = myDuties(e, p, m.id);
    e.send(m.id, [
      `👋 ${m.name}, your duties this week:`,
      mine.length ? mine.join('\n') : '• Nothing this week 🎉',
    ].join('\n'));
  }
}

export function announceMonth(e, M) {
  for (const key of Object.keys(e.s.periods)) {
    const old = e.s.periods[key];
    if (key[0] === 'M' && key < M && !old.closed) e.closePeriod(old);
  }
  const p = e.period(M);
  if (!p) return;
  e.post(`🛒 *DMart duty for ${e.periodLabel(M)}*: ${p.slots.map((s) => e.name(s.person)).join(' + ')}`);
  for (const s of p.slots) {
    const partner = p.slots.find((x) => x !== s);
    e.send(s.person,
      `🛒 *DMart duty for ${e.periodLabel(M)}*: you + ${e.name(partner.person)}.\n` +
      `Pick a day together. Reply /done dmart after the trip, or /cant dmart if you can't make it this month.`);
  }
}

/** Keep the stored state small: forget old reminder keys and old closed weeks. */
function prune(e, today) {
  const cutoff = addDays(today, -60);
  for (const [k, v] of Object.entries(e.s.sent)) if (v < cutoff) delete e.s.sent[k];
  const oldWeek = `W:${addDays(mondayOf(today), -7 * 12)}`;
  const oldMonth = `M:${addDays(today, -365).slice(0, 7)}`;
  for (const [k, p] of Object.entries(e.s.periods)) {
    if (!p.closed) continue;
    if ((k[0] === 'W' && k < oldWeek) || (k[0] === 'M' && k < oldMonth)) delete e.s.periods[k];
  }
  e.s.absences = e.s.absences.filter((a) => a.to >= cutoff);
}

export { fmtDate };
