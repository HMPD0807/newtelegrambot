import crypto from 'node:crypto';
import express from 'express';
import { loadConfig } from './config.js';
import { makeStore } from './store.js';
import { makeSender } from './whatsapp.js';
import { createApp } from './app.js';

const env = process.env;
const cfg = loadConfig(env);
const store = await makeStore(env);
const sender = makeSender(env);
const app = createApp({ cfg, store, sender });

if (!env.TICK_KEY) console.warn('⚠️  TICK_KEY is not set: /tick is disabled, so no reminders will be sent.');
if (!env.APP_SECRET) console.warn('⚠️  APP_SECRET is not set: webhook signatures are not checked.');

const server = express();
server.use(express.json({ verify: (req, _res, buf) => { req.rawBody = buf; } }));

server.get('/', (_req, res) => res.send('Roommate duty bot is running ✅'));

// Meta calls this once when you save the webhook URL.
server.get('/webhook', (req, res) => {
  if (req.query['hub.mode'] === 'subscribe' && env.VERIFY_TOKEN && req.query['hub.verify_token'] === env.VERIFY_TOKEN) {
    return res.status(200).send(req.query['hub.challenge']);
  }
  res.sendStatus(403);
});

// Incoming WhatsApp messages.
server.post('/webhook', (req, res) => {
  if (env.APP_SECRET && !validSignature(req)) return res.sendStatus(401);
  res.sendStatus(200); // answer Meta fast; process afterwards

  for (const entry of req.body?.entry ?? []) {
    for (const change of entry.changes ?? []) {
      for (const msg of change.value?.messages ?? []) {
        const text = msg.text?.body ?? msg.button?.text ?? msg.interactive?.button_reply?.title;
        if (!text) continue;
        const member = app.findByPhone(msg.from);
        if (!member) {
          console.log(`Ignoring message from unknown number ending ${String(msg.from).slice(-4)}`);
          continue;
        }
        app.inbound(member.id, text).catch((err) => console.error('inbound failed:', err));
      }
    }
  }
});

// cron-job.org calls this every ~10 minutes. It sends due reminders and keeps Render awake.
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

function validSignature(req) {
  const sig = req.get('x-hub-signature-256') ?? '';
  const expected = `sha256=${crypto.createHmac('sha256', env.APP_SECRET).update(req.rawBody ?? '').digest('hex')}`;
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

const port = Number(env.PORT) || 3000;
server.listen(port, () => {
  console.log(`🤖 Duty bot listening on :${port} | storage: ${store.kind} | ${sender.dry ? 'DRY RUN (printing messages)' : 'sending via WhatsApp'}`);
  console.log(`   Members: ${cfg.members.map((m) => m.name + (m.admin ? ' (admin)' : '')).join(', ')} | rotation starts ${cfg.startMonday}`);
});
