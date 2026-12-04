// Real world 3D (Display -> Real world 3D, prototype): Google's Photorealistic 3D Tiles -- the real buildings, trees and
// ground as Google Earth shows them -- around the car in the Top and Drone views, in place of the map's block buildings
// and the drawn ground. The car, the lanes, the route and the other road users are drawn over it as usual.
//
// The tiles are streamed by NASA-AMMOS 3DTilesRendererJS 0.3.46 (third_party/three/tiles, the last release for three
// r160) with the viewer's own Google Maps Platform key (Map Tiles API), which stays in this screen's settings. Nothing is
// loaded until the layer is first wanted, and everything is let go after DISPOSE_S without it.
//
// Placing: the tiles are Earth-centred; realworld_geom.js turns them into the map group's frame at the pose origin
// (buildings.js does the same for its blocks), and the ground found under the car (a ray down through the tiles) is
// moved to the road, ROAD_CLEAR below it so the drawn road and lanes stay on top.
//
// Budget: the Pulse's Mali GPU and memory (the HUD app hung once at 700 MB) are the limits. The tile cache is capped
// at CACHE_MB, few downloads run at once, the layer goes at perf.js's resolution floor like the buildings, and stats()
// says what is loaded, kept and downloaded so it can be measured on the car.
import * as THREE from '../vendor/three.module.min.js';
import { ecefToMapMatrix, realWorldWanted, nextGround, statusKind, pickGround } from './realworld_geom.js';

const VENDOR = new URL('../vendor/', import.meta.url).href;
const ROAD_CLEAR = 0.3;        // m the tiles' ground sits below the drawn road
const CACHE_MB = [90, 130];    // MB of tile meshes and textures kept: trimmed to the first from the second
const ERROR_TARGET = 40;       // px of screen error the tiles may show (Google's recommended; higher = coarser, fewer)
const DOWNLOADS = 6;           // tile downloads at once (the library's Google default is 30)
const PARSES = 3;
const GROUND_MS = 400;         // how often the ground under the car is looked for
const TRACK_ABOVE = 4;         // m above the road the ground ray starts once the ground is known (under an overpass)
const RETRY_S = 20;            // s before tiles that didn't load (no signal, Google busy) are tried again
const DISPOSE_S = 30;          // s without the layer before the tiles are let go
const FADE_S = 0.6;
const SCALE_FLOOR = 0.6;       // perf.js's lowest automatic resolution (buildings.js)
const FOG = [180, 560];        // m: the fog pushed out while the real world shows (the scene's own is 70-190)

export class RealWorld {
  constructor(mapGroup, camera, renderer) {
    this.mapGroup = mapGroup;
    this.camera = camera;
    this.renderer = renderer;
    this.tiles = null;
    this.loading = null;         // the library's import in flight
    this.key = null;             // the key the tiles were made with
    this.origin = null;          // {lat, lon, seq} the matrix is for
    this.ground = null;          // m above the ellipsoid at the origin's vertical, under the car
    this.groundAt = -1e9;
    this.alpha = 0;
    this.unwanted = 0;           // s the layer hasn't been wanted
    this.why = 'off';
    this.shown = false;          // drawn this frame (scene.js hides the drawn ground and the block buildings then)
    this.bytes = 0;              // downloaded since the tiles were made
    this.error = null;           // the key was refused: not tried again until the key or the setting changes
    this.retryAt = 0;            // performance.now() when failed loads are next tried again
    this.raycaster = new THREE.Raycaster();
    this.attribution = '';
    // Google's attribution, required on screen while its tiles show (developers.google.com/maps/documentation/tile/policies)
    this.credit = typeof document !== 'undefined' ? document.createElement('div') : null;
    if (this.credit) {
      this.credit.className = 'realworld-credit';
      this.credit.style.cssText = 'position:fixed;left:8px;bottom:6px;z-index:5;pointer-events:none;font:11px/1.3 system-ui,sans-serif;' +
        'color:#fff;text-shadow:0 0 3px #000,0 0 2px #000;max-width:60vw;display:none';
      document.body.appendChild(this.credit);
    }
  }

  /** Each frame, after the camera has moved. setting/key: Display -> Real world 3D; view: the camera view; origin: the
   *  worker's pose origin {lat, lon, seq}; pose: the view's pose (x east, y north, m); renderScale/autoScale: perf.js. */
  update({ setting, key, view, origin, pose, renderScale, autoScale, dt }) {
    const floor = autoScale && renderScale <= SCALE_FLOOR + 1e-3;
    if (this.error && (!setting || key !== this.key)) this.error = null;   // tried again with a new key
    if (this.error && this.tiles) this._dispose();                          // a refused key: let the tiles go
    const w = realWorldWanted({ setting, key, view, origin, resolutionFloor: floor });
    const t0 = this.tiles;
    const waiting = !!t0 && !t0.root && t0.rootLoadingState === -1 /* FAILED (base/constants.js) */;
    this.why = this.error && w.on ? 'error' : waiting && w.on ? 'retry' : w.why;
    this.unwanted = w.on ? 0 : this.unwanted + dt;
    if (this.tiles && (this.unwanted > DISPOSE_S || (key && key !== this.key) || !setting)) this._dispose();
    if (w.on && !this.tiles && !this.loading && !this.error) this._make(key);

    const t = this.tiles;
    const ready = !!t && this.ground != null;
    this.alpha = Math.max(0, Math.min(1, this.alpha + ((w.on && ready) ? dt : -dt) / FADE_S));
    this.shown = this.alpha > 0.01;
    if (!t) return;
    t.group.visible = this.shown;
    if (this.credit) {
      this.credit.style.display = this.shown ? 'block' : 'none';
      const text = 'Google' + (this.attribution ? ' \u00b7 ' + this.attribution : '');
      if (this.shown && this.credit.textContent !== text) this.credit.textContent = text;
    }
    if (!w.on && !this.shown) return;   // not wanted: no tile updates, so no downloads

    if (!this.origin || this.origin.seq !== origin.seq || this.origin.lat !== origin.lat || this.origin.lon !== origin.lon) {
      this.origin = { lat: origin.lat, lon: origin.lon, seq: origin.seq };
      this.ground = null;
      this._place();
    }
    this.camera.updateMatrixWorld();
    t.setResolutionFromRenderer(this.camera, this.renderer);
    const now = performance.now();
    // the first tile set or tiles that didn't load (no signal, Google busy): tried again every RETRY_S
    if ((t.stats.failed > 0 || t.rootLoadingState === -1) && now >= this.retryAt) {
      if (this.retryAt) t.resetFailedTiles();
      this.retryAt = now + RETRY_S * 1000;
    }
    t.update();
    if (now - this.groundAt > GROUND_MS) {
      const g = nextGround(this.ground, this._groundUnder(pose), (now - this.groundAt) / 1000);
      this.groundAt = now;
      if (g !== this.ground) { this.ground = g; this._place(); }
    }
  }

  /** The fog while the real world shows (scene.js applies it), or null. */
  fog() { return this.shown ? FOG : null; }

  /** What is loaded and shown, for the settings and the perf panel. */
  stats() {
    const t = this.tiles;
    const s = t ? t.stats : {};
    return {
      why: this.why, shown: this.shown, error: this.error,
      retryS: this.retryAt ? Math.max(0, (this.retryAt - performance.now()) / 1000) : 0,
      visible: s.visible || 0, downloading: s.downloading || 0, parsing: s.parsing || 0, failed: s.failed || 0,
      cachedMB: t ? t.lruCache.cachedBytes / 1048576 : 0,
      downloadedMB: this.bytes / 1048576,
      ground: this.ground,
      attribution: this.attribution,
    };
  }

  async _make(key) {
    this.key = key;
    this.loading = (async () => {
      const [{ TilesRenderer }, { GoogleCloudAuthPlugin }, { GLTFCesiumRTCExtension }, { GLTFLoader }, { DRACOLoader }] = await Promise.all([
        import('../vendor/tiles/three/TilesRenderer.js'),
        import('../vendor/tiles/plugins/three/GoogleCloudAuthPlugin.js'),
        import('../vendor/tiles/plugins/three/gltf/GLTFCesiumRTCExtension.js'),
        import('../vendor/GLTFLoader.js'),
        import('../vendor/DRACOLoader.js'),
      ]);
      const tiles = new TilesRenderer();
      const google = new GoogleCloudAuthPlugin({ apiToken: key, autoRefreshToken: false });
      const fetchData = google.fetchData.bind(google);
      google.fetchData = async (uri, options) => {
        // the plugin renews its session on a 4xx, which throws before the first tile set is in (a refused key): only
        // once there is one
        google.autoRefreshToken = !!tiles.root;
        const res = await fetchData(uri, options);
        if (this.tiles !== tiles) return res;   // let go (or a new key) since: nothing to count or report
        // count what comes down: the Content-Length, or else a tile's body as the library reads it (no second copy)
        const n = Number(res.headers.get('content-length'));
        if (n > 0) this.bytes += n;
        else if (res.ok) {
          const read = res.arrayBuffer.bind(res);
          res.arrayBuffer = async () => { const b = await read(); if (this.tiles === tiles) this.bytes += b.byteLength; return b; };
        }
        if (!tiles.root && statusKind(res.status) === 'key') {
          this.error = `Google refused the key (${res.status}): check it and that the Map Tiles API is on.`;
        }
        return res;
      };
      tiles.registerPlugin(google);
      tiles.errorTarget = ERROR_TARGET;
      tiles.downloadQueue.maxJobs = DOWNLOADS;
      tiles.parseQueue.maxJobs = PARSES;
      tiles.lruCache.minBytesSize = CACHE_MB[0] * 1048576;
      tiles.lruCache.maxBytesSize = CACHE_MB[1] * 1048576;
      const draco = new DRACOLoader().setDecoderPath(VENDOR + 'draco/');
      const gltf = new GLTFLoader(tiles.manager).setDRACOLoader(draco);
      gltf.register(() => new GLTFCesiumRTCExtension());
      tiles.manager.addHandler(/\.(gltf|glb)$/g, gltf);
      this._draco = draco;
      tiles.addEventListener('tile-visibility-change', () => {
        const a = [];
        google.getAttributions(a);
        this.attribution = a.filter(x => x.type === 'string').map(x => x.value).join(' ');
      });
      tiles.setCamera(this.camera);
      tiles.group.matrixAutoUpdate = false;
      tiles.group.visible = false;
      this.mapGroup.add(tiles.group);
      this.tiles = tiles;
      this.key = key;
      this.origin = null;
      this.ground = null;
      this.bytes = 0;
      this.retryAt = 0;
    })().catch(e => { this.error = `Couldn't start: ${e.message}`; }).finally(() => { this.loading = null; });
  }

  _dispose() {
    const t = this.tiles;
    this.tiles = null;
    this.origin = null;
    this.ground = null;
    this.alpha = 0;
    this.shown = false;
    this.attribution = '';
    this.retryAt = 0;
    if (this.credit) this.credit.style.display = 'none';
    if (!t) return;
    this.mapGroup.remove(t.group);
    try { t.dispose(); } catch (e) { /* already gone */ }
    if (this._draco) { this._draco.dispose(); this._draco = null; }
  }

  // the tiles' matrix: Earth-centred to the map group's frame, the ground under the car on the road
  _place() {
    const t = this.tiles, o = this.origin;
    if (!t || !o) return;
    t.group.matrix.fromArray(ecefToMapMatrix(o.lat, o.lon, (this.ground ?? 0) + ROAD_CLEAR));
    t.group.matrixWorldNeedsUpdate = true;
  }

  // m above the ellipsoid of the tiles' surface under the car (a ray straight down in the map group's frame), or NaN.
  // The first look starts above any ground and takes the lowest surface (pickGround); later ones start TRACK_ABOVE
  // over the road and take the first, falling back to the look from above when the road has gone (a wrong first one).
  _groundUnder(pose) {
    const t = this.tiles;
    if (!t || !t.root || !pose) return NaN;
    this.mapGroup.updateMatrixWorld();
    const m = this.mapGroup.matrixWorld;
    const inv = new THREE.Matrix4().copy(m).invert();
    const down = new THREE.Vector3(0, -1, 0).transformDirection(m);
    const look = (fromY, tracking) => {
      this.raycaster.set(new THREE.Vector3(-pose.y, fromY, -pose.x).applyMatrix4(m), down);
      this.raycaster.far = 20000;
      this.raycaster.firstHitOnly = tracking;
      const hits = this.raycaster.intersectObject(t.group, true).map(h => h.point.applyMatrix4(inv).y);
      return pickGround(hits, tracking);
    };
    const tracking = this.ground != null;
    let y = tracking ? look(TRACK_ABOVE, true) : NaN;
    if (!Number.isFinite(y)) y = look(9000, tracking);
    // back from the frame: the height there plus the offset the tiles are moved down by now
    return Number.isFinite(y) ? y + (this.ground ?? 0) + ROAD_CLEAR : NaN;
  }
}
