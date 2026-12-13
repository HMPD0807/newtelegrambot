// Try the bot on your PC without WhatsApp.
//   npm run sim
// Then type messages as a roommate, and move the clock to see reminders fire.
import readline from 'node:readline';
import fs from 'node:fs';
import { loadConfig } from '../src/config.js';
import { createApp } from '../src/app.js';
import { fileStore } from '../src/store.js';
import { istToMs, ist } from '../src/time.js';

const env = { ...process.env, MEMBERS: process.env.MEMBERS || 'Me:911,Harsh:912,Harshal:913,Yash:914' };
const cfg = loadConfig(env);
const file = 'sim-state.json';
if (process.argv.includes('--fresh') && fs.existsSync(file)) fs.unlinkSync(file);

let now = istToMs(cfg.startMonday, '08:00');
const sender = {
  async send(member, text) { console.log(`\n\x1b[36m📤 to ${member.name}:\x1b[0m\n${text}`); },
};
const app = createApp({ cfg, store: fileStore(file), sender, clock: () => now });

const names = cfg.members.map((m) => m.id).join(', ');
console.log(`
🧪 Duty bot simulator  (state saved in ${file}; run with --fresh to reset)
  <name>: <message>      e.g.  harsh: cant kitchen     me: status     yash: away 20-12 to 22-12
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
      const [who, ...rest] = line.split(':');
      const m = cfg.members.find((x) => x.id === who.trim().toLowerCase());
      if (!m) console.log(`Unknown member "${who}". Use one of: ${names}`);
      else await app.inbound(m.id, rest.join(':').trim());
    } else if (line) {
      console.log('Type  <name>: <message>  or a /command');
    }
  } catch (err) {
    console.error(err);
  }
  rl.prompt();
}
