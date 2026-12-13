import { resolveDuty } from './duties.js';
import { addDays, fmtDate, mondayOf, parseDate, weekdayIndex } from './time.js';
import { ADMIN_HELP, HELP, chart, guide, myDuties, tally, weeklyReport } from './format.js';

const UNKNOWN = Symbol('unknown');

/** Turn "/Done@RoomBot kitchen" or "done kitchen" into ['done', 'kitchen']. */
export function tokenize(rawText) {
  const text = rawText.toLowerCase().trim()
    .replace(/^\//, '')
    .replace(/^(\S+)@\w+/, '$1')
    .replace(/[’']/g, '')
    .replace(/\b(cannot|can not|cant|unable|skip)\b/g, 'cant')
    .replace(/[!?.,]+$/g, '');
  return text.split(/\s+/).filter(Boolean);
}

/**
 * Handle one message from a roommate. The answer is queued as e.reply().
 * quiet: don't answer messages we don't understand (used in the group chat).
 */
export function handleMessage(e, from, rawText, { quiet = false } = {}) {
  const reply = respond(e, from, rawText);
  if (reply === UNKNOWN) {
    if (!quiet) e.reply(`Sorry, I didn't get that 🙈 Send /help to see what I understand.`);
    return false;
  }
  if (reply) e.reply(reply);
  return true;
}

function respond(e, from, rawText) {
  const me = e.member(from);
  let tokens = tokenize(rawText);

  // Admin can act for someone else: "... for harsh" or "away harsh 20-12"
  let actor = from;
  if (me.admin) {
    const forIdx = tokens.indexOf('for');
    if (forIdx > 0 && findMember(e, tokens[forIdx + 1])) {
      actor = findMember(e, tokens[forIdx + 1]);
      tokens.splice(forIdx, 2);
    } else if (tokens[0] === 'away' && findMember(e, tokens[1])) {
      actor = findMember(e, tokens[1]);
      tokens.splice(1, 1);
    }
  }

  const cmd = tokens[0] ?? '';
  const args = tokens.slice(1);

  switch (cmd) {
    case 'start': case 'hi': case 'hello': case 'hey': case 'help': case 'menu': case 'commands':
      return HELP + (me.admin ? `\n${ADMIN_HELP}` : '');

    case 'status': case 'week': case 'chart': case 'duty': case 'duties': {
      const wk = e.weekKey();
      const mine = [...myDuties(e, e.period(wk), from), ...myDuties(e, e.period(e.monthKey()), from)];
      return `${chart(e, wk)}\n\n👤 *Your duties:*\n${mine.length ? mine.join('\n') : '• Nothing this week 🎉'}`;
    }

    case 'next': {
      const wk = `W:${addDays(mondayOf(e.today()), 7)}`;
      const mine = myDuties(e, e.period(wk), from);
      return `${chart(e, wk)}\n\n👤 *Your duties next week:*\n${mine.length ? mine.join('\n') : '• Nothing 🎉'}`;
    }

    case 'done': case 'did': case 'finished': case 'completed': {
      const a = parseDutyArgs(e, args);
      if (a.unknown) return unknownDuty(a.unknown);
      const msg = e.markDone(actor, a.duty, a.date);
      if (actor !== from) e.send(actor, `ℹ️ ${me.name} marked this for you:\n${msg}`);
      return msg;
    }

    case 'cant': {
      const a = parseDutyArgs(e, args);
      if (a.unknown) return unknownDuty(a.unknown);
      if (a.who === actor) return "You can't cover yourself 😅";
      return e.cantDo(actor, a.duty, a.who, a.date);
    }

    case 'away': case 'leave': case 'going': case 'out': {
      const range = parseRange(e, args);
      if (!range) {
        return 'Tell me the dates, like /away 20-12 to 27-12, /away 25dec, /away today or /away next week.';
      }
      if (range.to < e.today()) return 'Those dates are in the past 🙂';
      return e.addAbsence(actor, range.from < e.today() ? e.today() : range.from, range.to);
    }

    case 'back': case 'returned': case 'home':
      return e.clearAbsences(actor);

    case 'guide': case 'rules': case 'howto': case 'info':
      return guide(e);

    case 'tally': case 'score': case 'stats':
      return tally(e);

    case 'report': case 'summary':
      return weeklyReport(e, e.weekKey(), `W:${addDays(mondayOf(e.today()), 7)}`);

    case 'holiday': case 'vacation': case 'pause': {
      if (!me.admin) return 'Only the admin can set a holiday (it changes everyone\'s duties).';
      const range = parseRange(e, args);
      if (!range) return 'Send the dates nobody is home, e.g. /holiday 24-12 to 31-12 (or /holiday next week, /holiday 25dec).';
      // "/pause 28-12" (one date) = that whole week, as before
      if (cmd === 'pause' && range.from === range.to) {
        range.from = mondayOf(range.from);
        range.to = addDays(range.from, 6);
      }
      return e.addHoliday(range.from, range.to);
    }

    case 'cancelholiday': case 'unpause': case 'resume': case 'noholiday': {
      if (!me.admin) return 'Only the admin can cancel a holiday.';
      const date = args[0] ? parseDate(args.join(' ').replace(/(\d{1,2}) ([a-z]{3,9})\b/g, '$1$2').split(' ')[0], e.today()) : null;
      if (!date) return 'Send a date inside the holiday, e.g. /cancelholiday 24-12. See /holidays.';
      return e.removeHoliday(date);
    }

    case 'holidays':
      return e.listHolidays();

    case 'void': {
      if (!me.admin) return 'Only the admin can cancel turn-swaps.';
      const d = e.debt(Number(String(args[0] ?? '').replace('#', '')));
      if (!d || (d.status !== 'open' && d.status !== 'scheduled')) return 'No active turn-swap with that number. See /tally.';
      if (d.status === 'scheduled') {
        const slot = e.s.periods[d.repayPeriod]?.slots.find((s) => s.repaying === d.id);
        if (slot && !slot.done) { slot.person = d.creditor; slot.repaying = null; }
      }
      d.status = 'void';
      return `🗑️ Turn-swap #${d.id} cancelled.`;
    }

    default:
      return UNKNOWN;
  }
}

function findMember(e, token) {
  if (!token) return null;
  const t = token.toLowerCase().replace(/^@/, '');
  return e.cfg.members.find((m) => m.id === t || m.name.toLowerCase() === t)?.id ?? null;
}

function unknownDuty(t) {
  return `I don't know "${t}". Use: kitchen, hall, veg, bathroom, dustbin, kitchen mop, hall mop, dmart (and optionally a day like fri, or a name).`;
}

/** "kitchen mop", "kitchen fri", "bathroom harsh", "hall 18-12" -> { duty, date, who } */
function parseDutyArgs(e, args) {
  const out = { duty: null, date: null, who: null, unknown: null };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!out.duty && (a === 'kitchen' || a === 'hall') && (args[i + 1] === 'mop' || args[i + 1] === 'pocha')) {
      out.duty = a === 'kitchen' ? 'kmop' : 'hmop';
      i++;
    } else if (!out.duty && resolveDuty(a)) {
      out.duty = resolveDuty(a);
    } else if (!out.date && weekdayIndex(a) !== null) {
      // a weekday: this week's, or next week's if it already passed
      let d = addDays(mondayOf(e.today()), weekdayIndex(a));
      if (d < e.today()) d = addDays(d, 7);
      out.date = d;
    } else if (!out.date && /\d/.test(a) && parseDate(a, e.today())) {
      out.date = parseDate(a, e.today());
    } else if (!out.who && findMember(e, a)) {
      out.who = findMember(e, a);
    } else if (a !== 'today') {
      out.unknown ??= a;
    }
  }
  if (args.includes('today')) out.date = e.today();
  return out;
}

/** Parse "20-12 to 27-12", "20-12 27-12", "25 dec", "today", "this week", "next week", "3 days". */
function parseRange(e, args) {
  const today = e.today();
  const s = args.join(' ')
    .replace(/\b(from|till|until|upto)\b/g, ' ')
    .replace(/\s+-\s+/g, ' to ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return null;
  if (s === 'this week') return { from: today, to: addDays(mondayOf(today), 6) };
  if (s === 'next week') {
    const mon = addDays(mondayOf(today), 7);
    return { from: mon, to: addDays(mon, 6) };
  }
  let m = s.match(/^(?:for )?(\d+) days?$/);
  if (m) return { from: today, to: addDays(today, Math.max(1, +m[1]) - 1) };

  // Join "25 dec" into "25dec" so a date is always one token.
  const parts = s.replace(/(\d{1,2}) ([a-z]{3,9})\b/g, '$1$2').split(/ to | /).filter((x) => x && x !== 'to');
  const dates = parts.map((p) => parseDate(p, today));
  if (!dates.length || dates.some((d) => !d) || dates.length > 2) return null;
  return { from: dates[0], to: dates[1] ?? dates[0] };
}

export { fmtDate };
