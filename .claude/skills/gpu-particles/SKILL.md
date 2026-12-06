---
name: gpu-particles
description: Particles and debris in SHEARLINE on three.js r186 — the pooled BatchedMesh debris that exists today, when to move to TSL compute with instancedArray on WebGPU, the WebGL2 transform-feedback fallback and its limits, sprite particles with SpriteNodeMaterial, budgets, and how to prove nothing exploded. Use for sparks, dust, smoke, embers, debris, trails or any effect with more than a few hundred moving pieces.
---

# GPU particles

## What exists

`packages/client/src/render/debris.ts`: a 240-slot `BatchedMesh` with three chunk shapes; a
shear takes twelve slots, integrates gravity on the CPU for three seconds, fades by scale and
recycles. One draw call. BatchedMesh refuses to mix indexed and non-indexed geometries
(`TetrahedronGeometry` is non-indexed; `ConeGeometry` is indexed) and the throw empties the whole
scene, so the probe's draw-call count is the alarm.

CPU integration is fine up to ~2k live pieces. Past that, or for anything per-pixel (sparks,
embers, dust), move the simulation to the GPU.

## TSL compute pattern (WebGPU; WebGL2 emulates via transform feedback)

```ts
import { Fn, instancedArray, instanceIndex, deltaTime, hash, vec3, float } from "three/tsl";
const N = 20000;
const pos = instancedArray(N, "vec3");
const vel = instancedArray(N, "vec3");
const age = instancedArray(N, "float");
const init = Fn(() => {
  const i = instanceIndex;
  pos.element(i).assign(vec3(0));
  vel.element(i).assign(vec3(hash(i).sub(0.5), hash(i.add(1)), hash(i.add(2)).sub(0.5)).mul(6));
  age.element(i).assign(hash(i.add(3)).mul(2));
})().compute(N);
const update = Fn(() => {
  const i = instanceIndex;
  const v = vel.element(i);
  v.y.subAssign(float(18).mul(deltaTime));
  pos.element(i).addAssign(v.mul(deltaTime));
  age.element(i).addAssign(deltaTime);
})().compute(N);
renderer.compute(init);                 // once
// per frame: renderer.compute(update); then draw
const mat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false });
mat.positionNode = pos.toAttribute();
mat.scaleNode = float(0.08);
mat.opacityNode = age.toAttribute().oneMinus().saturate();
const sprites = new THREE.Sprite(mat); sprites.count = N;  // or an InstancedMesh with positionNode
```

- Buffers live on the GPU; nothing is uploaded per frame. `renderer.compute()` goes inside the
  animation loop; the `*Async` variants are deprecated since r181.
- WebGL2 runs the same kernel through transform feedback: the dispatch size must be a single
  number and there is no shared memory or atomics. Keep kernels to per-element math.
- Spawning: write a "spawn request" into a small uniform array (position, count) and let the
  kernel claim dead slots by `age > life`; never read back to the CPU.
- Official references in `node_modules/three/examples/`: `webgpu_compute_particles`,
  `webgpu_compute_particles_rain`, `webgpu_compute_particles_snow`.

## Budgets

| tier | sprites | debris pieces |
| --- | --- | --- |
| desktop WebGPU | 50k | 2k CPU or 50k GPU |
| desktop WebGL2 | 10k | 1k |
| mobile (`lowTier`) | 2k | 240 |

Overdraw, not count, kills mobile: keep sprites small and avoid additive blending over the
whole screen.

## Proof

`node tools/e2e/probe.mjs` and `probe-mobile.mjs` for draw calls and page errors on both
backends; a `PROBE_FORCE=1 probe-late.mjs` frame with the effect mid-flight; frame time from
`renderer.info` before and after.
