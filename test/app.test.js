import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config.js';
import { createApp } from '../src/app.js';
import { memoryStore } from '../src/store.js';
import { istToMs } from '../src/time.js';

function setupApp({ failDmTo = [] } = {}) {
  const cfg = loadConfig({}, { members: [{ id: 'me', name: 'Me' }, { id: 'harsh', name: 'Harsh' }, { id: 'harshal', name: 'Harshal' }, { id: 'yash', name: 'Yash' }], admin: 'me' });
  const sent = [];
  const bot = {
    async sendHtml(chatId, html) {
      if (failDmTo.includes(chatId)) throw Object.assign(new Error('Forbidden: bot can\'t initiate conversation'), { code: 403 });
      sent.push({ chatId, html });
    },
  };
  const store = memoryStore();
  const app = createApp({ cfg, store, bot, clock: () => istToMs('2026-12-15', '12:00'), log: { warn() {}, error() {} } });
  const say = (userId, text, chatId = userId) => app.inbound({ userId, chatId, isPrivate: chatId > 0, text });
  return { app, sent, say, store };
}

test('/iam links a Telegram account to a roommate, once', async () => {
  const { sent, say, store } = setupApp();
  await say(11, '/status');
  assert.match(sent.at(-1).html, /iam/);
  await say(11, '/iam harsh');
  assert.equal((await store.load()).links.harsh, 11);
  await say(22, '/iam harsh');
  assert.match(sent.at(-1).html, /already linked/);
  await say(11, '/status');
  assert.match(sent.at(-1).html, /Your duties/);
});

test('/setgroup is admin-only, then group posts go to the group', async () => {
  const { sent, say } = setupApp();
  await say(1, '/iam me');
  await say(2, '/iam harsh');
  await say(2, '/setgroup', -500);
  assert.match(sent.at(-1).html, /Only the admin/);
  await say(1, '/setgroup@RoomDutyBot', -500);
  assert.equal(sent.at(-1).chatId, -500);
  sent.length = 0;
  await say(2, '/cant kitchen', -500);
  // group gets the reply + cover announcement; harsh and the cover get DMs
  assert.ok(sent.some((m) => m.chatId === -500 && m.html.includes('covers')));
  assert.ok(sent.some((m) => m.chatId === 2));
});

test('in the group, unknown chatter is ignored; in private it gets help', async () => {
  const { sent, say } = setupApp();
  await say(1, '/iam me');
  await say(1, '/setgroup', -500);
  sent.length = 0;
  await say(1, 'lol who ate my maggi', -500);
  assert.equal(sent.length, 0);
  await say(1, 'lol who ate my maggi');
  assert.match(sent.at(-1).html, /help/);
});

test('if a DM fails, the message goes to the group with a mention', async () => {
  const { sent, say, app } = setupApp({ failDmTo: [2] });
  await say(1, '/iam me');
  await say(2, '/iam harsh', -500);
  await say(1, '/setgroup', -500);
  sent.length = 0;
  await app.tick(); // Tuesday noon: weekly announcement still due (it's sent any day of the week)
  assert.ok(sent.some((m) => m.chatId === -500 && m.html.includes('tg://user?id=2')));
});
