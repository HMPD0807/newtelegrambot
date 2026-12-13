// Try the bot on your PC without Telegram.
//   npm run sim -- --fresh
// Type messages as a roommate (private chat), or "harsh@group: /done" for the group chat.
import readline from 'node:readline';
import fs from 'node:fs';
import { loadConfig } from '../src/config.js';
import { createApp } from '../src/app.js';
import { fileStore } from '../src/store.js';
import { newState } from '../src/engine.js';
import { istToMs, ist } from '../src/time.js';

const env = { ...process.env, MEMBERS: process.env.MEMBERS || 'Me,Harsh,Harshal,Yash' };
const cfg = loadConfig(env);
const file = 'sim-state.json';
if (process.argv.includes('--fresh') && fs.existsSync(file)) fs.unlinkSync(file);

// Pretend everyone already did /iam and the group is set: user ids 1..4, group id -100.
const store = fileStore(file);
if (!(await store.load())) {
  const s = newState();
  s.links = Object.fromEntries(cfg.members.map((m, i) => [m.id, i + 1]));
  s.groupId = -100;
  await store.save(s);
}
const label = (chatId) => (chatId === -100 ? '👥 GROUP' : `💬 ${cfg.members[chatId - 1]?.name ?? chatId} (DM)`);

let now = istToMs(cfg.startMonday, '08:00');
const bot = {
  async sendHtml(chatId, html) {
    const text = html.replace(/<a [^>]*>([^<]*)<\/a>/g, '@$1').replace(/<\/?b>/g, '*').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    console.log(`\n\x1b[36m📤 ${label(chatId)}:\x1b[0m\n${text}`);
  },
};
const createdApp = createApp({ cfg, store, bot, clock: () => now });
const app = {
  tick: () => createdApp.tick(),
  inbound(id, text, inGroup) {
    const userId = cfg.members.findIndex((m) => m.id === id) + 1;
    return createdApp.inbound({ userId, chatId: inGroup ? -100 : userId, isPrivate: !inGroup, text });
  },
};

const names = cfg.members.map((m) => m.id).join(', ');
console.log(`
🧪 Duty bot simulator  (state saved in ${file}; run with --fresh to reset)
  <name>: <message>      private chat, e.g.  harsh: cant kitchen     me: status     yash: away 20-12 to 22-12
  <name>@group: <msg>    in the group,  e.g.  harsh@group: /done
  /time 2026-12-17 19:05 jump the clock (reminders due at that moment are sent)
  /day                   jump forward one day, ticking through the reminder times
  /now                   show the simulated time
Members: ${names}
`);

const showNow = () => { const t = ist(now); console.log(`🕒 ${t.date} ${String(Math.floor(t.minutes / 60)).padStart(2, '0')}:${String(t.minutes % 60).padStart(2, '0')} IST`); };
showNow();

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: '> ' });
rl.prompt();
for await (let line of rl) {
  line = line.trim();
  try {
    if (line.startsWith('/time')) {
      const [, date, time = '09:00'] = line.split(/\s+/);
      now = istToMs(date, time);
      showNow();
      await app.tick();
    } else if (line === '/day') {
      const start = ist(now).date;
      for (const hhmm of ['09:05', '10:05', '19:05', '20:05', '23:55']) {
        now = istToMs(start, hhmm) + 24 * 3600 * 1000;
        await app.tick();
      }
      showNow();
    } else if (line === '/now') {
      showNow();
    } else if (line.includes(':')) {
      const [whoRaw, ...rest] = line.split(':');
      const [who, where] = whoRaw.trim().toLowerCase().split('@');
      const m = cfg.members.find((x) => x.id === who);
      if (!m) console.log(`Unknown member "${who}". Use one of: ${names}`);
      else await app.inbound(m.id, rest.join(':').trim(), where === 'group');
    } else if (line) {
      console.log('Type  <name>: <message>  or a /command');
    }
  } catch (err) {
    console.error(err);
  }
  rl.prompt();
}
