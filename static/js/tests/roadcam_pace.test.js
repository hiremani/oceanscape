import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PACE, Pacer } from '../roadcam_pace.js';

const OFFSET = 123456;    // the page's clock minus the comma's, ms
const BASE = 1000;        // the first frame's capture time, ms
const f = (id) => ({ frameId: id, tsNs: (BASE + id * 50) * 1e6 });   // 20 frames a second
/** Feeds frames with the given arrival lateness (ms each) and returns when each was released, checking every ms. */
function run(lates, pacer = new Pacer()) {
  const arrive = lates.map((late, i) => BASE + i * 50 + OFFSET + late);
  const out = [];
  let k = 0;
  for (let now = BASE + OFFSET; now < BASE + OFFSET + lates.length * 50 + 2000 && out.length < lates.length; now++) {
    while (k < arrive.length && arrive[k] <= now) pacer.push(f(k), arrive[k++]);
    for (let fr = pacer.next(now); fr; fr = pacer.next(now)) out.push({ id: fr.frameId, at: now });
  }
  return out;
}
const gaps = (out) => out.slice(1).map((o, i) => o.at - out[i].at);

test('a steady link: frames leave 50 ms apart, one frame late', () => {
  const out = run(Array(60).fill(0));
  assert.equal(out.length, 60);
  assert.ok(gaps(out).every(g => g === 50));
  assert.equal(out[10].at - (BASE + 10 * 50 + OFFSET), PACE.minMs);
});

test('frames that arrive in bunches leave evenly spaced once the delay has grown', () => {
  // every third frame on time, the two before it held back and delivered with it: 100, 50, 0 ms late
  const lates = Array.from({ length: 120 }, (_, i) => [100, 50, 0][i % 3]);
  const out = run(lates);
  assert.deepEqual(out.map(o => o.id), lates.map((_, i) => i));          // in order, none lost
  const settled = gaps(out).slice(60);
  assert.ok(settled.every(g => g === 50), `gaps ${settled.slice(0, 12)}`);
  // without the buffer the same frames come 0, 0, 150 ms apart
});

test('the delay follows the lateness seen, between its limits', () => {
  const p = new Pacer();
  run(Array.from({ length: 100 }, (_, i) => (i % 2 ? 80 : 0)), p);
  assert.equal(p.delay, 80 + PACE.marginMs);
  const q = new Pacer();
  run(Array.from({ length: 100 }, (_, i) => (i % 2 ? 900 : 0)), q);
  assert.equal(q.delay, PACE.maxMs);
  const r = new Pacer();
  run(Array(100).fill(0), r);
  assert.equal(r.delay, PACE.minMs);
});

test('a link that falls behind is not paced: the backlog goes at once', () => {
  const p = new Pacer();
  for (let i = 0; i < 10; i++) p.push(f(i), BASE + OFFSET + i * 50);
  // a stall: 20 frames land together 1.5 s late
  const now = BASE + OFFSET + 30 * 50 + 1500;
  for (let i = 10; i < 30; i++) p.push(f(i), now);
  let n = 0;
  while (p.next(now)) n++;
  assert.equal(n, 30);
});

test('a frame without a capture time is released at once', () => {
  const p = new Pacer();
  p.push({ frameId: 1 }, 1000);
  assert.equal(p.next(1000).frameId, 1);
});

test('clock drift does not pin the smallest difference', () => {
  // the comma's clock runs slow: the difference grows 1 ms a second, for two minutes
  const p = new Pacer();
  let late = -Infinity;
  for (let i = 0; i < 2400; i++) {
    const now = BASE + OFFSET + i * 50 + i * 0.05;
    p.push(f(i), now);
    const due = p.dueAt();
    late = Math.max(late, now - due);       // how far past its release time a frame already is on arrival
    while (p.next(now + 1000)) { /* drain */ }
  }
  assert.ok(late < 0, `a frame arrived ${late} ms after its release time`);
  assert.ok(p.delay <= PACE.minMs + 10, `delay ${p.delay}`);
});

test('a comma restart (a new clock) starts the history again', () => {
  const p = new Pacer();
  for (let i = 0; i < 20; i++) p.push(f(i), BASE + OFFSET + i * 50);
  while (p.next(1e12)) { /* drain */ }
  p.push({ frameId: 0, tsNs: 1e6 }, OFFSET + 5000000);   // capture times start over
  assert.equal(p.delay, PACE.minMs);
  assert.ok(p.dueAt() <= OFFSET + 5000000 + PACE.minMs);
});

test('clear drops the queue and keeps the link history', () => {
  const p = new Pacer();
  run(Array.from({ length: 60 }, (_, i) => (i % 2 ? 80 : 0)), p);
  p.push(f(100), BASE + OFFSET + 5000);
  p.clear();
  assert.equal(p.length, 0);
  assert.equal(p.delay, 80 + PACE.marginMs);
});
