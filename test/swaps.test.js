import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../src/time.js';
import { assignment, setup } from './helpers.js';
import { announceWeek } from '../src/reminders.js';

/** Everyone marks everything done each week for `weeks` weeks, closing each week. */
function runWeeks(ctx, fromMonday, weeks) {
  for (let w = 0; w < weeks; w++) {
    const mon = addDays(fromMonday, 7 * w);
    announceWeek(ctx.at(mon, '09:00'), `W:${mon}`);
    for (const id of ['me', 'harsh', 'harshal', 'yash']) ctx.say(addDays(mon, 6), id, 'done', '21:00');
  }
  announceWeek(ctx.at(addDays(fromMonday, 7 * weeks), '09:00'), `W:${addDays(fromMonday, 7 * weeks)}`);
}

test("cant: someone covers, and you do the cover's next turn of the same duty", () => {
  const ctx = setup();
  // Week 2 (21 Dec): Me has Kitchen alone.
  ctx.at('2026-12-21').period('W:2026-12-21');
  const out = ctx.say('2026-12-21', 'me', "can't kitchen");
  const week2 = assignment(ctx.at('2026-12-21'), '2026-12-21');
  assert.ok(!week2.me);
  const cover = Object.keys(week2).find((k) => week2[k].includes('kitchen'));
  assert.notEqual(cover, 'me');
  assert.ok(out.some((m) => m.to === cover && m.text.includes('covering')));

  // Cover's next Kitchen turn goes to Me instead.
  const e = ctx.at('2026-12-21');
  let repaid = null;
  for (let w = 1; w <= 4 && !repaid; w++) {
    const mon = addDays('2026-12-21', 7 * w);
    const p = e.period(`W:${mon}`);
    const k = p.slots.find((s) => s.duty === 'kitchen');
    if (k.base === cover) repaid = { mon, k };
  }
  assert.ok(repaid, 'cover has a kitchen turn within 4 weeks');
  assert.equal(repaid.k.person, 'me');
  assert.ok(repaid.k.repaying);
});

test('tally is equal after a swap is paid back', () => {
  const ctx = setup();
  announceWeek(ctx.at('2026-12-14', '09:00'), 'W:2026-12-14');
  ctx.say('2026-12-14', 'yash', 'cant bathroom');
  runWeeks(ctx, '2026-12-14', 8);
  const done = Object.fromEntries(['me', 'harsh', 'harshal', 'yash'].map((id) => [id, ctx.state.stats[id].done]));
  assert.deepEqual(new Set(Object.values(done)).size, 1, JSON.stringify(done));
  assert.ok(ctx.state.debts.every((d) => d.status === 'settled'));
});

test('cant with a named person picks that person', () => {
  const ctx = setup();
  ctx.say('2026-12-14', 'harsh', 'cant kitchen yash');
  const p = ctx.at('2026-12-14').period('W:2026-12-14');
  assert.equal(p.slots.find((s) => s.duty === 'kitchen').person, 'yash');
});

test('veg cover never goes to the other veg partner', () => {
  const ctx = setup();
  ctx.say('2026-12-14', 'harshal', 'cant veg yash');
  const p = ctx.at('2026-12-14').period('W:2026-12-14');
  assert.deepEqual(p.slots.filter((s) => s.duty === 'veg').map((s) => s.person).sort(), ['harshal', 'yash']);
});

test('away for a week gets every duty covered', () => {
  const ctx = setup();
  ctx.say('2026-12-14', 'harshal', 'away 21-12 to 27-12');
  const a = assignment(ctx.at('2026-12-14'), '2026-12-21');
  assert.ok(!a.harshal, JSON.stringify(a));
});

test('a cover for a daily duty goes to someone without a daily duty', () => {
  const ctx = setup();
  for (let w = 0; w < 4; w++) {
    const mon = addDays('2026-12-14', 7 * w);
    const c = setup();
    const p = c.at(mon).period(`W:${mon}`);
    const kitchenPerson = p.slots.find((s) => s.duty === 'kitchen').person;
    c.say(mon, kitchenPerson, 'cant kitchen');
    const coverer = p.slots.find((s) => s.duty === 'kitchen').person;
    assert.ok(!p.slots.some((s) => s.person === coverer && s.duty === 'hall'), `week ${w + 1}`);
    assert.ok(!p.slots.some((s) => s.person === coverer && s.duty === 'mop'), `week ${w + 1}`);
  }
  void ctx;
});

test('away only on Sunday hands over just the Sunday mop', () => {
  const ctx = setup();
  ctx.say('2026-12-14', 'me', 'away 20-12');
  const p = ctx.at('2026-12-14').period('W:2026-12-14');
  assert.notEqual(p.slots.find((s) => s.duty === 'mop').person, 'me');
  assert.equal(p.slots.find((s) => s.duty === 'dustbin').person, 'me');
});

test('if the cover also cannot, it passes on and the debt follows', () => {
  const ctx = setup();
  ctx.say('2026-12-14', 'harsh', 'cant kitchen yash');
  ctx.say('2026-12-14', 'yash', 'cant kitchen me');
  const live = ctx.state.debts.filter((d) => d.status === 'open');
  assert.equal(live.length, 1);
  assert.equal(live[0].debtor, 'harsh');
  assert.equal(live[0].creditor, 'me');
});

test('a missed cover cancels the swap (nobody owes for work not done)', () => {
  const ctx = setup();
  ctx.say('2026-12-14', 'harsh', 'cant kitchen yash');
  announceWeek(ctx.at('2026-12-21', '09:00'), 'W:2026-12-21');
  assert.equal(ctx.state.debts[0].status, 'void');
  // Yash missed the covered kitchen plus his own bathroom + veg (nobody did anything that week).
  assert.equal(ctx.state.stats.yash.missed, 3);
  assert.equal(ctx.state.stats.harsh?.missed ?? 0, 0);
});

test('pausing a week shifts the rotation by one week', () => {
  const ctx = setup();
  const before = assignment(ctx.at('2026-12-14'), '2026-12-28');
  ctx.say('2026-12-14', 'me', 'pause 28-12');
  assert.equal(ctx.at('2026-12-14').period('W:2026-12-28'), null);
  assert.deepEqual(assignment(ctx.at('2026-12-14'), '2027-01-04'), before);
});

test('only the admin can pause', () => {
  const ctx = setup();
  const out = ctx.say('2026-12-14', 'yash', 'pause 28-12');
  assert.match(out[0].text, /Only the admin/);
});

test('done marks only my duties; done dmart marks the pair', () => {
  const ctx = setup();
  ctx.say('2026-12-14', 'me', 'done');
  const p = ctx.at('2026-12-14').period('W:2026-12-14');
  assert.ok(p.slots.filter((s) => s.person === 'me').every((s) => s.done));
  assert.ok(p.slots.filter((s) => s.person !== 'me').every((s) => !s.done));
  ctx.say('2026-12-14', 'me', 'done dmart');
  const m = ctx.at('2026-12-14').period('M:2026-12');
  assert.ok(m.slots.every((s) => s.done));
});
