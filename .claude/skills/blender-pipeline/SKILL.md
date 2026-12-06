---
name: blender-pipeline
description: Headless Blender 5.2 LTS asset pipeline for SKYHOOK/SHEARLINE — where Blender lives, the 5.x API breaks that bite scripts written for 4.x, skylib.py (bevelled primitives in three.js axes, booleans, join, smart UVs, high-to-low baking of normal/AO/colour/roughness into packed PNGs, EEVEE preview stills, glTF export with textures), the live-API-dump recipe, rigging/animation export gotchas, LOD, and the proof steps. Use for any model, texture bake, rig, animation or export change.
---

# Blender pipeline (headless, reproducible, no hand-made binaries)

**Binary:** `C:\Tools\blender\blender-5.2.2-windows-x64\blender.exe` (portable LTS, installed
2026-10-07; `--version` → `Blender 5.2.2 LTS`, Python 3.13). The 4.5.10 MSI is still under
`C:\Program Files\Blender Foundation\Blender 4.5`. `pwsh -File assets/blender/build.ps1` picks the
newest of both and rebuilds every GLB from `assets/blender/*.py`; `lod.py` then builds
`_lod1/_lod2`. Run one script by hand with the explicit exe path:
`"C:/Tools/blender/blender-5.2.2-windows-x64/blender.exe" -b -P assets/blender/<script>.py -- <out> [args]`
(a `$var` as the command is hook-denied). Models land in `packages/client/public/models/`
(`props/` = KayKit glTF+bin, `props2/` = our baked GLBs, `viewmodel/rifle.glb`, `raiders/` = Quaternius CC0 soldiers with per-model clip maps in `render/raiders.ts`). Nothing there is
hand-edited.

## Learn the API from the tool, not the docs site

`docs.blender.org` pages come back as navigation only for WebFetch. Dump what you need from the
running build instead: `scratch/blender/introspect.py` prints
`bpy.ops.<op>.get_rna_type().properties` and `bpy.types.<Struct>.bl_rna.properties` with enum
items to `scratch/blender/api_5_2_2.md` (glTF exporter, `object.bake`, `BakeSettings`,
Principled inputs, modifier types, `uv.smart_project`). Re-run it after any Blender upgrade and
diff.

## 5.x breaks that bit 4.x scripts (verified on 5.2.2)

- `material.use_nodes` / `world.use_nodes`: deprecated no-ops (warning now, gone in 6.0). Never set.
- Legacy Action API removed: `action.fcurves`, `.groups`, `.id_root` → channelbags via
  `bpy_extras.anim_utils` (`action_ensure_channelbag_for_slot`, `channelbag.fcurves.ensure()`).
  `tenant.py` keyframes pose bones through `keyframe_insert`, which still works; anything that
  walked `action.fcurves` must change.
- Boolean solver `FAST` → `FLOAT` (`EXACT` unchanged). A boolean copies the tool's empty material
  slot onto the target; purge `None` slots after applying or baking throws
  `'NoneType' object has no attribute 'node_tree'` (`skylib.Build.cut` does this).
- EEVEE id is `BLENDER_EEVEE`; `scene.node_tree` → `scene.compositing_node_group`; mathutils
  buffers are float32; `bpy.props` dict-style access is gone; GN modifier inputs are RNA
  (`modifier.properties.inputs.<id>.value`).
- Cycles on the RTX 5080: `preferences.addons["cycles"].preferences.compute_device_type = "OPTIX"`
  then `get_devices()` and tick devices; the `HIPEW initialization failed` line is noise.
- `bpy.ops.object.transform_apply(scale=True)` also bakes the **location** in 5.2 (measured
  2026-10-08: after it `obj.location == (0,0,0)` and the mesh centre sits at the old location). Any
  `rotation_euler` set afterwards pivots about the world origin, so every rotated box (forearms,
  hvac blades, antenna braces, skylight mullions) landed metres from where it was authored. Scale
  mesh data instead: `obj.data.transform(Matrix.Diagonal((sx, sy, sz, 1)))` (`skylib.Build.box/cut`).
  Prove placement with a bounds probe (`matrix_world @ bound_box` corners) before trusting a bake.
- Hi-to-low normal bakes: a missed ray leaves the image's `generated_color` (black decodes to a
  normal pointing INTO the surface; skylib fills the normal image with flat (0.5, 0.5, 1)). Parts
  that sit inside another part (a palm around a grip) bake the other part's back faces as olive
  texels and three.js lights them white. Interpenetrating assets pass `hi=None` to `bake_pbr`
  and keep geometry normals. Diagnose by stripping `material.normalMap` in a `CAP_EVAL` capture.

## Axes and units

three.js is Y-up, Blender is Z-up. Scripts author in three.js metres and map with
`to_blender(v) = (x, -z, y)`; `export_yup=True` maps back. Rotations given as three.js
(pitch, yaw, roll) become Blender `(x, -roll, yaw)`. The muzzle of the rifle points to −z. Check
every new model in a probe frame before trusting axes (the first figure lay flat).

## skylib.py (the library every asset script imports)

- `Build(name)`: `.box(name, size, at, mat, bevel, segments, rot)`, `.cyl(radius, length, at,
  axis)`, `.cone`, `.torus`, `.cut(target, size, at)` (EXACT boolean, slot purge), `.empty`,
  `.join()` (applies rotation/scale, joins, keeps slots, smooth-by-angle 35°).
- `material(name, rgb, roughness, metallic, emission, wear)`: Principled; `wear > 0` wires a
  Noise → ColorRamp → Mix into Base Color and Roughness so bakes are not flat.
- `smart_uv(obj)`: `uv.smart_project(angle_limit=66°, island_margin=0.012)`.
- `high_poly_copy(obj)`: the rounded twin (Bevel 30°-limited, 5 segments, harden normals,
  Weighted Normal) for the normal bake.
- `bake_pbr(obj, size, hi)`: Cycles bakes DIFFUSE(COLOR), ROUGHNESS, AO (64 spp) from the object
  and NORMAL (tangent, selected-to-active, cage_extrusion 0.03) from `hi` into
  `bpy.data.images.new` targets; the target is the active Image Texture node in EVERY slot;
  `image.pack()`; then one baked material (colour × AO 0.85, roughness map, normal map, max
  metallic of the slots) replaces the slots so the exporter embeds the maps.
- `preview_render(obj, path)`: EEVEE 768² three-quarter still with a sun key, an area fill and
  a dark world → `docs/research/assets/<name>.png`. Look at it before shipping the GLB.
- `export_glb(path, objects)`: `export_format="GLB", use_selection, export_apply, export_yup,
  export_materials="EXPORT", export_image_format="AUTO", export_tangents=True`. For files past
  ~2 MB switch `export_image_format="WEBP"` or enable `export_meshopt_compression_enable`
  (native in 5.2; needs `MeshoptDecoder` on the client).

Asset scripts: `viewmodel.py` (hook rifle + gloved hands, 81 parts, 3.2k polys, empties `Muzzle`,
`HookSocket`, `Eject`), `roofprops.py` (hvac, ventstack, watertank, antenna, duct, pipes,
skylight, acunit; footprints listed in its docstring and mirrored in `PROP_SPECS`), `tenant.py`
(rigged SHEARLINE figure), `kaykit_prep.py` (joins KayKit characters, keeps 11 clips), `lod.py`.

## Materials and slots

Un-baked models: one material per slot (`Suit`, `Visor`, `Trim`); the client finds `Suit` by name
to tint per player, so slot names are an API. Every slot is a draw call per object, so bake
multi-slot props down to one material (`bake_pbr` does). Emission that must survive a bake is
re-added as a flat colour on the baked material; strips that must bloom in-game need
`emissiveIntensity` above the post stack's threshold (1.0).

## Rigging and animation export

Build the armature in the script (`bpy.data.armatures.new`, `edit_bones.new`, three.js
coordinates converted), a vertex group per bone on each part BEFORE joining, `ARMATURE` modifier,
pose-bone `rotation_euler` keyframes at 24 fps, one Action per clip, then
`export_animations=True, export_skins=True, export_def_bones=True, export_animation_mode="ACTIONS"`.
Clips take the Action's name. NLA repeat/extrapolation never export (loop in three.js);
un-applied transforms explode the mesh; in three.js clone rigged scenes with `SkeletonUtils.clone`
and run one `AnimationMixer` per figure.

## Proof

Each script prints `wrote <path> (<bytes>)` and `tris=`; `preview_render` writes a PNG you look
at; then `tools/e2e/capture-gpu.mjs` (headless WebGPU on the real GPU through Chrome) and
`tools/review/look_review.py` on that frame. For animation a probe frame mid-stride shows the
legs apart. Commit the GLB, the preview PNG and the script together.
