// node --test static/js/tests/*.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ecef, ecefToMapMatrix, apply, realWorldWanted, nextGround, statusKind, pickGround, WGS84_A } from '../realworld_geom.js';

const near = (a, b, tol = 0.05) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);
const LAT = 37.535, LON = -121.945;          // Fremont
const M_PER_DEG = Math.PI / 180 * WGS84_A;    // close enough for 100 m offsets

test('ecef: the equator and the pole', () => {
  const [x, y, z] = ecef(0, 0, 0);
  near(x, WGS84_A); near(y, 0); near(z, 0);
  near(ecef(90, 0, 0)[2], 6356752.314, 0.01);
});

test('the origin goes to (0, 0, 0), a point h0 above it to the road', () => {
  const m = ecefToMapMatrix(LAT, LON, 0);
  apply(m, ecef(LAT, LON, 0)).forEach(v => near(v, 0, 1e-3));
  const m2 = ecefToMapMatrix(LAT, LON, -28);
  apply(m2, ecef(LAT, LON, -28)).forEach(v => near(v, 0, 1e-3));
  near(apply(m2, ecef(LAT, LON, -18))[1], 10, 1e-3);   // 10 m above the ground is Y = 10
});

test('axes: X = -north, Z = -east, Y = up (buildings.js _place)', () => {
  const m = ecefToMapMatrix(LAT, LON, 0);
  const north = apply(m, ecef(LAT + 100 / M_PER_DEG, LON, 0));
  near(north[0], -100, 0.5); near(north[2], 0, 0.5); near(north[1], 0, 0.01);
  const east = apply(m, ecef(LAT, LON + 100 / (M_PER_DEG * Math.cos(LAT * Math.PI / 180)), 0));
  near(east[2], -100, 0.5); near(east[0], 0, 0.5); near(east[1], 0, 0.01);
});

test('a proper rotation: no mirror image', () => {
  const m = ecefToMapMatrix(LAT, LON, 0);
  const det = m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]);
  near(det, 1, 1e-9);
});

test('drawn only when on, with a key, from above, with a position, above the resolution floor', () => {
  const ok = { setting: true, key: 'k', view: 'top', origin: {}, resolutionFloor: false };
  assert.deepEqual(realWorldWanted(ok), { on: true, why: null });
  assert.equal(realWorldWanted({ ...ok, view: 'drone' }).on, true);
  assert.equal(realWorldWanted({ ...ok, setting: undefined }).why, 'off');
  assert.equal(realWorldWanted({ ...ok, key: '' }).why, 'no-key');
  assert.equal(realWorldWanted({ ...ok, view: 'chase' }).why, 'view');
  assert.equal(realWorldWanted({ ...ok, origin: null }).why, 'no-position');
  assert.equal(realWorldWanted({ ...ok, resolutionFloor: true }).why, 'resolution');
});

test('ground: first found taken, then eased, a jump ignored', () => {
  assert.equal(nextGround(null, -27, 0.5), -27);
  const g = nextGround(-27, -25, 2, { tau: 2 });
  assert.ok(g > -27 && g < -25);
  assert.equal(nextGround(-27, 15, 0.5), -27);      // a roof or a bridge
  assert.equal(nextGround(-27, NaN, 0.5), -27);
});

test('a refused key waits for a new key; no signal or too many requests is tried again', () => {
  assert.equal(statusKind(200), null);
  assert.equal(statusKind(undefined), null);
  for (const st of [400, 401, 403, 404]) assert.equal(statusKind(st), 'key');
  for (const st of [408, 429, 500, 503]) assert.equal(statusKind(st), 'retry');
});

test('ground: the lowest surface at first (not a roof or a tree), then the first below the ray', () => {
  assert.equal(pickGround([12, 4, -0.3], false), -0.3);   // a car park roof, a tree, the road
  assert.equal(pickGround([-0.3, -20], true), -0.3);      // on a bridge: the deck, not the river
  assert.ok(Number.isNaN(pickGround([], true)));
  assert.ok(Number.isNaN(pickGround(null, false)));
});
