import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../src/time.js';
import { IDS, daily, setup, weekly } from './helpers.js';

test('week 1 (14 Dec) is exactly what was agreed', () => {
  const { at } = setup();
  assert.deepEqual(weekly(at('2026-12-14'), '2026-12-14'), {
    me: ['dustbin'],
    harsh: ['bathroom', 'veg'],
    harshal: ['hmop'],
    yash: ['kmop', 'veg'],
  });
});

test('daily kitchen goes Harsh, Me, Yash, Harshal; hall is always someone else', () => {
  const { at } = setup();
  const e = at('2026-12-14');
  const expectKitchen = ['harsh', 'me', 'yash', 'harshal'];
  const expectHall = ['yash', 'harshal', 'harsh', 'me'];
  for (let d = 0; d < 28; d++) {
    const date = addDays('2026-12-14', d);
    const { kitchen, hall } = daily(e, date);
    assert.equal(kitchen, expectKitchen[d % 4], date);
    assert.equal(hall, expectHall[d % 4], date);
    assert.notEqual(kitchen, hall);
  }
});

test('over 4 weeks everyone does exactly the same work', () => {
  const { at } = setup();
  const e = at('2026-12-14');
  const count = Object.fromEntries(IDS.map((id) => [id, {}]));
  for (let w = 0; w < 4; w++) {
    for (const s of e.period(`W:${addDays('2026-12-14', 7 * w)}`).slots) {
      count[s.person][s.duty] = (count[s.person][s.duty] ?? 0) + 1;
    }
  }
  for (const id of IDS) {
    assert.deepEqual(count[id], { dustbin: 1, bathroom: 1, veg: 2, kmop: 1, hmop: 1, kitchen: 7, hall: 7 }, id);
  }
});

test('DMart: January is Yash + Harsh, then all 6 pairs within 6 months', () => {
  const { at } = setup();
  const e = at('2026-12-14');
  assert.equal(e.period('M:2026-12'), null);
  assert.deepEqual(e.period('M:2027-01').slots.map((s) => s.person).sort(), ['harsh', 'yash']);
  const seen = new Set();
  for (const m of ['2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06']) {
    seen.add(e.period(`M:${m}`).slots.map((s) => s.person).sort().join('+'));
  }
  assert.equal(seen.size, 6);
});

test('nothing is assigned before the start date', () => {
  const { at } = setup();
  assert.equal(at('2026-12-10').period('W:2026-12-07'), null);
});
