import test from 'node:test';
import assert from 'node:assert/strict';
import { daily, setup, weekly } from './helpers.js';

test('short holiday (Thu-Fri): no duties those days, daily order continues, weekly stays', () => {
  const ctx = setup();
  ctx.say('2026-12-14', 'me', '/holiday 17-12 to 18-12');
  const e = ctx.at('2026-12-14');
  const p = e.period('W:2026-12-14');
  assert.ok(!p.slots.some((s) => s.date === '2026-12-17' || s.date === '2026-12-18'));
  // Thu was Harshal's kitchen day -> moves to Sat; then Sun = Harsh (next in order)
  assert.equal(daily(e, '2026-12-19').kitchen, 'harshal');
  assert.equal(daily(e, '2026-12-20').kitchen, 'harsh');
  assert.deepEqual(weekly(e, '2026-12-14').me, ['dustbin']);
});

test('whole week holiday: weekly duties carry to next week', () => {
  const ctx = setup();
  const planned = weekly(ctx.at('2026-12-14'), '2026-12-21');
  const plannedDay = daily(ctx.at('2026-12-14'), '2026-12-21');
  ctx.say('2026-12-14', 'me', '/holiday 21-12 to 27-12');
  const e = ctx.at('2026-12-14');
  assert.equal(e.period('W:2026-12-21'), null);
  assert.deepEqual(weekly(e, '2026-12-28'), planned);
  assert.deepEqual(daily(e, '2026-12-28'), plannedDay);
});

test('4-day holiday (Wed-Sat): weekly carries forward, remaining days still get kitchen/hall', () => {
  const ctx = setup();
  const planned = weekly(ctx.at('2026-12-14'), '2026-12-21');
  ctx.say('2026-12-14', 'me', '/holiday 23-12 to 26-12');
  const e = ctx.at('2026-12-14');
  const p = e.period('W:2026-12-21');
  assert.ok(!p.slots.some((s) => !s.date || s.duty === 'kmop' || s.duty === 'hmop'));
  assert.equal(p.slots.filter((s) => s.duty === 'kitchen').length, 3); // Mon, Tue, Sun
  assert.deepEqual(weekly(e, '2026-12-28'), planned);
});

test('holiday keeps work already marked done this week', () => {
  const ctx = setup();
  ctx.say('2026-12-14', 'harsh', '/done kitchen');
  ctx.say('2026-12-15', 'me', '/holiday 16-12 to 20-12', '10:00');
  const p = ctx.at('2026-12-15').period('W:2026-12-14');
  assert.ok(p.slots.find((s) => s.duty === 'kitchen' && s.date === '2026-12-14').done);
});

test('cancelholiday restores the normal chart; only admin can set holidays', () => {
  const ctx = setup();
  const before = weekly(ctx.at('2026-12-14'), '2026-12-21');
  const out = ctx.say('2026-12-14', 'yash', '/holiday 21-12 to 27-12');
  assert.match(out[0].text, /Only the admin/);
  ctx.say('2026-12-14', 'me', '/holiday 21-12 to 27-12');
  ctx.say('2026-12-14', 'me', '/cancelholiday 23-12');
  assert.deepEqual(weekly(ctx.at('2026-12-14'), '2026-12-21'), before);
});

test('chart shows holiday days', () => {
  const ctx = setup();
  ctx.say('2026-12-14', 'me', '/holiday 17-12 to 18-12');
  const out = ctx.say('2026-12-14', 'yash', '/status');
  assert.match(out[0].text, /Thu 17: 🏖️ holiday/);
});
