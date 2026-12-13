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
  const skipped = e.isPausedWeek(weekKey);
  if (!p && skipped) {
    lines.push(`📅 *${e.periodLabel(weekKey)}*: 🏖️ holiday, no duties (everything carries forward)`);
  } else if (!p) {
    lines.push(`📅 The rotation starts on ${fmtDate(e.cfg.startMonday)}.`);
  } else {
    lines.push(skipped
      ? `📅 *Holiday week* · ${e.periodLabel(weekKey)}\n🏖️ Weekly duties carry forward to next week.`
      : `📅 *Week ${e.weekIndex(weekKey.slice(2)) + 1}* · ${e.periodLabel(weekKey)}`);
    for (const duty of DUTY_ORDER) {
      if (duty === 'kitchen' || duty === 'hall' || duty === 'dmart') continue;
      const slots = p.slots.filter((s) => s.duty === duty);
      if (slots.length) lines.push(`${DUTIES[duty].emoji} ${DUTIES[duty].label}: ${slots.map((s) => who(e, s, marks)).join(' + ')}`);
    }
    if (!skipped && !p.slots.some((s) => s.duty === 'kmop')) lines.push('🧽🧹 Sunday mops: 🏖️ holiday, skipped');
    lines.push('', `${DUTIES.kitchen.emoji} *Kitchen* · ${DUTIES.hall.emoji} *Hall* (daily)`);
    for (const date of e.periodDays(weekKey)) {
      const k = p.slots.find((s) => s.duty === 'kitchen' && s.date === date);
      const h = p.slots.find((s) => s.duty === 'hall' && s.date === date);
      const today = date === e.today() ? ' 👈 today' : '';
      lines.push(k ? `${fmtDay(date)}: ${who(e, k, marks)} · ${who(e, h, marks)}${today}` : `${fmtDay(date)}: 🏖️ holiday${today}`);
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

/** Full user guide (/guide). Blank lines split it into several Telegram messages if needed. */
export function guide(e) {
  const order = e.cfg.kitchenOrder.map((i) => e.cfg.members[i].name);
  const hall = order.map((_, d) => order[(d + e.cfg.hallShift) % order.length]);
  return [
    '📖 *How the duty bot works*',
    '',
    '*1️⃣ Duties*',
    `🍳 *Kitchen*: daily, a different person every day: ${order.join(' → ')} → repeat`,
    `🛋️ *Hall*: daily, same idea but shifted: ${hall.join(' → ')}. Nobody gets kitchen + hall on the same day.`,
    '🗑️ *Dustbin*: one person for the whole week',
    '🚿 *Bathroom*: one person, once during the week',
    '🥦 *Vegetables*: two people for the week',
    '🧽 *Kitchen mop* and 🧹 *Hall mop*: Sunday deep clean, one person each',
    '🛒 *DMart*: two people each month',
    'Weekly duties rotate every Monday. Over every 4 weeks everyone does *exactly the same work*: 7 kitchen days, 7 hall days, and dustbin, bathroom, kitchen mop and hall mop once each, plus veg twice.',
    '',
    '*2️⃣ Marking work done*',
    '• Send /done when you finish. It marks everything due today.',
    '• Or be specific: /done kitchen, /done hall, /done bathroom, /done veg, /done dustbin, /done kitchen mop, /done hall mop, /done dmart',
    '• Daily duties need a /done *every day*. Anything not marked done by the end of the week (Sunday night) counts as ❌ *missed*.',
    '',
    '*3️⃣ Can\'t do it? (turn-swap)*',
    '• /cant kitchen: can\'t do your next kitchen day. The bot picks someone free to cover (never someone who already has kitchen/hall that day, if possible).',
    '• /cant kitchen fri: a specific day · /cant bathroom harsh: ask a specific person',
    '• *Fair swap:* whoever covers you gets their *next turn of the same duty* done by you. You skip one, they skip one, so nobody does extra.',
    '• If the cover also can\'t, it passes on and the swap follows the person who finally does it. If the cover doesn\'t do it, the swap is cancelled.',
    '',
    '*4️⃣ Going away (just you)*',
    '• /away 20-12 to 27-12 (also /away today, /away 25dec, /away next week, /away 3 days)',
    '• Every duty during those days is covered automatically, with the same fair swap: you do the covers\' next turns when you\'re back.',
    '• /back cancels your upcoming away dates.',
    '',
    '*🏖️ Holidays (nobody home)*',
    '• The admin sends /holiday 24-12 to 31-12. No duties on those days.',
    '• Kitchen/hall continue from where they stopped: if Wednesday was Yash\'s kitchen day and Wed–Fri are a holiday, Yash does Saturday.',
    '• If 4+ days of a week are a holiday, that week\'s dustbin/bathroom/veg/mops carry forward to the next week.',
    '• /holidays lists them · admin: /cancelholiday 24-12',
    '',
    '*5️⃣ The tally (/tally)*',
    '• *done*: duties you finished · *missed*: duties you didn\'t mark done · *covered others*: times you did someone else\'s turn',
    '• *Pending turn-swaps*: who still has to do whose next turn. When the swap is paid back, it disappears and everyone is even again.',
    '• Counts update when a week closes (Monday morning). DMart counts when the month closes.',
    '',
    '*6️⃣ Reminders*',
    '• Mon 9:00: 👥 group gets the week\'s chart; 💬 you get your own duties',
    '• Every day 8:00: whoever has kitchen/hall today · 21:00: nudge if not /done yet',
    '• Thu 19:00: nudge for weekly duties not done · Sat 19:00: heads-up for Sunday mops',
    '• Sun 20:00: last call · Sun 21:30: 📋 weekly report in the group',
    '• DMart: on the 1st, the 20th, and 3 days before month end',
    '',
    '*7️⃣ Other commands*',
    '/status: this week + your duties · /next: next week · /report: weekly report now · /help: short command list',
    '',
    '*8️⃣ Joining (one time)*',
    '• In the flat group send /iam <your name>, then open the bot privately and press *Start* so it can DM you.',
    '• The bot is private to this flat: strangers can\'t use it, and it leaves any other group.',
  ].join('\n');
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
  '',
  '📖 /guide: full explanation of how everything works (duties, swaps, tally, reminders)',
].join('\n');

export const ADMIN_HELP = [
  '',
  '🔧 *Admin*',
  '/holiday 24-12 to 31-12: nobody home, so no duties those days and everything carries forward',
  '/cancelholiday 24-12 · /holidays: cancel one / list them',
  '/void 3: cancel turn-swap #3 · /unlink harsh',
  '/done for harsh · /away harsh 20-12: act for someone',
].join('\n');
