---
name: threejs
description: Working knowledge of three.js r186 as installed in SHEARLINE — the three/webgpu renderer and its WebGL2 fallback, TSL node materials (per-instance attributes, emissive, displacement), RenderPipeline post-processing passes, InstancedMesh vs BatchedMesh, LOD, shadows, loaders, the Inspector, and the pitfalls hit in this repo. Use for any rendering, material, shader, post-processing or GPU-performance change in packages/client.
---

# three.js r186 in this repo

Installed: `three@0.186.1`, `@types/three@0.186`. Imports are always `three/webgpu` (the
renderer-agnostic classes plus `WebGPURenderer`, `RenderPipeline`, node materials), `three/tsl`
(682 shading-language exports), and `three/addons/<dir>/<File>.js` (examples/jsm). Never import
from bare `three` in the client: it is the WebGL-only build and mixing them duplicates the library.

## Renderer

- `new THREE.WebGPURenderer({ antialias, preserveDrawingBuffer })`, then `await renderer.init()`.
  It logs "WebGPU is not available, running under WebGL2 backend" and keeps going on ~12% of
  browsers (Firefox, pre-iOS-26 Safari). Read `renderer.backend.isWebGPUBackend`, never sniff.
- Everything written in TSL compiles to WGSL or GLSL, so node materials, `pass()`, `bloom()` and
  friends work on both backends. WebGPU-only: compute, storage buffers, indirect draws.
- `renderer.info.render.drawCalls` / `.triangles` on WebGPU (`.calls` on WebGL).
- `renderer.setAnimationLoop(fn)`; use `THREE.Timer` (`timer.update(); timer.getDelta()`), not
  `Clock`. Pixel ratio capped (2 desktop, 1.5 low tier). Shadows: one `DirectionalLight`,
  `shadow.mapSize` 2048/1024, tight `shadow.camera` box; `PointLight.castShadow` is six renders,
  never on. `PCFSoftShadowMap` was removed from the WebGPU renderer.
- `renderer.inspector = new Inspector()` (`three/addons/inspector/Inspector.js`) gives a live
  panel of passes, draw calls and node graphs; `?inspect=1` turns it on here.

## Post-processing

`three/addons/tsl/display/` ships: Bloom, GTAO, SSAO, SSGI, SSR, SSS, SMAA, FXAA, TRAA, TAAU,
DepthOfField, MotionBlur, Godrays, Lensflare, Outline, Pixelation, Film, Sepia, Lut3D, RGBShift,
ChromaticAberration, Denoise, Transition, AfterImage, FSR1 and more.

```ts
import { pass, mrt, output, emissive, renderOutput } from "three/tsl";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
const pipeline = new THREE.RenderPipeline(renderer);        // PostProcessing before r183
const scenePass = pass(scene, camera);
scenePass.setMRT(mrt({ output, emissive }));                 // selective bloom
const colour = scenePass.getTextureNode("output");
pipeline.outputNode = colour.add(bloom(scenePass.getTextureNode("emissive"), 0.6, 0.4, 0));
pipeline.render();                                           // instead of renderer.render
```

Passes that need sRGB input (FXAA, LUTs): `pipeline.outputColorTransform = false` and wrap with
`renderOutput()` first. Rebuilding the graph: assign a new `outputNode` and set `needsUpdate`.
This repo: threshold bloom on WebGPU only (`main.ts`), nothing on the WebGL2 path.

## TSL essentials

- Build with `Fn(() => { ... })()`, `uniform(value)`, `float/vec3/color()`, chain methods
  (`.mul .add .sub .pow .saturate .mix .fract .sin`), control flow `If/Loop/Switch`.
- Inputs: `positionLocal/positionWorld`, `normalLocal/normalWorld`, `uv()`, `time`, `deltaTime`,
  `cameraPosition`, `screenUV`, `instanceIndex`, `instanceColor`, `drawIndex`.
- Per-instance data: `instancedBufferAttribute(new THREE.InstancedBufferAttribute(array, size))`
  reads one value per instance on both backends; `range(min, max)` gives a deterministic random
  per instance; `instance(mesh)` wires an InstancedMesh's matrices in a custom position node.
- Material slots on `Mesh*NodeMaterial`: `colorNode`, `emissiveNode`, `positionNode`,
  `normalNode`, `opacityNode`, `roughnessNode`, `metalnessNode`. Node materials accept the same
  constructor params as their classic twins (`map`, `roughness`), so swapping
  `MeshStandardMaterial` for `MeshStandardNodeMaterial` is drop-in; `instanceColor` still
  multiplies the colour.
- Noise: `mx_noise_float`, `mx_fractal_noise_vec3`, `mx_worley_noise_float` (MaterialX ports).
- Debug: `material.colorNode = someNode` to look at any intermediate; `Inspector` shows the graph.

## Instancing

- `InstancedMesh(geometry, material, count)`: one geometry, `setMatrixAt`, `setColorAt`,
  `instanceMatrix.needsUpdate = true`, `DynamicDrawUsage` when it changes often, `count` to draw
  fewer. Hide with a zero-scale matrix. Frustum-cull off for things that span the scene.
- `BatchedMesh(maxInstances, maxVertices, maxIndices, material)`: many geometries, one draw call.
  `addGeometry(geo, reservedVertices, reservedIndices)` → id; `addInstance(geoId)` → id;
  `setMatrixAt`, `setColorAt`, `setVisibleAt`, `setGeometryIdAt(instance, geoId)` (per-instance
  LOD), `deleteInstance`, `optimize()`. `perObjectFrustumCulled` and `sortObjects` are per
  instance. Use it for debris and for anything with several shapes sharing a material.
- Per-material cost: two meshes with separate material instances never batch; share materials.

## LOD, loading, text

- `THREE.LOD` with `addLevel(object, distance, hysteresis)`; the renderer updates it. The `lod`
  skill covers building levels with Blender and the instanced recipe.
- `GLTFLoader.loadAsync(url)` → `gltf.scene`; `clone(true)` per use; materials are shared across
  clones until you clone them. Plain glTF until a file passes ~300 kB, then `DRACOLoader` or
  `MeshoptDecoder`. `KTX2Loader` for compressed textures on WebGPU needs block-aligned sizes.
- Labels: `Sprite` with a `CanvasTexture` (`colorSpace = SRGBColorSpace`), `depthTest: true` so
  names do not leak through floors; `CSS2DRenderer` is the alternative when HTML styling matters.

## Procedural assets

- `CanvasTexture` for noise/concrete (`RepeatWrapping`, `anisotropy`), vertex-colour domes for
  skies (`MeshBasicMaterial({ vertexColors, side: BackSide, fog: false })`), `PointLight` with
  decay 2 for lamps (no shadows), `Fog(colour, near, far)` matched to the background.

## Pitfalls met here

- `hidden` attribute loses to any CSS `display:` rule on the same element.
- Headless Chromium loses and restores the GL context; reload only if it stays lost.
- `canvas.captureStream()` records what the renderer draws; `preserveDrawingBuffer` only for
  `toDataURL` probes.
- WebGPU post-processing is skipped on the WebGL2 path by design (`post` is null).
- Draw calls: 12 figures × 3 material slots + pods + crates + tower instanced meshes ≈ 50–95.
  A material slot is a draw call per object; merge slots in Blender when a model multiplies.

## Prove changes

`npx tsc -p packages/client --noEmit` · `node tools/e2e/probe.mjs` (drawCalls, triangles, frame
PNG) · `node tools/e2e/probe-mobile.mjs` (low tier) · `npx playwright test -c
tools/e2e/playwright.config.ts match` · look at the frame before claiming it looks right.
