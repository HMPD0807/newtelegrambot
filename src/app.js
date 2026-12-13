import { Engine, newState } from './engine.js';
import { handleMessage } from './commands.js';
import { tick } from './reminders.js';

const WINDOW_MS = 23 * 60 * 60 * 1000; // stay a bit inside WhatsApp's 24h window

/**
 * Glue between the engine, storage and the WhatsApp sender.
 * Every action runs one at a time (load state -> change it -> save -> send messages).
 */
export function createApp({ cfg, store, sender, clock = () => Date.now(), log = console }) {
  let chain = Promise.resolve();
  const serial = (fn) => {
    const next = chain.then(fn, fn);
    chain = next.catch(() => {});
    return next;
  };

  function run(fn) {
    return serial(async () => {
      const state = (await store.load()) ?? newState();
      const e = new Engine(cfg, state, clock());
      fn(e);
      await store.save(state);
      await deliver(e, state);
      return e.out;
    });
  }

  async function deliver(e, state) {
    // One combined message per person per action (fewer template sends).
    const grouped = new Map();
    for (const { to, text } of e.out) grouped.set(to, grouped.has(to) ? `${grouped.get(to)}\n\n${text}` : text);
    for (const [id, text] of grouped) {
      const member = cfg.members.find((m) => m.id === id);
      const last = state.lastInbound[id];
      const inWindow = Boolean(last && e.nowMs - last < WINDOW_MS);
      try {
        await sender.send(member, text, { inWindow });
      } catch (err) {
        log.error(`Failed to message ${member.name}: ${err.message}`);
      }
    }
  }

  return {
    findByPhone(phone) {
      const digits = String(phone).replace(/\D/g, '');
      return cfg.members.find((m) => m.phone === digits) ?? null;
    },
    inbound(memberId, text) {
      return run((e) => {
        e.s.lastInbound[memberId] = e.nowMs;
        handleMessage(e, memberId, text);
      });
    },
    tick() {
      return run((e) => tick(e));
    },
  };
}
