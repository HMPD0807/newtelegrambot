import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../src/time.js';
import { assignment, setup } from './helpers.js';

test('week 1 matches the agreed chart', () => {
  const { at } = setup();
  assert.deepEqual(assignment(at('2026-12-14'), '2026-12-14'), {
    me: ['dustbin', 'mop'],
    harsh: ['kitchen'],
    harshal: ['hall', 'veg'],
    yash: ['bathroom', 'veg'],
  });
});

test('weeks 2-4 match the agreed chart', () => {
  const { at } = setup();
  const e = at('2026-12-14');
  assert.deepEqual(assignment(e, '2026-12-21').me, ['kitchen']);
  assert.deepEqual(assignment(e, '2026-12-21').harsh, ['hall', 'veg']);
  assert.deepEqual(assignment(e, '2026-12-28').yash, ['kitchen']);
  assert.deepEqual(assignment(e, '2027-01-04').me, ['bathroom', 'veg']);
  assert.deepEqual(assignment(e, '2027-01-04').harsh, ['dustbin', 'mop']);
});

test('over 4 weeks everyone does exactly 7 duties, each single duty once and veg twice', () => {
  const { at } = setup();
  const e = at('2026-12-14');
  const count = {};
  for (let w = 0; w < 4; w++) {
    for (const [who, duties] of Object.entries(assignment(e, addDays('2026-12-14', 7 * w)))) {
      for (const d of duties) { count[who] ??= {}; count[who][d] = (count[who][d] ?? 0) + 1; }
    }
  }
  for (const who of ['me', 'harsh', 'harshal', 'yash']) {
    assert.deepEqual(count[who], { kitchen: 1, hall: 1, bathroom: 1, dustbin: 1, mop: 1, veg: 2 }, who);
  }
});

test('nobody gets Kitchen and Sunday mop in the same week', () => {
  const { at } = setup();
  const e = at('2026-12-14');
  for (let w = 0; w < 8; w++) {
    for (const duties of Object.values(assignment(e, addDays('2026-12-14', 7 * w)))) {
      assert.ok(!(duties.includes('kitchen') && duties.includes('mop')));
    }
  }
});

test('DMart pairs cover all 6 combinations over 6 months', () => {
  const { at } = setup();
  const e = at('2026-12-14');
  const seen = new Set();
  for (const m of ['2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05']) {
    seen.add(e.period(`M:${m}`).slots.map((s) => s.person).sort().join('+'));
  }
  assert.equal(seen.size, 6);
});

test('nothing is assigned before the start date', () => {
  const { at } = setup();
  assert.equal(at('2026-12-10').period('W:2026-12-07'), null);
});
