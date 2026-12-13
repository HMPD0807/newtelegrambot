import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { toHtml } from '../src/telegram.js';
import { parseDate } from '../src/time.js';

test('Monday 09:00: chart to the group + personal duties to all 4, only once', () => {
  const ctx = setup();
  assert.equal(ctx.tick('2026-12-14', '08:50').filter((m) => m.text.includes('New week')).length, 0);
  const out = ctx.tick('2026-12-14', '09:05');
  assert.deepEqual(out.filter((m) => m.text.includes('New week')).map((m) => m.to), ['group']);
  assert.equal(out.filter((m) => m.text.includes('your duties this week')).length, 4);
  assert.equal(ctx.tick('2026-12-14', '09:15').filter((m) => m.text.includes('New week')).length, 0);
});

test('daily: morning + evening reminder to today\'s kitchen/hall people, not after done', () => {
  const ctx = setup();
  ctx.tick('2026-12-14', '09:05');
  // Tue 15: kitchen Me, hall Harshal
  const morning = ctx.tick('2026-12-15', '08:05').filter((m) => m.text.includes('Today'));
  assert.deepEqual(morning.map((m) => m.to).sort(), ['harshal', 'me']);
  ctx.say('2026-12-15', 'me', '/done kitchen', '13:00');
  const evening = ctx.tick('2026-12-15', '21:05').filter((m) => m.text.includes('Did you finish'));
  assert.deepEqual(evening.map((m) => m.to), ['harshal']);
});

test('Thursday nudge: weekly duties only, skips what is done', () => {
  const ctx = setup();
  ctx.tick('2026-12-14', '09:05');
  ctx.say('2026-12-16', 'harsh', '/done bathroom');
  const out = ctx.tick('2026-12-17', '19:05').filter((m) => m.text.includes('Midweek'));
  const harsh = out.find((m) => m.to === 'harsh');
  assert.ok(harsh && !harsh.text.includes('Bathroom') && harsh.text.includes('Vegetables'));
  assert.ok(!out.some((m) => m.text.includes('Kitchen')));
});

test('Saturday heads-up goes to the two mop people', () => {
  const ctx = setup();
  ctx.tick('2026-12-14', '09:05');
  const out = ctx.tick('2026-12-19', '19:05').filter((m) => m.text.includes('Heads-up'));
  assert.deepEqual(out.map((m) => m.to).sort(), ['harshal', 'yash']);
});

test('Sunday 21:30 weekly report to the group', () => {
  const ctx = setup();
  ctx.tick('2026-12-14', '09:05');
  ctx.say('2026-12-15', 'me', '/cant kitchen');
  ctx.say('2026-12-20', 'me', '/done', '18:00');
  const out = ctx.tick('2026-12-20', '21:35').filter((m) => m.text.includes('Weekly report'));
  assert.deepEqual(out.map((m) => m.to), ['group']);
  const t = out[0].text;
  for (const part of ['Done', 'Covered', 'Turn-swaps', 'Next week', 'Week 2', 'Kitchen']) assert.ok(t.includes(part), part);
  assert.ok(t.length < 3500);
});

test('next Monday closes last week and reports misses per person', () => {
  const ctx = setup();
  ctx.tick('2026-12-14', '09:05');
  for (let d = 0; d < 7; d++) for (const id of ['me', 'harsh', 'harshal']) ctx.say(`2026-12-${14 + d}`, id, '/done', '21:00');
  for (const id of ['me', 'harsh', 'harshal']) ctx.say('2026-12-20', id, '/done mop', '21:00');
  const out = ctx.tick('2026-12-21', '09:05');
  assert.ok(out[0].text.includes('Last week missed: Yash'), out[0].text);
  assert.equal(ctx.state.stats.yash.missed, 6); // veg, kitchen mop, kitchen Wed+Sun, hall Mon+Fri
});

test('DMart announcement on the 1st, reminder on the 20th', () => {
  const ctx = setup();
  const out = ctx.tick('2027-01-01', '10:05').filter((m) => m.text.includes('DMart duty'));
  assert.deepEqual(out.filter((m) => m.to !== 'group').map((m) => m.to).sort(), ['harsh', 'yash']);
  assert.equal(out.filter((m) => m.to !== 'group').length, 2);
  assert.equal(out.filter((m) => m.to === 'group').length, 1);
  const late = ctx.tick('2027-01-20', '10:05').filter((m) => m.text.includes("isn't done"));
  assert.equal(late.length, 2);
});

test('telegram html: bold converted, names escaped', () => {
  assert.equal(toHtml('*Kitchen* for <Harsh> & co'), '<b>Kitchen</b> for &lt;Harsh&gt; &amp; co');
});

test('date parsing', () => {
  assert.equal(parseDate('25-12', '2026-12-13'), '2026-12-25');
  assert.equal(parseDate('25dec', '2026-12-13'), '2026-12-25');
  assert.equal(parseDate('5-1', '2026-12-13'), '2027-01-05');
  assert.equal(parseDate('tomorrow', '2026-12-13'), '2026-12-14');
  assert.equal(parseDate('31-2', '2026-12-13'), null);
});

test('/guide explains duties, swaps, tally and reminders', () => {
  const ctx = setup();
  const t = ctx.say('2026-12-14', 'harsh', '/guide')[0].text;
  for (const part of ['Kitchen', 'Harsh → Me → Yash → Harshal', 'turn-swap', 'tally', 'missed', 'Reminders', '/away']) assert.ok(t.includes(part), part);
  for (const block of t.split('\n\n')) assert.ok(block.length < 4000);
});
