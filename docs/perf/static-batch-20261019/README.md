# Static world draws — cloud deck single-pass (2026-10-19)

## What the “7 plain Mesh” draws were

After prop-instancing (`passes-after.json` on the Oct 14 branch), the fixed arena probe
still reported **7 unnamed `view Mesh` draws** (~972 tris). They are not seven unique
world pieces; they are:

| Object | Draws (before) | Why |
|---|---|---|
| `sky-dome` | 1 | Back-side skydome |
| `cloud-0` / `cloud-1` / `cloud-2` | 2 each | `DoubleSide` + `transparent` → Three.js r186 splits into back then front unless `forceSinglePass` |

Lips / neon / trim / lamp poles+heads / roofs / city ring were already `InstancedMesh`.
Point lights left alone (see the point-light A/B on an RTX 5080: 16 lamps cost about 0.1–0.2 ms).

## Change

In `render/world.ts`:

- `material.forceSinglePass = true` on each cloud layer (keeps DoubleSide for falling
  through the deck; drops the second draw per plane).
- Clone the cloud map per layer so `repeat` / `offset` no longer thrash one shared
  `CanvasTexture` (the three materials used to overwrite each other’s UV state).
- Name sky / clouds / city / stars / moon / ash and the rooftop InstancedMeshes so
  future `probe-passes.mjs` rows are readable.

Merging the three cloud planes into one mesh / `InstancedMesh` was **skipped**: they
intentionally differ in `emissiveIntensity` and fog, and geometry-height parallax is
the layered look. `forceSinglePass` is the win that does not change the look.

## Box probe (SwiftShader WebGL2, seed `foundry-props`)

| Camera | viewOnly before | viewOnly after | Δ |
|---|---|---|---|
| overview / top | 40 | 37 | −3 |
| roof0 / roof7 | 43 | 40 | −3 |
| view+shadow overview | 64 | 61 | −3 |

Triangles: −6 on the view pass (the three culled back-face cloud quads).

Pixel check (same fixed cameras): `roof7` and `sky` mean abs channel diff **0**;
`roof0` ~0.7; overview/top small (independent UV scroll now actually works). Close-up
diff is noisy (live figure pose). Artifacts under
`/workspace/games/screenshots/static-batch-20261019/`.
