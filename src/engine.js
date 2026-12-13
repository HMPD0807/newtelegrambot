import { addDays, daysBetween, daysInMonth, fmtDate, fmtMonth, ist, mondayOf, monthsBetween } from './time.js';
import { DAILY_DUTIES, DUTIES, DUTY_ORDER, isMonthly } from './duties.js';

/*
 * The whole bot state is one JSON object (saved to Postgres or a file):
 *
 *  periods  : 'W:2026-12-14' (a week, keyed by its Monday) or 'M:2026-12' (a month, for DMart)
 *             -> { key, closed, slots: [{ id, duty, person, base, done, missed, coverFor, debtId, repaying }] }
 *  debts    : turn-swaps. "debtor owes creditor one turn of <duty>".
 *             status: open -> scheduled (placed on creditor's next turn) -> settled | void
 *  absences : [{ member, from, to }]
 *  paused   : ['2026-12-28', ...] Mondays of weeks with no duties (holidays). Rotation doesn't advance.
 *  stats    : { member: { done, missed, covered } }
 *  sent     : reminder keys already sent (so a reminder never goes out twice)
 *  lastInbound: { member: ms } last time each person messaged the bot (WhatsApp 24h window)
 */
export function newState() {
  return {
    version: 1,
    periods: {},
    debts: [],
    absences: [],
    paused: [],
    stats: {},
    sent: {},
    lastInbound: {},
    nextDebtId: 1,
    nextSlotId: 1,
  };
}

export class Engine {
  constructor(cfg, state, nowMs) {
    this.cfg = cfg;
    this.s = state;
    this.nowMs = nowMs;
    this.out = [];
  }

  // ---------- small helpers ----------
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
  keyFor(duty, date = this.today()) { return isMonthly(duty) ? this.monthKey(date) : this.weekKey(date); }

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

  isPausedWeek(key) { return key[0] === 'W' && this.s.paused.includes(key.slice(2)); }

  /** 0 for the first rotation week; paused weeks don't count. null before the start date. */
  weekIndex(monday) {
    const d = daysBetween(this.cfg.startMonday, monday);
    if (d < 0) return null;
    return d / 7 - this.s.paused.filter((p) => p >= this.cfg.startMonday && p < monday).length;
  }

  // ---------- building a period from the rotation ----------
  baseSlots(key) {
    if (key[0] === 'W') {
      if (this.isPausedWeek(key)) return null;
      const idx = this.weekIndex(key.slice(2));
      if (idx === null) return null;
      const n = this.cfg.members.length;
      const list = [];
      this.cfg.members.forEach((m, i) => {
        for (const duty of this.cfg.roles[(i + this.cfg.roleOffset + idx) % n]) list.push({ duty, person: m.id });
      });
      return list.sort((a, b) => DUTY_ORDER.indexOf(a.duty) - DUTY_ORDER.indexOf(b.duty));
    }
    const idx = monthsBetween(this.cfg.dmartStartMonth, key.slice(2));
    if (idx < 0) return null;
    const pair = this.cfg.dmartPairs[idx % this.cfg.dmartPairs.length];
    return pair.map((i) => ({ duty: 'dmart', person: this.cfg.members[i].id }));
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
        id: this.s.nextSlotId++, duty: b.duty, person: b.person, base: b.person,
        done: false, missed: false, coverFor: null, debtId: null, repaying: null,
      })),
    };
    this.s.periods[key] = p;
    this.applyDebts(p);
    this.applyAbsences(p);
    return p;
  }

  // ---------- absences ----------
  awayOn(member, date) {
    return this.s.absences.some((a) => a.member === member && a.from <= date && date <= a.to);
  }

  /**
   * Is this person unavailable for this duty in this period?
   * Sunday mop: away on that Sunday. Others: away for more than half of the remaining days.
   */
  isAway(member, p, duty) {
    const today = this.today();
    const all = this.periodDays(p.key);
    if (duty === 'mop') {
      const sunday = all[6];
      return sunday >= today && this.awayOn(member, sunday);
    }
    const days = all.filter((d) => d >= today);
    if (!days.length) return false;
    return days.filter((d) => this.awayOn(member, d)).length * 2 > days.length;
  }

  applyAbsences(p) {
    if (!p || p.closed) return;
    for (const slot of [...p.slots]) {
      if (!slot.done && this.isAway(slot.person, p, slot.duty)) this.cover(p, slot, 'away');
    }
  }

  // ---------- turn swaps ----------
  /** Put open debts onto the creditor's next turn of the same duty (the debtor does it instead). */
  applyDebts(p) {
    const open = this.s.debts.filter((d) => d.status === 'open').sort((a, b) => a.id - b.id);
    for (const d of open) {
      if (this.keyFor(d.duty, '2000-01-01')[0] !== p.key[0]) continue; // week debts -> weeks, DMart -> months
      if (d.createdPeriod >= p.key) continue;
      if (p.slots.some((s) => s.duty === d.duty && s.person === d.debtor)) continue; // already has it (e.g. veg pair)
      const slot = p.slots.find((s) => s.duty === d.duty && s.person === d.creditor && !s.repaying && !s.coverFor);
      if (!slot) continue;
      if (this.isAway(d.debtor, p, d.duty)) continue; // try again on a later turn
      slot.person = d.debtor;
      slot.repaying = d.id;
      d.status = 'scheduled';
      d.repayPeriod = p.key;
    }
  }

  /** Net turns owed TO this person (positive = others owe them). */
  balance(id) {
    let b = 0;
    for (const d of this.s.debts) {
      if (d.status !== 'open' && d.status !== 'scheduled') continue;
      if (d.creditor === id) b++;
      if (d.debtor === id) b--;
    }
    return b;
  }

  /**
   * Hand a slot to someone else. The person who gave it away owes the cover one turn of
   * the same duty, which is automatically placed on the cover's next turn of that duty.
   */
  cover(p, slot, reason, preferred = null) {
    const orig = slot.person;
    const duty = slot.duty;
    const label = DUTIES[duty].label;
    const when = p.key[0] === 'M'
      ? `in ${this.periodLabel(p.key)}`
      : p.key === this.weekKey() ? `this week (${this.periodLabel(p.key)})` : `in the week ${this.periodLabel(p.key)}`;
    const why = reason === 'away' ? 'is away' : "can't do it";

    let cands = this.ids().filter((id) =>
      id !== orig &&
      !p.slots.some((s) => s !== slot && s.duty === duty && s.person === id) &&
      !this.isAway(id, p, duty));

    if (preferred) {
      if (!cands.includes(preferred)) {
        return { ok: false, msg: `${this.name(preferred)} can't take ${label} ${when} (already has it, or is away). Try someone else.` };
      }
      cands = [preferred];
    }
    if (!cands.length) {
      const msg = `⚠️ Nobody is free to cover your *${label}* ${when}. It stays with you for now. Please sort it out in the group.`;
      this.send(orig, msg);
      return { ok: false, msg: null };
    }

    const load = (id) => p.slots.filter((s) => s.person === id).length;
    const order = (id) => this.ids().indexOf(id);
    // Avoid stacking heavy combos: two daily duties, or Kitchen + Sunday mop.
    const heavy = (id) => p.slots.some((s) => s.person === id && (
      (DAILY_DUTIES.includes(s.duty) && DAILY_DUTIES.includes(duty)) ||
      (s.duty === 'kitchen' && duty === 'mop') || (s.duty === 'mop' && duty === 'kitchen'))) ? 1 : 0;
    cands.sort((a, b) => heavy(a) - heavy(b) || load(a) - load(b) || this.balance(a) - this.balance(b) || order(a) - order(b));
    const chosen = cands[0];

    let debtor = orig;
    if (slot.coverFor) {
      // The person who was covering now can't either: pass the cover on.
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
        createdPeriod: p.key, repayPeriod: null, status: 'open',
      };
      this.s.debts.push(d);
      slot.coverFor = orig;
      slot.debtId = d.id;
    }
    slot.person = chosen;

    if (chosen === debtor) {
      this.send(chosen, `↩️ *${label}* ${when} is back with you (the cover can't do it), and your earlier swap is cancelled.`);
      this.send(orig, `✅ Passed *${label}* back to ${this.name(chosen)}.`);
      this.post(`↩️ *${label}* ${when} is back with ${this.name(chosen)}.`);
      return { ok: true, msg: null };
    }

    this.post(`🔁 ${this.name(orig)} ${why} → *${this.name(chosen)}* covers *${label}* ${when}.\n` +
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
          // The cover didn't do it, so nobody owes them anything.
          const d = this.debt(slot.debtId);
          if (d && d.status === 'open') d.status = 'void';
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
  pendingSlots(member) {
    const list = [];
    for (const key of [this.weekKey(), this.monthKey()]) {
      const p = this.period(key);
      if (!p || p.closed) continue;
      for (const s of p.slots) if (s.person === member && !s.done) list.push({ p, slot: s });
    }
    return list;
  }

  markDone(member, duty) {
    let items = this.pendingSlots(member);
    items = duty ? items.filter((x) => x.slot.duty === duty) : items.filter((x) => x.slot.duty !== 'dmart');
    if (!items.length) {
      return duty
        ? `🤔 You don't have a pending *${DUTIES[duty].label}* right now. Send /status to check.`
        : `🤔 Nothing pending for you right now. Send /status to see the chart.`;
    }
    for (const { slot } of items) slot.done = true;
    const names = items.map((x) => `${DUTIES[x.slot.duty].emoji} ${DUTIES[x.slot.duty].label}`).join('\n');
    if (items.some((x) => x.slot.duty === 'dmart')) {
      const partner = items.find((x) => x.slot.duty === 'dmart').p.slots.find((s) => s.person !== member);
      if (partner && !partner.done) {
        partner.done = true;
        this.send(partner.person, `🛒 ${this.name(member)} marked this month's DMart run as done for both of you. 👍`);
      }
    }
    return `✅ Marked done:\n${names}\n\nNice work! 💪`;
  }

  cantDo(member, duty, preferredId) {
    let items = this.pendingSlots(member);
    if (duty) items = items.filter((x) => x.slot.duty === duty);
    else items = items.filter((x) => x.slot.duty !== 'dmart');
    if (!items.length) {
      return duty ? `🤔 You don't have a pending *${DUTIES[duty].label}* right now.` : `🤔 You have nothing pending right now.`;
    }
    if (!duty && items.length > 1) {
      const opts = items.map((x) => DUTIES[x.slot.duty].short.toLowerCase().split(' ').pop()).join(' / ');
      return `Which one? You have ${items.length} duties. Send e.g. /cant ${opts.split(' / ')[0]} (options: ${opts}).`;
    }
    const { p, slot } = items[0];
    const res = this.cover(p, slot, 'cant', preferredId);
    return res.msg;
  }

  addAbsence(member, from, to) {
    if (to < from) [from, to] = [to, from];
    this.s.absences.push({ member, from, to });
    // Re-check every open period that's already been planned.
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

  pauseWeek(monday, on) {
    const has = this.s.paused.includes(monday);
    if (on && has) return `That week is already paused.`;
    if (!on && !has) return `That week isn't paused.`;
    const key = `W:${monday}`;
    if (this.s.periods[key]?.closed) return `That week is already over.`;
    if (on) this.s.paused.push(monday); else this.s.paused = this.s.paused.filter((x) => x !== monday);
    // Rotation shifts for this week and every later one: rebuild them.
    for (const k of Object.keys(this.s.periods)) if (k[0] === 'W' && k >= key) this.dropPeriod(k);
    const msg = on
      ? `🏖️ Week of ${fmtDate(monday)} is *paused*. No duties that week, and the rotation continues after it.`
      : `▶️ Week of ${fmtDate(monday)} is /back on. Duties resume as normal.`;
    this.post(msg);
    return null;
  }
}
