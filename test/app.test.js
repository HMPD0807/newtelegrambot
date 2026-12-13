import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config.js';
import { createApp } from '../src/app.js';
import { memoryStore } from '../src/store.js';
import { istToMs } from '../src/time.js';

const GROUP = -500;

function setupApp({ failDmTo = [] } = {}) {
  const cfg = loadConfig({}, { members: [{ id: 'me', name: 'Me' }, { id: 'harsh', name: 'Harsh' }, { id: 'harshal', name: 'Harshal' }, { id: 'yash', name: 'Yash' }], admin: 'me' });
  const sent = [];
  const left = [];
  const bot = {
    async sendHtml(chatId, html) {
      if (failDmTo.includes(chatId)) throw Object.assign(new Error('Forbidden: bot can\'t initiate conversation'), { code: 403 });
      sent.push({ chatId, html });
    },
    async leaveChat(chatId) { left.push(chatId); },
  };
  const store = memoryStore();
  const app = createApp({ cfg, store, bot, clock: () => istToMs('2026-12-15', '12:00'), log: { warn() {}, error() {} } });
  const say = (userId, text, chatId = userId) => app.inbound({ userId, chatId, isPrivate: chatId > 0, text });
  /** Admin links privately and sets the group. */
  const bootstrap = async () => { await say(1, '/iam me'); await say(1, '/setgroup', GROUP); sent.length = 0; };
  return { app, sent, left, say, store, bootstrap };
}

test('only the admin can link from a private chat, and only once', async () => {
  const { sent, say, store } = setupApp();
  await say(11, '/iam harsh');                      // stranger tries privately
  assert.equal((await store.load()).links.harsh, undefined);
  await say(1, '/iam me');                          // admin links
  assert.equal((await store.load()).links.me, 1);
  await say(99, '/iam me');                         // someone else tries to grab admin
  assert.equal((await store.load()).links.me, 1);
  assert.match(sent.at(-1).html, /private bot/);
});

test('roommates link only inside our group', async () => {
  const { say, store, bootstrap, sent } = setupApp();
  await bootstrap();
  await say(2, '/iam harsh', GROUP);
  assert.equal((await store.load()).links.harsh, 2);
  assert.ok(sent.some((m) => m.chatId === 1 && m.html.includes('Harsh just linked'))); // admin notified
  await say(3, '/iam harsh', GROUP);                // second account can't take Harsh
  assert.equal((await store.load()).links.harsh, 2);
});

test('strangers in private get one line and nothing works', async () => {
  const { sent, say, bootstrap } = setupApp();
  await bootstrap();
  await say(77, '/status');
  assert.equal(sent.length, 1);
  assert.match(sent[0].html, /private bot/);
  assert.doesNotMatch(sent[0].html, /Kitchen/);
});

test('the bot leaves any other group', async () => {
  const { say, left, sent, bootstrap, app } = setupApp();
  await bootstrap();
  await say(1, '/status', -999);
  assert.deepEqual(left, [-999]);
  assert.equal(sent.length, 0);
  await app.addedToChat(-888);
  assert.deepEqual(left, [-999, -888]);
});

test('/setgroup is admin-only; covers are posted in the group', async () => {
  const { sent, say, bootstrap } = setupApp();
  await bootstrap();
  await say(2, '/iam harsh', GROUP);
  await say(2, '/setgroup', GROUP);
  assert.match(sent.at(-1).html, /Only the admin/);
  sent.length = 0;
  await say(2, '/cant kitchen', GROUP);
  assert.ok(sent.some((m) => m.chatId === GROUP && m.html.includes('does <b>Kitchen</b>')));
  assert.ok(sent.some((m) => m.chatId === 2));
});

test('in the group, unknown chatter is ignored; in private it gets help', async () => {
  const { sent, say, bootstrap } = setupApp();
  await bootstrap();
  await say(1, 'lol who ate my maggi', GROUP);
  assert.equal(sent.length, 0);
  await say(1, 'lol who ate my maggi');
  assert.match(sent.at(-1).html, /help/);
});

test('if a DM fails, the message goes to the group with a mention', async () => {
  const { sent, say, app, bootstrap } = setupApp({ failDmTo: [2] });
  await bootstrap();
  await say(2, '/iam harsh', GROUP);
  sent.length = 0;
  await app.tick(); // Tuesday noon: weekly announcement still due
  assert.ok(sent.some((m) => m.chatId === GROUP && m.html.includes('tg://user?id=2')));
});
