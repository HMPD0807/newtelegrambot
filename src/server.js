import { createHash } from 'node:crypto';
import express from 'express';
import { loadConfig } from './config.js';
import { makeStore } from './store.js';
import { BOT_COMMANDS, makeTelegram } from './telegram.js';
import { createApp } from './app.js';

// Telegram only allows A-Z a-z 0-9 _ - in the webhook secret, so hash whatever was configured.
const hookSecret = process.env.TELEGRAM_SECRET
  ? createHash('sha256').update(process.env.TELEGRAM_SECRET).digest('hex')
  : undefined;

/*
 * Two ways to run:
 *  - On Render: PUBLIC_URL (or Render's own RENDER_EXTERNAL_URL) is set, so Telegram pushes
 *    messages to /telegram (webhook). cron-job.org calls /tick to send reminders and keep it awake.
 *  - On your PC: no public URL, so the bot asks Telegram for new messages itself (long polling)
 *    and checks reminders every minute. Nothing else needed.
 */
const env = process.env;
const cfg = loadConfig(env);
const store = await makeStore(env);
const bot = makeTelegram(env.TELEGRAM_BOT_TOKEN);
const me = bot.dry ? null : await bot.api('getMe').catch(() => null);
const app = createApp({ cfg, store, bot, botName: me?.username ?? null });
const UPDATES = ['message', 'my_chat_member'];
const publicUrl = env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || '';

if (!env.TELEGRAM_BOT_TOKEN) console.warn('⚠️  TELEGRAM_BOT_TOKEN is not set: messages are only printed.');

async function handleUpdate(update) {
  // Bot was added to a group: leave immediately if it's not our group.
  const added = update.my_chat_member;
  if (added && added.chat.type !== 'private' && ['member', 'administrator'].includes(added.new_chat_member?.status)) {
    await app.addedToChat(added.chat.id);
    return;
  }
  const msg = update.message;
  if (!msg?.text || !msg.from || msg.from.is_bot) return;
  console.log(`📩 ${msg.chat.type === 'private' ? 'DM' : `group ${msg.chat.id}`} from user ${msg.from.id}: ${msg.text.slice(0, 40)}`);
  await app.inbound({
    userId: msg.from.id,
    chatId: msg.chat.id,
    isPrivate: msg.chat.type === 'private',
    text: msg.text,
  });
}

const server = express();
server.use(express.json());

server.get('/', (_req, res) => res.send('Roommate duty bot is running ✅'));

server.post('/telegram', (req, res) => {
  if (hookSecret && req.get('x-telegram-bot-api-secret-token') !== hookSecret) return res.sendStatus(401);
  res.sendStatus(200);
  handleUpdate(req.body).catch((err) => console.error('update failed:', err));
});

server.all('/tick', async (req, res) => {
  if (!env.TICK_KEY || req.query.key !== env.TICK_KEY) return res.sendStatus(403);
  try {
    const out = await app.tick();
    res.send(`ok (${out.length} messages)`);
  } catch (err) {
    console.error('tick failed:', err);
    res.status(500).send('tick failed');
  }
});

const port = Number(env.PORT) || 3000;
server.listen(port, async () => {
  console.log(`🤖 Duty bot on :${port} | storage: ${store.kind} | members: ${cfg.members.map((m) => m.name + (m.admin ? ' (admin)' : '')).join(', ')} | rotation starts ${cfg.startMonday}`);
  // Reminders: check every minute while running (the /tick URL does the same from outside).
  setInterval(() => app.tick().catch((err) => console.error('tick failed:', err)), 60_000);
  app.tick().catch((err) => console.error('tick failed:', err));
  if (bot.dry) return;

  await bot.api('setMyCommands', { commands: BOT_COMMANDS }).catch((err) => console.warn(err.message));
  if (publicUrl) {
    await bot.api('setWebhook', {
      url: `${publicUrl.replace(/\/$/, '')}/telegram`,
      secret_token: hookSecret,
      allowed_updates: UPDATES,
    });
    console.log(`📡 Webhook mode: ${publicUrl}/telegram`);
  } else {
    await bot.api('deleteWebhook', {});
    console.log('🔄 Polling mode (running on your PC). Press Ctrl+C to stop.');
    poll();
  }
});

async function poll() {
  let offset = 0;
  for (;;) {
    try {
      const updates = await bot.api('getUpdates', { offset, timeout: 30, allowed_updates: UPDATES });
      for (const u of updates) {
        offset = u.update_id + 1;
        await handleUpdate(u).catch((err) => console.error('update failed:', err));
      }
    } catch (err) {
      console.error('polling error:', err.message);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}
