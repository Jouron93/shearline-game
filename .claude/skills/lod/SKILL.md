---
name: lod
description: Level of detail for SHEARLINE's three.js client — build decimated GLB levels with headless Blender, wire them as THREE.LOD or near/far instanced meshes, pick switch distances, and prove the triangle and draw-call budget with the probes. Use when adding or changing any model, when a frame capture or renderer.info shows too many triangles, or when a phone drops frames.
---

# LOD — level of detail

Three levels, two tools, one budget. Every model in `packages/client/public/models/` ships as
`<name>.glb` (full), `<name>_lod1.glb` (half the triangles) and `<name>_lod2.glb` (a fifth).
The client switches by camera distance with 10% hysteresis. Distances are metres in world space
(a floor is 4 m, a ring slot 12 m, the tower 36 m across).

## When to reach for this

- A new or changed model (Blender script under `assets/blender/`).
- `renderer.info.render.triangles` above ~120k on desktop or ~60k on the low tier
  (`node tools/e2e/probe.mjs` prints it; `probe-mobile.mjs` runs the low tier).
- A phone capture shows frame time over 16 ms with draw calls still under 100: the cost is
  fill rate and vertices, which LOD and the pixel-ratio cap address. Draw calls over 100 is a
  different problem (instancing, material sharing), not this skill.

## Build the levels

```
pwsh -File assets/blender/build.ps1
```

runs every model script and then `assets/blender/lod.py` per model:

```
blender -b -P assets/blender/lod.py -- packages/client/public/models/<name>.glb 0.5 0.2
```

`lod.py` imports the GLB, joins meshes, applies a planar dissolve (keeps the blocky silhouette:
coplanar faces merge instead of warping) then a collapse decimate at each ratio, flat-shades, and
exports `<name>_lod1.glb`, `<name>_lod2.glb`. It prints `tris before->after` per level; the
numbers go in the commit message. Materials and slot indices survive, so tints and emissive
visors keep working at every level.

Rules of thumb for ratios: 0.5 and 0.2 for figures and props; for a model under 200 triangles
skip LOD entirely (the switch costs more than it saves). Never decimate below a silhouette: if
lod2 loses the visor or the pod windows, raise the ratio rather than the switch distance.

## Wire a cloned model (players, pods)

`packages/client/src/render/lod.ts`:

```ts
const src = await loadLod({ base: "/models/tenant", distances: [18, 40] });
const lod = makeLod(src, (mesh, level) => { mesh.castShadow = level === 0; /* tint here */ });
group.add(lod);
```

- A missing level file is skipped, so a model without LODs still loads.
- Share one material instance across levels per clone (see `PlayerView.adopt`) so a tint or
  death opacity applies whichever level is visible.
- Shadows: only level 0 casts (`castShadow = level === 0`); far figures shadow nothing anyone
  can see.
- The renderer calls `LOD.update(camera)` itself on both backends; do not call it per frame.

## Wire an instanced model (crates, debris)

`InstancedMesh` has one geometry, so it cannot switch levels per instance. Two ways, in order:

1. `THREE.BatchedMesh` (three r168+): add each level with `addGeometry(level, -1, reservedIndexCount)`
   where `reservedIndexCount` is the full level's index count, then `setGeometryIdAt(instance,
   levelId)` from the view when the camera moves more than 2 m (not per frame). The official
   `webgl_batch_lod_bvh` example and `@three.ez/batched-mesh-extensions` (`addGeometryLOD`) do
   the distance switch for you; the extension needs levels that share one vertex array, which
   `lod.py` does not guarantee, so prefer the manual `setGeometryIdAt` with separate levels.
2. Two `InstancedMesh` objects (near/far) with the same transforms, the unused slot scaled to
   zero. Simpler, one more draw call.

For a few dozen crates neither is worth it; do it when a floor holds hundreds of instances
(debris), and never allocate per frame.

## Switch distances

| model | full to | lod1 to | why |
| --- | --- | --- | --- |
| tenant (1.8 m) | 18 m | 40 m | a figure is 2 floors away before the visor stops reading |
| pod (3 m) | 25 m | 60 m | roof furniture, seen from the ring at 20–30 m |
| crate (1.1 m) | 14 m | 30 m | only the glow matters past a slot's width |

Pick by angular size: switch when the model's height drops under ~30 px at 1080p
(`px ≈ height_m × 1080 / (2 × dist × tan(fov/2))`, fov 70°). Hysteresis is 10% in `makeLod`.

## Prove it

1. `npx tsc -p packages/client --noEmit` → exit 0.
2. `node tools/e2e/probe.mjs` → `triangles` and `drawCalls` in the JSON; draw calls must not rise
   (LOD swaps geometry, it never adds calls).
3. `node tools/e2e/probe-mobile.mjs` → no `pageerror`, cluster present.
4. Look at `test-results/probe-canvas.png`: figures at 20–40 m still read (visor, silhouette).
5. `npx playwright test -c tools/e2e/playwright.config.ts match` → passes.

Report the triangle counts per level and the probe numbers, not adjectives.

## Do not

- Decimate the tower slabs: they are instanced boxes already; LOD there is the draw-call budget.
- Use `preserveDrawingBuffer`, `needsUpdate` loops or per-frame `traverse` to switch levels.
- Ship a level that changes the silhouette; a model that pops is worse than one that costs.

See also the `threejs` skill for the renderer, TSL node materials, BatchedMesh and post-processing
details the instanced recipe relies on.
