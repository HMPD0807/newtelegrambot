import { loadConfig } from '../src/config.js';
import { Engine, newState } from '../src/engine.js';
import { handleMessage } from '../src/commands.js';
import { tick } from '../src/reminders.js';
import { istToMs } from '../src/time.js';

export const IDS = ['me', 'harsh', 'harshal', 'yash'];

export function setup() {
  const cfg = loadConfig({}, {
    members: [
      { id: 'me', name: 'Me' },
      { id: 'harsh', name: 'Harsh' },
      { id: 'harshal', name: 'Harshal' },
      { id: 'yash', name: 'Yash' },
    ],
    admin: 'me',
  });
  const state = newState();
  const at = (date, time = '12:00') => new Engine(cfg, state, istToMs(date, time));
  return {
    cfg, state, at,
    say(date, who, text, time) { const e = at(date, time); handleMessage(e, who, text); return e.out; },
    tick(date, time) { const e = at(date, time); tick(e); return e.out; },
  };
}

/** Weekly (non-daily) duties per person: { me: ['dustbin'], ... } */
export function weekly(e, monday) {
  const p = e.period(`W:${monday}`);
  const res = {};
  for (const s of p.slots) if (s.duty !== 'kitchen' && s.duty !== 'hall') (res[s.person] ??= []).push(s.duty);
  for (const k of Object.keys(res)) res[k].sort();
  return res;
}

/** Who has kitchen/hall on a date: { kitchen: 'harsh', hall: 'yash' } */
export function daily(e, date) {
  const p = e.period(e.weekKey(date));
  return {
    kitchen: p.slots.find((s) => s.duty === 'kitchen' && s.date === date).person,
    hall: p.slots.find((s) => s.duty === 'hall' && s.date === date).person,
  };
}
