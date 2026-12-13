import { DUTIES, DUTY_ORDER } from './duties.js';
import { fmtDate } from './time.js';

/** The duty chart for a week (plus this month's DMart pair). */
export function chart(e, weekKey) {
  const p = e.period(weekKey);
  const lines = [];
  if (e.isPausedWeek(weekKey)) {
    lines.push(`📅 *${e.periodLabel(weekKey)}*: 🏖️ paused, no duties`);
  } else if (!p) {
    lines.push(`📅 The rotation starts on ${fmtDate(e.cfg.startMonday)}.`);
  } else {
    const idx = e.weekIndex(weekKey.slice(2));
    lines.push(`📅 *Week ${idx + 1}* · ${e.periodLabel(weekKey)}`);
    lines.push(...slotLines(e, p));
  }
  const monthKey = e.monthKey(weekKey.slice(2));
  const m = e.period(monthKey);
  if (m) lines.push(...slotLines(e, m).map((l) => l.replace(DUTIES.dmart.label, `${DUTIES.dmart.label} (${e.periodLabel(monthKey).split(' ')[0]})`)));
  return lines.join('\n');
}

function slotLines(e, p) {
  const out = [];
  for (const duty of DUTY_ORDER) {
    const slots = p.slots.filter((s) => s.duty === duty);
    if (!slots.length) continue;
    const who = slots.map((s) => {
      let t = e.name(s.person);
      if (s.coverFor) t += ` (for ${e.name(s.coverFor)})`;
      if (s.repaying) t += ' ↩️';
      if (s.done) t += ' ✅';
      else if (s.missed) t += ' ❌';
      return t;
    }).join(' + ');
    out.push(`${DUTIES[duty].emoji} ${DUTIES[duty].label}: ${who}`);
  }
  return out;
}

/** "• 🍳 Kitchen (daily)" lines for one person in a period. */
export function myDuties(e, p, member) {
  if (!p) return [];
  return p.slots
    .filter((s) => s.person === member)
    .map((s) => {
      let t = `• ${DUTIES[s.duty].emoji} ${DUTIES[s.duty].label}`;
      if (s.duty === 'veg' || s.duty === 'dmart') {
        const partner = p.slots.find((x) => x.duty === s.duty && x !== s);
        if (partner) t += ` (with ${e.name(partner.person)})`;
      }
      if (s.coverFor) t += ` (covering for ${e.name(s.coverFor)})`;
      if (s.repaying) t += ` (paying back ${e.name(e.debt(s.repaying).creditor)}'s turn)`;
      if (s.done) t += ' ✅';
      return t;
    });
}

export function tally(e) {
  const lines = ['📊 *Tally* (all closed weeks/months)'];
  for (const m of e.cfg.members) {
    const st = e.stat(m.id);
    lines.push(`• ${m.name}: done ${st.done} · missed ${st.missed} · covered others ${st.covered}`);
  }
  const live = e.s.debts.filter((d) => d.status === 'open' || d.status === 'scheduled');
  lines.push('');
  if (!live.length) {
    lines.push('🔁 No pending turn-swaps. Everyone is even. 🤝');
  } else {
    lines.push('🔁 *Pending turn-swaps*');
    for (const d of live) {
      const when = d.status === 'scheduled' ? `on ${e.periodLabel(d.repayPeriod)}` : 'on their next turn';
      lines.push(`• #${d.id} ${e.name(d.debtor)} does ${e.name(d.creditor)}'s ${DUTIES[d.duty].short} ${when}`);
    }
  }
  return lines.join('\n');
}

/** Full weekly report: how this week went, pending swaps, and next week's chart. */
export function weeklyReport(e, weekKey, nextWeekKey) {
  const p = e.period(weekKey);
  const lines = [`📋 *Weekly report* · ${e.periodLabel(weekKey)}`];
  if (!p) {
    lines.push(e.isPausedWeek(weekKey) ? '🏖️ This week was paused.' : 'No duties this week.');
  } else {
    const done = p.slots.filter((s) => s.done);
    const pending = p.slots.filter((s) => !s.done);
    const covered = p.slots.filter((s) => s.coverFor);
    const name = (s) => `${DUTIES[s.duty].emoji} ${DUTIES[s.duty].short}: ${e.name(s.person)}`;
    lines.push('', `✅ *Done (${done.length}/${p.slots.length})*`, ...(done.length ? done.map((s) => `• ${name(s)}`) : ['• none yet']));
    if (pending.length) lines.push('', `${p.closed ? '❌ *Missed*' : '⏳ *Pending*'}`, ...pending.map((s) => `• ${name(s)}`));
    if (covered.length) {
      lines.push('', '🙋 *Covered*', ...covered.map((s) => `• ${e.name(s.person)} covered ${e.name(s.coverFor)}'s ${DUTIES[s.duty].short}`));
    }
  }
  const live = e.s.debts.filter((d) => d.status === 'open' || d.status === 'scheduled');
  if (live.length) {
    lines.push('', '🔁 *Turn-swaps to pay back*');
    for (const d of live) lines.push(`• ${e.name(d.debtor)} does ${e.name(d.creditor)}'s next ${DUTIES[d.duty].short}`);
  }
  lines.push('', '➡️ *Next week*', chart(e, nextWeekKey));
  return lines.join('\n');
}

export const HELP = [
  '🤖 *Roommate Duty Bot: commands*',
  '',
  '*status*: this week\'s chart + your duties',
  '*next*: next week\'s chart',
  '*done*: mark all your duties this week as done',
  '*done kitchen*: mark one duty (kitchen, hall, veg, bathroom, dustbin, mop, dmart)',
  '*cant bathroom*: can\'t do it, so the bot finds a cover and you do their next turn of it',
  '*cant bathroom harsh*: ask a specific person to cover',
  '*away 20-12 to 27-12*: going away (also: *away today*, *away next week*, *away 25dec*)',
  '*back*: cancel your upcoming away dates',
  '*tally*: who did what + pending turn-swaps',
  '*report*: this week\'s report (done / pending / covered + next week)',
  '*help*: this message',
].join('\n');

export const ADMIN_HELP = [
  '',
  '🔧 *Admin*',
  '*pause 28-12*: no duties in the week containing that date (holiday)',
  '*unpause 28-12*: undo a pause',
  '*void 3*: cancel turn-swap #3',
  '*away harsh 20-12 to 22-12* / *cant kitchen for harsh*: act for someone',
].join('\n');
