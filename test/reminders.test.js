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

test('daily nudge only to Kitchen/Hall people, and not after done', () => {
  const ctx = setup();
  ctx.tick('2026-12-14', '09:05');
  const out = ctx.tick('2026-12-15', '20:05').filter((m) => m.text.includes('Quick reminder'));
  assert.deepEqual(out.map((m) => m.to).sort(), ['harsh', 'harshal']);
});

test('Thursday nudge skips people who are done', () => {
  const ctx = setup();
  ctx.tick('2026-12-14', '09:05');
  ctx.say('2026-12-16', 'yash', 'done bathroom');
  const out = ctx.tick('2026-12-17', '19:05').filter((m) => m.text.includes('Midweek'));
  const yash = out.find((m) => m.to === 'yash');
  assert.ok(yash && !yash.text.includes('Bathroom') && yash.text.includes('Vegetables'));
});

test('Saturday heads-up goes to the Sunday mop person', () => {
  const ctx = setup();
  ctx.tick('2026-12-14', '09:05');
  const out = ctx.tick('2026-12-19', '19:05').filter((m) => m.text.includes('Heads-up'));
  assert.deepEqual(out.map((m) => m.to), ['me']);
});

test('Sunday 21:30 weekly report to the group: done, pending, covered, swaps, next week', () => {
  const ctx = setup();
  ctx.tick('2026-12-14', '09:05');
  ctx.say('2026-12-15', 'harsh', 'cant kitchen');
  ctx.say('2026-12-20', 'me', 'done', '18:00');
  const out = ctx.tick('2026-12-20', '21:35').filter((m) => m.text.includes('Weekly report'));
  assert.deepEqual(out.map((m) => m.to), ['group']);
  const t = out[0].text;
  for (const part of ['Done', 'Pending', 'Covered', 'Turn-swaps', 'Next week', 'Week 2']) assert.ok(t.includes(part), part);
  assert.ok(require_len(t));
});

function require_len(t) { return t.length < 1500; }

test('next Monday closes last week and reports misses', () => {
  const ctx = setup();
  ctx.tick('2026-12-14', '09:05');
  for (const id of ['me', 'harsh', 'harshal']) ctx.say('2026-12-20', id, 'done', '21:00');
  const out = ctx.tick('2026-12-21', '09:05');
  assert.ok(out[0].text.includes('Last week missed: Yash'));
  assert.equal(ctx.state.stats.yash.missed, 2);
});

test('DMart announcement on the 1st, reminder on the 20th', () => {
  const ctx = setup();
  const out = ctx.tick('2027-01-01', '10:05').filter((m) => m.text.includes('DMart duty'));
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
