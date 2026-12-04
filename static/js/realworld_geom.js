// The maths of Real world 3D (realworld.js) without three.js or the tiles library, so Node can test it
// (static/js/tests/realworld_geom.test.js): where Google's tiles, which are in Earth-centred coordinates (ECEF, WGS84),
// go in the HUD's map group, and when the layer is drawn.
//
// The map group's frame (buildings.js _place): the pose origin at (0, 0, 0), X = -north, Y = up, Z = -east, metres.
// The tiles' heights are the ellipsoid's; the HUD's road is at Y = 0, so the ground found under the car (h0, m above the
// ellipsoid at the origin's vertical) is moved to Y = 0.

const DEG = Math.PI / 180;
export const WGS84_A = 6378137.0;
export const WGS84_F = 1 / 298.257223563;
const E2 = WGS84_F * (2 - WGS84_F);

/** Earth-centred coordinates (m) of a latitude, longitude (deg) and height above the ellipsoid (m). */
export function ecef(latDeg, lonDeg, h = 0) {
  const lat = latDeg * DEG, lon = lonDeg * DEG;
  const s = Math.sin(lat), c = Math.cos(lat);
  const n = WGS84_A / Math.sqrt(1 - E2 * s * s);
  return [(n + h) * c * Math.cos(lon), (n + h) * c * Math.sin(lon), (n * (1 - E2) + h) * s];
}

/** The 4x4 matrix (column-major, three.js Matrix4.fromArray order) that takes an Earth-centred point to the map
 *  group's frame at the origin (lat, lon), with the ground h0 m above the ellipsoid there moved to Y = 0. */
export function ecefToMapMatrix(latDeg, lonDeg, h0 = 0) {
  const lat = latDeg * DEG, lon = lonDeg * DEG;
  const sl = Math.sin(lat), cl = Math.cos(lat), so = Math.sin(lon), co = Math.cos(lon);
  const east = [-so, co, 0];
  const north = [-sl * co, -sl * so, cl];
  const up = [cl * co, cl * so, sl];
  const p0 = ecef(latDeg, lonDeg, 0);
  // rows of the rotation: map X = -north, Y = up, Z = -east (each a dot product with the offset from p0)
  const rows = [north.map(v => -v), up, east.map(v => -v)];
  const t = rows.map(r => -(r[0] * p0[0] + r[1] * p0[1] + r[2] * p0[2]));
  t[1] -= h0;
  return [
    rows[0][0], rows[1][0], rows[2][0], 0,
    rows[0][1], rows[1][1], rows[2][1], 0,
    rows[0][2], rows[1][2], rows[2][2], 0,
    t[0], t[1], t[2], 1,
  ];
}

/** Apply a column-major 4x4 matrix to a point. */
export function apply(m, p) {
  return [0, 1, 2].map(i => m[i] * p[0] + m[4 + i] * p[1] + m[8 + i] * p[2] + m[12 + i]);
}

// the views the layer is drawn in: from above, where a real city reads best and the tiles stay few
export const REAL_WORLD_VIEWS = new Set(['top', 'drone']);

/** Whether the layer is wanted, and if not why (Settings: Real world 3D shows it):
 *  {on, why: 'off' | 'no-key' | 'view' | 'resolution' | 'no-position' | null}. realworld.js adds 'error' (a refused key,
 *  until the key or the setting changes) and 'retry' (Google not reached, tried again after a while). */
export function realWorldWanted({ setting, key, view, origin, resolutionFloor }) {
  if (setting !== true) return { on: false, why: 'off' };
  if (!key) return { on: false, why: 'no-key' };
  if (!REAL_WORLD_VIEWS.has(view)) return { on: false, why: 'view' };
  if (!origin) return { on: false, why: 'no-position' };
  if (resolutionFloor) return { on: false, why: 'resolution' };
  return { on: true, why: null };
}

/** The next ground height (m above the ellipsoid) from a height found under the car: the first one is taken as it is,
 *  later ones eased in (tau s), and one far off the current (a bridge, a roof, a hole in the tiles) ignored. */
export function nextGround(cur, found, dt, { tau = 2, maxJump = 25 } = {}) {
  if (!Number.isFinite(found)) return cur;
  if (cur == null) return found;
  if (Math.abs(found - cur) > maxJump) return cur;
  return cur + (found - cur) * (1 - Math.exp(-dt / tau));
}

/** What an HTTP status from Google means for the layer: 'key' when the key is refused (it isn't tried again until the
 *  key or the setting changes), 'retry' when it may work later (no signal, too many requests, Google's side), or null. */
export function statusKind(status) {
  if (!(status >= 400)) return null;
  return status === 408 || status === 429 || status >= 500 ? 'retry' : 'key';
}

/** The tiles' ground found under the car: on the first look the lowest surface on the way down (under trees, a bridge
 *  or a car park roof is the road), after that the first one below a ray started just above the road (an overpass or
 *  a tree over the road is above it). hits: the heights (m, in the map group's frame) the ray met, nearest first. */
export function pickGround(hits, tracking) {
  if (!hits || !hits.length) return NaN;
  return tracking ? hits[0] : Math.min(...hits);
}
