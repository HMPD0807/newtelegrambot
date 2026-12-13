import { addDays, daysBetween, daysInMonth, fmtDate, fmtDay, fmtMonth, ist, mondayOf, monthsBetween } from './time.js';
import { DAILY_DUTIES, DUTIES, DUTY_ORDER, MOP_DUTIES, dutyMatches, isMonthly } from './duties.js';

/*
 * The whole bot state is one JSON object (saved to Postgres or a file):
 *
 *  periods  : 'W:2026-12-14' (a week, keyed by its Monday) or 'M:2027-01' (a month, for DMart)
 *             -> { key, closed, slots: [{ id, duty, date, person, base, done, missed, coverFor, debtId, repaying }] }
 *             date is set for daily duties (kitchen, hall) and Sunday mops; null for whole-week duties.
 *  debts    : turn-swaps. "debtor does creditor's next <duty> turn after <after>".
 *             status: open -> scheduled -> settled | void
 *  absences : [{ member, from, to }]
 *  paused   : Mondays of holiday weeks (no duties, rotation doesn't advance)
 *  stats    : { member: { done, missed, covered } }
 *  sent     : reminder keys already sent
 *  links / groupId : Telegram linking (see app.js)
 */
export function newState() {
  return {
    version: 2,
    periods: {},
    debts: [],
    absences: [],
    paused: [],
    stats: {},
    sent: {},
    links: {},
    nextDebtId: 1,
    nextSlotId: 1,
  };
}

const LIVE = (d) => d.status === 'open' || d.status === 'scheduled';

export class Engine {
  constructor(cfg, state, nowMs) {
    this.cfg = cfg;
    this.s = state;
    this.nowMs = nowMs;
    this.out = [];
    this.s.holidays ??= [];
  }

  // ---------- helpers ----------
  today() { return ist(this.nowMs).date; }
  member(id) { return this.cfg.members.find((m) => m.id === id); }
  name(id) { return this.member(id)?.name ?? id; }
  ids() { return this.cfg.members.map((m) => m.id); }
  /** Private message to one roommate. */
  send(to, text) { this.out.push({ to, text }); }
  /** Message to the group chat (falls back to everyone's DMs if no group is set). */
  post(text) { this.out.push({ to: 'group', text }); }
  /** Answer in the chat the command came from. */
  reply(text) { this.out.push({ to: 'reply', text }); }
  debt(id) { return this.s.debts.find((d) => d.id === id); }
  stat(id) { return (this.s.stats[id] ??= { done: 0, missed: 0, covered: 0 }); }

  weekKey(date = this.today()) { return `W:${mondayOf(date)}`; }
  monthKey(date = this.today()) { return `M:${date.slice(0, 7)}`; }

  periodDays(key) {
    const start = key.slice(2);
    if (key[0] === 'W') return Array.from({ length: 7 }, (_, i) => addDays(start, i));
    return Array.from({ length: daysInMonth(start) }, (_, i) => `${start}-${String(i + 1).padStart(2, '0')}`);
  }

  periodLabel(key) {
    if (key[0] === 'M') return fmtMonth(key.slice(2));
    const days = this.periodDays(key);
    return `${fmtDate(days[0])} – ${fmtDate(days[6])}`;
  }

  /** Sort/compare key for "when" a slot happens. */
  when(slot, p) {
    if (slot.date) return slot.date;
    return p.key[0] === 'W' ? p.key.slice(2) : `${p.key.slice(2)}-01`;
  }

  whenText(slot, p) {
    if (slot.date) return `on ${fmtDay(slot.date)} ${fmtDate(slot.date).split(' ')[1]}`;
    if (p.key[0] === 'M') return `in ${this.periodLabel(p.key)}`;
    return p.key === this.weekKey() ? `this week (${this.periodLabel(p.key)})` : `in the week ${this.periodLabel(p.key)}`;
  }

  // ---------- holidays (nobody home: duties carry forward) ----------
  /** A flat-wide holiday day: in a /holiday range, or in an old-style paused week. */
  holidayOn(date) {
    return (this.s.holidays ?? []).some((h) => h.from <= date && date <= h.to) || this.s.paused.includes(mondayOf(date));
  }

  /** A week whose weekly duties carry to the next week: 4+ holiday days. */
  isPausedWeek(key) {
    if (key[0] !== 'W') return false;
    return this.periodDays(key).filter((d) => this.holidayOn(d)).length >= 4;
  }

  /** Rotation week number (0 = first). Skipped (holiday) weeks don't count. null before the start. */
  weekIndex(monday) {
    if (daysBetween(this.cfg.startMonday, monday) < 0) return null;
    let n = 0;
    for (let m = this.cfg.startMonday; m < monday; m = addDays(m, 7)) if (!this.isPausedWeek(`W:${m}`)) n++;
    return n;
  }

  /** Daily rotation counter: number of non-holiday days before this date. */
  dayIndex(date) {
    let n = 0;
    for (let d = this.cfg.startMonday; d < date; d = addDays(d, 1)) if (!this.holidayOn(d)) n++;
    return n;
  }

  // ---------- building a period from the rotation ----------
  baseSlots(key) {
    const n = this.cfg.members.length;
    const ids = this.ids();
    if (key[0] === 'W') {
      const monday = key.slice(2);
      const idx = this.weekIndex(monday);
      if (idx === null) return null;
      const sunday = addDays(monday, 6);
      const list = [];
      if (!this.isPausedWeek(key)) {
        ids.forEach((id, i) => {
          for (const duty of this.cfg.roles[(i + this.cfg.roleOffset + idx) % n]) {
            if (MOP_DUTIES.includes(duty) && this.holidayOn(sunday)) continue; // nobody home on Sunday
            list.push({ duty, person: id, date: MOP_DUTIES.includes(duty) ? sunday : null });
          }
        });
        list.sort((a, b) => DUTY_ORDER.indexOf(a.duty) - DUTY_ORDER.indexOf(b.duty));
      }
      // Daily: kitchen and hall rotate every non-holiday day, continuing where they stopped.
      let d = this.dayIndex(monday);
      for (let k = 0; k < 7; k++) {
        const date = addDays(monday, k);
        if (this.holidayOn(date)) continue;
        list.push({ duty: 'kitchen', date, person: ids[this.cfg.kitchenOrder[d % n]] });
        list.push({ duty: 'hall', date, person: ids[this.cfg.kitchenOrder[(d + this.cfg.hallShift) % n]] });
        d++;
      }
      return list.length ? list : null;
    }
    const idx = monthsBetween(this.cfg.dmartStartMonth, key.slice(2));
    if (idx < 0) return null;
    const pair = this.cfg.dmartPairs[idx % this.cfg.dmartPairs.length];
    return pair.map((i) => ({ duty: 'dmart', person: ids[i], date: null }));
  }

  /** Get (and on first use, create) the assignments for a week/month. */
  period(key, create = true) {
    if (this.s.periods[key]) return this.s.periods[key];
    if (!create) return null;
    const base = this.baseSlots(key);
    if (!base) return null;
    const p = {
      key,
      closed: false,
      slots: base.map((b) => ({
        id: this.s.nextSlotId++, duty: b.duty, date: b.date, person: b.person, base: b.person,
        done: false, missed: false, coverFor: null, debtId: null, repaying: null,
      })),
    };
    this.s.periods[key] = p;
    this.scheduleDebts();
    this.applyAbsences(p);
    return p;
  }

  // ---------- absences ----------
  awayOn(member, date) {
    return this.s.absences.some((a) => a.member === member && a.from <= date && date <= a.to);
  }

  /** Can't do this slot because of an absence? Dated slots: away that day. Others: away most remaining days. */
  isAway(member, p, slot) {
    const today = this.today();
    if (slot.date) return slot.date >= today && this.awayOn(member, slot.date);
    const days = this.periodDays(p.key).filter((d) => d >= today);
    if (!days.length) return false;
    return days.filter((d) => this.awayOn(member, d)).length * 2 > days.length;
  }

  applyAbsences(p) {
    if (!p || p.closed) return;
    for (const slot of [...p.slots]) {
      if (!slot.done && this.isAway(slot.person, p, slot)) this.cover(p, slot, 'away');
    }
  }

  // ---------- turn swaps ----------
  /** Would giving `slot` to `id` clash with what they already have? */
  clashes(p, slot, id) {
    if (slot.date && DAILY_DUTIES.includes(slot.duty)) {
      return p.slots.some((s) => s !== slot && s.person === id && s.date === slot.date && DAILY_DUTIES.includes(s.duty));
    }
    return p.slots.some((s) => s !== slot && s.person === id && s.duty === slot.duty && s.date === slot.date);
  }

  /** Place open debts on the creditor's next turn of the same duty (the debtor does it instead). */
  scheduleDebts() {
    const open = this.s.debts.filter((d) => d.status === 'open').sort((a, b) => a.id - b.id);
    if (!open.length) return;
    const periods = Object.values(this.s.periods).filter((p) => !p.closed).sort((a, b) => (a.key < b.key ? -1 : 1));
    for (const d of open) {
      const kind = isMonthly(d.duty) ? 'M' : 'W';
      outer: for (const p of periods) {
        if (p.key[0] !== kind) continue;
        const slots = p.slots.filter((s) => s.duty === d.duty).sort((a, b) => (this.when(a, p) < this.when(b, p) ? -1 : 1));
        for (const slot of slots) {
          if (slot.person !== d.creditor || slot.repaying || slot.coverFor || slot.done) continue;
          if (this.when(slot, p) <= d.after) continue;
          if (this.clashes(p, slot, d.debtor) || this.isAway(d.debtor, p, slot)) continue;
          slot.person = d.debtor;
          slot.repaying = d.id;
          d.status = 'scheduled';
          d.repayPeriod = p.key;
          this.send(d.debtor, `↩️ Turn-swap: you're doing ${this.name(d.creditor)}'s *${DUTIES[d.duty].label}* ${this.whenText(slot, p)} (they covered you earlier).`);
          this.send(d.creditor, `🎉 ${this.name(d.debtor)} is doing your *${DUTIES[d.duty].label}* ${this.whenText(slot, p)}, paying back your cover. You're free!`);
          break outer;
        }
      }
    }
  }

  /** Net turns owed TO this person. */
  balance(id) {
    let b = 0;
    for (const d of this.s.debts) {
      if (!LIVE(d)) continue;
      if (d.creditor === id) b++;
      if (d.debtor === id) b--;
    }
    return b;
  }

  /**
   * Hand a slot to someone else. The person who gave it away owes the cover one turn of
   * the same duty, automatically placed on the cover's next turn of that duty.
   */
  cover(p, slot, reason, preferred = null) {
    const orig = slot.person;
    const duty = slot.duty;
    const label = DUTIES[duty].label;
    const when = this.whenText(slot, p);
    const why = reason === 'away' ? 'is away' : "can't do it";

    let cands = this.ids().filter((id) => id !== orig && !this.isAway(id, p, slot) &&
      !p.slots.some((s) => s !== slot && s.person === id && s.duty === duty && s.date === slot.date));

    if (preferred) {
      if (!cands.includes(preferred)) {
        return { ok: false, msg: `${this.name(preferred)} can't take ${label} ${when} (already has it, or is away). Try someone else.` };
      }
      cands = [preferred];
    }
    if (!cands.length) {
      this.send(orig, `⚠️ Nobody is free to cover your *${label}* ${when}. It stays with you for now. Please sort it out in the group.`);
      return { ok: false, msg: null };
    }

    const load = (id) => p.slots.filter((s) => s.person === id).length;
    const order = (id) => this.ids().indexOf(id);
    const heavy = (id) => (this.clashes(p, slot, id) ||
      (MOP_DUTIES.includes(duty) && p.slots.some((s) => s.person === id && MOP_DUTIES.includes(s.duty)))) ? 1 : 0;
    cands.sort((a, b) => heavy(a) - heavy(b) || load(a) - load(b) || this.balance(a) - this.balance(b) || order(a) - order(b));
    const chosen = cands[0];

    let debtor = orig;
    let newDebt = false;
    if (slot.coverFor) {
      const d = this.debt(slot.debtId);
      debtor = d.debtor;
      if (chosen === d.debtor) {
        d.status = 'void';
        slot.coverFor = null;
        slot.debtId = null;
      } else {
        d.creditor = chosen;
      }
    } else {
      const d = {
        id: this.s.nextDebtId++, duty, debtor: orig, creditor: chosen,
        after: this.when(slot, p), createdPeriod: p.key, repayPeriod: null, status: 'open',
      };
      this.s.debts.push(d);
      slot.coverFor = orig;
      slot.debtId = d.id;
      newDebt = true;
    }
    slot.person = chosen;

    if (chosen === debtor) {
      this.send(chosen, `↩️ *${label}* ${when} is back with you (the cover can't do it), and your earlier swap is cancelled.`);
      this.send(orig, `✅ Passed *${label}* back to ${this.name(chosen)}.`);
      this.post(`↩️ *${label}* ${when} is back with ${this.name(chosen)}.`);
      return { ok: true, msg: null };
    }

    this.post(`🔁 ${this.name(orig)} ${why} → *${this.name(chosen)}* does *${label}* ${when}.\n` +
      `${this.name(debtor)} will do ${this.name(chosen)}'s next ${DUTIES[duty].short} turn.`);
    this.send(chosen,
      `🙋 ${this.name(orig)} ${why}, so you're covering *${label}* ${when}.\n` +
      `↩️ In return, ${this.name(debtor)} will do your next ${DUTIES[duty].short} turn. The tally stays equal.`);
    this.send(orig,
      `✅ ${this.name(chosen)} will cover your *${label}* ${when}.\n` +
      (orig === debtor
        ? `↩️ You'll do ${this.name(chosen)}'s next ${DUTIES[duty].short} turn in return. I'll remind you.`
        : `↩️ ${this.name(debtor)} now owes that turn to ${this.name(chosen)} instead of you.`));
    if (orig !== debtor) {
      this.send(debtor, `ℹ️ ${this.name(chosen)} is now covering your *${label}* ${when}. You owe them the next ${DUTIES[duty].short} turn.`);
    }
    if (newDebt) this.scheduleDebts();
    return { ok: true, msg: null };
  }

  // ---------- closing a week / month ----------
  closePeriod(p) {
    if (p.closed) return [];
    const missed = [];
    for (const slot of p.slots) {
      const st = this.stat(slot.person);
      if (slot.done) {
        st.done++;
        if (slot.coverFor) st.covered++;
      } else {
        slot.missed = true;
        st.missed++;
        missed.push(slot);
        if (slot.coverFor) {
          const d = this.debt(slot.debtId);
          if (d && d.status === 'open') d.status = 'void'; // cover didn't do it: nobody owes
        }
      }
      if (slot.repaying) {
        const d = this.debt(slot.repaying);
        if (d && d.status === 'scheduled') d.status = 'settled';
      }
    }
    p.closed = true;
    return missed;
  }

  /** Remove a not-yet-closed period (used when pausing changes the rotation). */
  dropPeriod(key) {
    const p = this.s.periods[key];
    if (!p || p.closed) return;
    for (const d of this.s.debts) {
      if (d.repayPeriod === key && d.status === 'scheduled') { d.status = 'open'; d.repayPeriod = null; }
      if (d.createdPeriod === key && d.status === 'open') d.status = 'void';
    }
    delete this.s.periods[key];
  }

  // ---------- user actions ----------
  /** Open slots of this person in the current week (+ next week) and month. */
  openSlots(member, { includeNextWeek = false } = {}) {
    const keys = [this.weekKey(), this.monthKey()];
    if (includeNextWeek) keys.push(`W:${addDays(mondayOf(this.today()), 7)}`);
    const list = [];
    for (const key of keys) {
      const p = this.period(key);
      if (!p || p.closed) continue;
      for (const s of p.slots) if (s.person === member && !s.done) list.push({ p, slot: s });
    }
    return list.sort((a, b) => (this.when(a.slot, a.p) < this.when(b.slot, b.p) ? -1 : 1));
  }

  slotText({ slot }) {
    return `${DUTIES[slot.duty].emoji} ${DUTIES[slot.duty].label}${slot.date && !MOP_DUTIES.includes(slot.duty) ? ` (${fmtDay(slot.date)})` : ''}`;
  }

  /** Mark done: everything due up to today (daily duties: today and earlier days). */
  markDone(member, duty, date = null) {
    const today = this.today();
    let items = this.openSlots(member).filter((x) => !x.slot.date || x.slot.date <= today || MOP_DUTIES.includes(x.slot.duty));
    items = items.filter((x) => dutyMatches(x.slot.duty, duty));
    if (!duty) items = items.filter((x) => x.slot.duty !== 'dmart' && !(MOP_DUTIES.includes(x.slot.duty) && x.slot.date > today));
    if (date) items = items.filter((x) => x.slot.date === date);
    else if (duty && DAILY_DUTIES.includes(duty)) {
      // "done kitchen" = today's (or the latest unfinished) kitchen day
      const latest = items.filter((x) => x.slot.date <= today).at(-1);
      items = latest ? [latest] : [];
    }
    if (!items.length) {
      return duty
        ? `🤔 You don't have a *${DUTIES[duty]?.label ?? 'mop'}* due right now. Send /status to check.`
        : `🤔 Nothing due for you right now. Send /status to see the chart.`;
    }
    for (const { slot } of items) slot.done = true;
    const dm = items.find((x) => x.slot.duty === 'dmart');
    if (dm) {
      const partner = dm.p.slots.find((s) => s.person !== member);
      if (partner && !partner.done) {
        partner.done = true;
        this.send(partner.person, `🛒 ${this.name(member)} marked this month's DMart run as done for both of you. 👍`);
      }
    }
    return `✅ Marked done:\n${items.map((x) => this.slotText(x)).join('\n')}\n\nNice work! 💪`;
  }

  cantDo(member, duty, preferredId, date = null) {
    const today = this.today();
    let items = this.openSlots(member, { includeNextWeek: Boolean(date) })
      .filter((x) => !x.slot.date || x.slot.date >= today)
      .filter((x) => dutyMatches(x.slot.duty, duty));
    if (!duty) items = items.filter((x) => x.slot.duty !== 'dmart');
    if (date) items = items.filter((x) => x.slot.date === date);
    if (!items.length) {
      return duty ? `🤔 You don't have an upcoming *${DUTIES[duty]?.label ?? 'mop'}*${date ? ` on ${fmtDay(date)}` : ''}.` : `🤔 You have nothing upcoming right now.`;
    }
    // With a daily duty and no day given, take the next one (today first).
    if (duty && DAILY_DUTIES.includes(duty)) items = [items[0]];
    if (items.length > 1) {
      return `Which one? You have:\n${items.map((x) => `• ${this.slotText(x)}`).join('\n')}\nSend e.g. /cant ${items[0].slot.duty === 'kmop' ? 'kitchen mop' : items[0].slot.duty === 'hmop' ? 'hall mop' : items[0].slot.duty}`;
    }
    const { p, slot } = items[0];
    return this.cover(p, slot, 'cant', preferredId).msg;
  }

  addAbsence(member, from, to) {
    if (to < from) [from, to] = [to, from];
    this.s.absences.push({ member, from, to });
    for (const p of Object.values(this.s.periods)) if (!p.closed) this.applyAbsences(p);
    return `🧳 Got it, you're away *${fmtDate(from)}${from === to ? '' : ` – ${fmtDate(to)}`}*. ` +
      `Any duty you'd miss gets covered, and you'll do the cover's next turn of it later.`;
  }

  clearAbsences(member) {
    const today = this.today();
    let changed = 0;
    this.s.absences = this.s.absences.flatMap((a) => {
      if (a.member !== member || a.to < today) return [a];
      changed++;
      return a.from < today ? [{ ...a, to: addDays(today, -1) }] : [];
    });
    return changed
      ? `👋 Welcome back! I removed your upcoming away dates. Covers already arranged stay as they are.`
      : `You don't have any upcoming away dates.`;
  }

  /**
   * Rebuild every open week from `monday` on, after holidays changed. Already-done work is kept
   * (matched by duty + day + person); swaps made in those weeks are re-planned.
   */
  rebuildFrom(monday) {
    const from = `W:${mondayOf(monday)}`;
    const keys = Object.keys(this.s.periods).filter((k) => k[0] === 'W' && k >= from && !this.s.periods[k].closed).sort();
    const doneKeys = new Set();
    for (const k of keys) {
      for (const s of this.s.periods[k].slots) if (s.done) doneKeys.add(`${s.duty}|${s.date}|${s.person}|${k}`);
    }
    for (const k of keys) this.dropPeriod(k);
    for (const k of keys) {
      const p = this.period(k);
      if (!p) continue;
      for (const s of p.slots) if (doneKeys.has(`${s.duty}|${s.date}|${s.person}|${k}`)) s.done = true;
    }
  }

  addHoliday(from, to) {
    if (to < from) [from, to] = [to, from];
    if (to < this.today()) return 'Those dates are in the past 🙂';
    if (from < this.today()) from = this.today();
    (this.s.holidays ??= []).push({ from, to });
    this.rebuildFrom(from);
    const days = daysBetween(from, to) + 1;
    const skippedWeeks = [];
    for (let m = mondayOf(from); m <= to; m = addDays(m, 7)) if (this.isPausedWeek(`W:${m}`)) skippedWeeks.push(fmtDate(m));
    this.post([
      `🏖️ *Holiday: ${fmtDate(from)}${days > 1 ? ` – ${fmtDate(to)}` : ''}* (${days} day${days > 1 ? 's' : ''}). Nobody is home.`,
      '• No kitchen/hall on those days. The daily order continues from where it stopped.',
      skippedWeeks.length
        ? `• Weekly duties of the week of ${skippedWeeks.join(', ')} carry forward to the next week.`
        : '• Weekly duties (dustbin, bathroom, veg) stay as planned.',
      'Send /status or /next to see the updated chart.',
    ].join('\n'));
    return null;
  }

  removeHoliday(date) {
    const before = (this.s.holidays ?? []).length + this.s.paused.length;
    const hit = (this.s.holidays ?? []).filter((h) => h.from <= date && date <= h.to);
    this.s.holidays = (this.s.holidays ?? []).filter((h) => !(h.from <= date && date <= h.to));
    this.s.paused = this.s.paused.filter((m) => m !== mondayOf(date));
    if (before === this.s.holidays.length + this.s.paused.length) return `No holiday on ${fmtDate(date)}. See /holidays.`;
    const start = hit.length ? hit.map((h) => h.from).sort()[0] : mondayOf(date);
    this.rebuildFrom(start < this.today() ? this.today() : start);
    this.post(`▶️ Holiday${hit.length ? ` ${hit.map((h) => `${fmtDate(h.from)} – ${fmtDate(h.to)}`).join(', ')}` : ''} cancelled. Duties are back on as normal. Send /status to see the chart.`);
    return null;
  }

  listHolidays() {
    const today = this.today();
    const list = (this.s.holidays ?? []).filter((h) => h.to >= today).sort((a, b) => (a.from < b.from ? -1 : 1));
    if (!list.length) return '🏖️ No holidays planned. Admin: /holiday 24-12 to 31-12';
    return `🏖️ *Planned holidays*\n${list.map((h) => `• ${fmtDate(h.from)}${h.from === h.to ? '' : ` – ${fmtDate(h.to)}`}`).join('\n')}\n\nAdmin: /cancelholiday <date> to remove one.`;
  }
}
