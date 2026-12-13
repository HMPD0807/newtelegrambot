import { loadConfig } from '../src/config.js';
import { Engine, newState } from '../src/engine.js';
import { handleMessage } from '../src/commands.js';
import { tick } from '../src/reminders.js';
import { istToMs } from '../src/time.js';

export function setup() {
  const cfg = loadConfig({}, {
    members: [
      { id: 'me', name: 'Me', phone: '911' },
      { id: 'harsh', name: 'Harsh', phone: '912' },
      { id: 'harshal', name: 'Harshal', phone: '913' },
      { id: 'yash', name: 'Yash', phone: '914' },
    ],
    admin: 'me',
    startMonday: '2026-12-14',
    dmartStartMonth: '2026-12',
  });
  const state = newState();
  const at = (date, time = '12:00') => new Engine(cfg, state, istToMs(date, time));
  return {
    cfg, state, at,
    say(date, who, text, time) { const e = at(date, time); handleMessage(e, who, text); return e.out; },
    tick(date, time) { const e = at(date, time); tick(e); return e.out; },
  };
}

/** Who has which duties in a week: { me: ['dustbin','mop'], ... } */
export function assignment(e, monday) {
  const p = e.period(`W:${monday}`);
  const res = {};
  for (const s of p.slots) (res[s.person] ??= []).push(s.duty);
  for (const k of Object.keys(res)) res[k].sort();
  return res;
}
