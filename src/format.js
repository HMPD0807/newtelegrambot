import { DUTIES, DUTY_ORDER } from './duties.js';
import { fmtDate, fmtDay } from './time.js';

function who(e, s, marks) {
  let t = e.name(s.person);
  if (s.coverFor) t += ` (for ${e.name(s.coverFor)})`;
  if (s.repaying) t += ' ↩️';
  if (s.done) t += ' ✅';
  else if (s.missed) t += ' ❌';
  else if (marks && s.date && s.date < e.today()) t += ' ⏳';
  return t;
}

/** The duty chart for a week (weekly duties, daily kitchen/hall table, DMart). */
export function chart(e, weekKey, { marks = false } = {}) {
  const p = e.period(weekKey);
  const lines = [];
  if (e.isPausedWeek(weekKey)) {
    lines.push(`📅 *${e.periodLabel(weekKey)}*: 🏖️ paused, no duties`);
  } else if (!p) {
    lines.push(`📅 The rotation starts on ${fmtDate(e.cfg.startMonday)}.`);
  } else {
    lines.push(`📅 *Week ${e.weekIndex(weekKey.slice(2)) + 1}* · ${e.periodLabel(weekKey)}`);
    for (const duty of DUTY_ORDER) {
      if (duty === 'kitchen' || duty === 'hall' || duty === 'dmart') continue;
      const slots = p.slots.filter((s) => s.duty === duty);
      if (slots.length) lines.push(`${DUTIES[duty].emoji} ${DUTIES[duty].label}: ${slots.map((s) => who(e, s, marks)).join(' + ')}`);
    }
    lines.push('', `${DUTIES.kitchen.emoji} *Kitchen* · ${DUTIES.hall.emoji} *Hall* (daily)`);
    const days = [...new Set(p.slots.filter((s) => s.duty === 'kitchen').map((s) => s.date))];
    for (const date of days) {
      const k = p.slots.find((s) => s.duty === 'kitchen' && s.date === date);
      const h = p.slots.find((s) => s.duty === 'hall' && s.date === date);
      const today = date === e.today() ? ' 👈 today' : '';
      lines.push(`${fmtDay(date)}: ${who(e, k, marks)} · ${who(e, h, marks)}${today}`);
    }
  }
  const monthKey = e.monthKey(weekKey.slice(2));
  const m = e.period(monthKey);
  if (m) lines.push('', `${DUTIES.dmart.emoji} DMart (${e.periodLabel(monthKey).split(' ')[0]}): ${m.slots.map((s) => who(e, s, marks)).join(' + ')}`);
  return lines.join('\n');
}

/** "• 🗑️ Dustbin" / "• 🍳 Kitchen: Mon 14, Fri 18" lines for one person in a period. */
export function myDuties(e, p, member) {
  if (!p) return [];
  const mine = p.slots.filter((s) => s.person === member);
  const lines = [];
  for (const duty of DUTY_ORDER) {
    const slots = mine.filter((s) => s.duty === duty);
    if (!slots.length) continue;
    if (duty === 'kitchen' || duty === 'hall') {
      lines.push(`• ${DUTIES[duty].emoji} ${DUTIES[duty].label}: ${slots.map((s) => fmtDay(s.date) + (s.done ? ' ✅' : '') + (s.coverFor ? ` (for ${e.name(s.coverFor)})` : '')).join(', ')}`);
      continue;
    }
    for (const s of slots) {
      let t = `• ${DUTIES[duty].emoji} ${DUTIES[duty].label}`;
      if (duty === 'veg' || duty === 'dmart') {
        const partner = p.slots.find((x) => x.duty === duty && x !== s);
        if (partner) t += ` (with ${e.name(partner.person)})`;
      }
      if (s.coverFor) t += ` (covering for ${e.name(s.coverFor)})`;
      if (s.repaying) t += ` (paying back ${e.name(e.debt(s.repaying).creditor)})`;
      if (s.done) t += ' ✅';
      lines.push(t);
    }
  }
  return lines;
}

export function tally(e) {
  const lines = ['📊 *Tally* (all closed weeks/months)'];
  for (const m of e.cfg.members) {
    const st = e.stat(m.id);
    lines.push(`• ${m.name}: done ${st.done} · missed ${st.missed} · covered others ${st.covered}`);
  }
  lines.push('', swapLines(e) ?? '🔁 No pending turn-swaps. Everyone is even. 🤝');
  return lines.join('\n');
}

function swapLines(e) {
  const live = e.s.debts.filter((d) => d.status === 'open' || d.status === 'scheduled');
  if (!live.length) return null;
  return ['🔁 *Turn-swaps to pay back*', ...live.map((d) => {
    const when = d.status === 'scheduled' ? ` (scheduled, ${e.periodLabel(d.repayPeriod)})` : '';
    return `• #${d.id} ${e.name(d.debtor)} does ${e.name(d.creditor)}'s next ${DUTIES[d.duty].short}${when}`;
  })].join('\n');
}

/** Full weekly report: this week with ✅/❌/⏳, covers, swaps owed, next week's chart. */
export function weeklyReport(e, weekKey, nextWeekKey) {
  const p = e.period(weekKey);
  const lines = [`📋 *Weekly report* · ${e.periodLabel(weekKey)}`];
  if (p) {
    const due = p.slots.filter((s) => !s.date || s.date <= e.today());
    const done = due.filter((s) => s.done).length;
    lines.push(`✅ Done ${done}/${due.length} so far  ·  ✅ done  ⏳ pending  ❌ missed`, '');
    lines.push(chart(e, weekKey, { marks: true }));
    const covered = p.slots.filter((s) => s.coverFor);
    if (covered.length) {
      lines.push('', '🙋 *Covered*', ...covered.map((s) => `• ${e.name(s.person)} covered ${e.name(s.coverFor)}'s ${DUTIES[s.duty].short}${s.date ? ` (${fmtDay(s.date)})` : ''}`));
    }
  } else {
    lines.push(e.isPausedWeek(weekKey) ? '🏖️ This week was paused.' : 'No duties this week.');
  }
  const swaps = swapLines(e);
  if (swaps) lines.push('', swaps);
  lines.push('', '➡️ *Next week*', chart(e, nextWeekKey));
  return lines.join('\n');
}

export const HELP = [
  '🤖 *Duty bot: commands*',
  '',
  '/status: this week\'s chart + your duties',
  '/next: next week\'s chart',
  '/done: mark everything due today as done',
  '/done kitchen · /done hall · /done bathroom · /done veg · /done dustbin · /done mop · /done dmart',
  '/cant kitchen: can\'t do your next kitchen day, so someone covers and you do their next kitchen day',
  '/cant kitchen fri: a specific day · /cant bathroom harsh: ask Harsh',
  '/away 20-12 to 27-12: going away (also /away today, /away next week, /away 25dec)',
  '/back: cancel your upcoming away dates',
  '/report: weekly report · /tally: totals + pending swaps',
].join('\n');

export const ADMIN_HELP = [
  '',
  '🔧 *Admin*',
  '/pause 28-12 · /unpause 28-12: holiday week (no duties)',
  '/void 3: cancel turn-swap #3 · /unlink harsh',
  '/done for harsh · /away harsh 20-12: act for someone',
].join('\n');
