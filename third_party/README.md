# Third-party assets

Served at `/vendor/` (three) and `/models/` by `serve.py`, the Android app and, with `WEBHUD_PAGE_DIR`
set, the comma bridge.

| Path | What | Source / license |
|------|------|------------------|
| `three/three.module.min.js` | three.js r160 (single-file module build; r160 still supports WebGL 1 for older in-car browsers) | npm `three@0.160.1`, MIT (`three/LICENSE`) |
| `three/OrbitControls.js`, `three/GLTFLoader.js`, `three/BufferGeometryUtils.js` | three.js r160 examples, imports rewritten to `./three.module.min.js` so no import map is needed | same |
| `three/tiles/` | 3DTilesRendererJS 0.3.46 (NASA-AMMOS), the last release for three r160: only the 38 files Real world 3D reaches (`tiles/FILES.txt`), bare `three` imports rewritten to the files here, and `three/loaders/gltf/GLTFCesiumRTCExtension.js` pointed at the one plugin it uses instead of the plugins index | npm `3d-tiles-renderer@0.3.46` (sha1 f0cc9af65c49b632050f74cd257d89599ddf59b5), Apache-2.0 (`tiles/LICENSE`) |
| `three/DRACOLoader.js`, `three/draco/` | three.js r160's Draco loader (import rewritten like the others) and its WASM decoder, for Google's compressed tiles | npm `three@0.160.1` `examples/jsm/loaders/DRACOLoader.js`, `examples/jsm/libs/draco/gltf/`; the loader MIT, the decoder Google's Draco, Apache-2.0 |
| `models/pulse_ocean_v0.10_parts.glb` | Fisker Ocean 3D model, ego car: detailed, rigged (steering, wheels, doors, lamps), with paint and wheel options, and the parts the car controls move as meshes of their own | Pulse Ocean v0.10, `Pulse-Ocean-ADAS.glb` with parts split out by `tools/export_ocean_glb.py`; provenance and the open license question in `models/LICENSE.md` |

The DBCs are under `dbc/` at the top of the checkout (see the main README).
