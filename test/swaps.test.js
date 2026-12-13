import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../src/time.js';
import { IDS, daily, setup, weekly } from './helpers.js';
import { announceWeek } from '../src/reminders.js';

test("cant kitchen: someone covers today, and you do the cover's next kitchen day", () => {
  const ctx = setup();
  // Tue 15: Me has kitchen.
  const out = ctx.say('2026-12-15', 'me', '/cant kitchen');
  const e = ctx.at('2026-12-15');
  const cover = daily(e, '2026-12-15').kitchen;
  assert.notEqual(cover, 'me');
  assert.notEqual(cover, daily(e, '2026-12-15').hall, 'cover should not also have hall that day');
  assert.ok(out.some((m) => m.to === 'group' && m.text.includes('does *Kitchen*')));
  // Cover's next kitchen day is now Me's.
  const p = e.period('W:2026-12-14');
  const repay = p.slots.find((s) => s.duty === 'kitchen' && s.repaying);
  assert.ok(repay, 'repayment scheduled');
  assert.equal(repay.person, 'me');
  assert.equal(repay.base, cover);
  assert.ok(repay.date > '2026-12-15');
});

test('cant kitchen <day> picks that day', () => {
  const ctx = setup();
  ctx.say('2026-12-14', 'harsh', '/cant kitchen fri');
  const e = ctx.at('2026-12-14');
  assert.notEqual(daily(e, '2026-12-18').kitchen, 'harsh');
  assert.equal(daily(e, '2026-12-14').kitchen, 'harsh');
});

test('tally is equal after swaps are paid back', () => {
  const ctx = setup();
  announceWeek(ctx.at('2026-12-14', '09:00'), 'W:2026-12-14');
  ctx.say('2026-12-14', 'harsh', '/cant bathroom');
  ctx.say('2026-12-15', 'me', '/cant kitchen');
  for (let w = 0; w < 8; w++) {
    const mon = addDays('2026-12-14', 7 * w);
    if (w > 0) announceWeek(ctx.at(mon, '09:00'), `W:${mon}`);
    for (let d = 0; d < 7; d++) for (const id of IDS) ctx.say(addDays(mon, d), id, '/done', '21:00');
    for (const id of IDS) ctx.say(addDays(mon, 6), id, '/done mop', '21:00');
  }
  announceWeek(ctx.at('2027-02-08', '09:00'), 'W:2027-02-08');
  const done = IDS.map((id) => ctx.state.stats[id].done);
  assert.equal(new Set(done).size, 1, JSON.stringify(ctx.state.stats));
  assert.ok(ctx.state.stats.me.missed === 0);
  assert.ok(ctx.state.debts.every((d) => d.status === 'settled'), JSON.stringify(ctx.state.debts));
});

test('done kitchen marks only today; plain done marks everything due today', () => {
  const ctx = setup();
  ctx.say('2026-12-14', 'harsh', '/done kitchen');
  const p = ctx.at('2026-12-14').period('W:2026-12-14');
  const harshKitchen = p.slots.filter((s) => s.person === 'harsh' && s.duty === 'kitchen');
  assert.deepEqual(harshKitchen.map((s) => s.done), [true, false]); // Mon 14 done, Fri 18 not
  ctx.say('2026-12-14', 'harsh', '/done');
  assert.ok(p.slots.find((s) => s.person === 'harsh' && s.duty === 'bathroom').done);
  assert.ok(!p.slots.find((s) => s.duty === 'kitchen' && s.date === '2026-12-18').done);
});

test('away for a week: every slot covered', () => {
  const ctx = setup();
  ctx.say('2026-12-14', 'harshal', '/away 21-12 to 27-12');
  const p = ctx.at('2026-12-14').period('W:2026-12-21');
  assert.ok(!p.slots.some((s) => s.person === 'harshal'));
});

test('away for one day: only that day\'s duty moves', () => {
  const ctx = setup();
  ctx.say('2026-12-14', 'yash', '/away 16-12');
  const e = ctx.at('2026-12-14');
  assert.notEqual(daily(e, '2026-12-16').kitchen, 'yash');
  assert.equal(weekly(e, '2026-12-14').yash.includes('veg'), true);
});

test('veg cover never goes to the other veg partner', () => {
  const ctx = setup();
  ctx.say('2026-12-14', 'harsh', '/cant veg yash');
  const p = ctx.at('2026-12-14').period('W:2026-12-14');
  assert.deepEqual(p.slots.filter((s) => s.duty === 'veg').map((s) => s.person).sort(), ['harsh', 'yash']);
});

test('cover chain: debt follows to the final cover', () => {
  const ctx = setup();
  ctx.say('2026-12-14', 'harsh', '/cant bathroom yash');
  ctx.say('2026-12-14', 'yash', '/cant bathroom me');
  const live = ctx.state.debts.filter((d) => d.status === 'open' || d.status === 'scheduled');
  assert.equal(live.length, 1);
  assert.equal(live[0].debtor, 'harsh');
  assert.equal(live[0].creditor, 'me');
});

test('a missed cover cancels the swap', () => {
  const ctx = setup();
  ctx.say('2026-12-14', 'harsh', '/cant bathroom yash');
  announceWeek(ctx.at('2026-12-21', '09:00'), 'W:2026-12-21');
  assert.equal(ctx.state.debts[0].status, 'void');
});

test('pausing a week shifts the rotation by one week', () => {
  const ctx = setup();
  const before = weekly(ctx.at('2026-12-14'), '2026-12-28');
  const beforeDay = daily(ctx.at('2026-12-14'), '2026-12-28');
  ctx.say('2026-12-14', 'me', '/pause 28-12');
  assert.equal(ctx.at('2026-12-14').period('W:2026-12-28'), null);
  assert.deepEqual(weekly(ctx.at('2026-12-14'), '2027-01-04'), before);
  assert.deepEqual(daily(ctx.at('2026-12-14'), '2027-01-04'), beforeDay);
});

test('only the admin can pause', () => {
  const ctx = setup();
  const out = ctx.say('2026-12-14', 'yash', '/pause 28-12');
  assert.match(out[0].text, /Only the admin/);
});

test('"kitchen mop" and "hall mop" are understood', () => {
  const ctx = setup();
  const out = ctx.say('2026-12-20', 'yash', '/done kitchen mop');
  assert.match(out[0].text, /Kitchen mop/);
  const out2 = ctx.say('2026-12-14', 'harshal', '/cant hall mop');
  assert.ok(out2.some((m) => m.to === 'group' && m.text.includes('Hall mop')));
});
