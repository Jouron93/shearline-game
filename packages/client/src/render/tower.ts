import * as THREE from "three/webgpu";
import { attribute, color, float, time, mix } from "three/tsl";
import { type Tower, type Segment, segmentCenter, dirVector, SEGMENT_SIZE, FLOOR_HEIGHT } from "@shearline/shared";
import { DebrisField } from "./debris.js";

/**
 * Tower geometry from the seed as three instanced meshes (slabs, ramps, columns) so a 9-floor
 * tower costs three draw calls. Segments hide with a zero-scale matrix; cracks and haunts tint
 * the instance colour and glow: a per-instance `heat` attribute (0 standing, 1 cracking,
 * 2 haunted) drives a TSL emissive that pulses on the GPU, so the bloom pass picks the doomed
 * slabs out and no per-frame colour upload is needed. A sheared segment also throws debris.
 */
const VAULT = 0xffc83d;
const COLUMN = 0x3b4150;
const CRACK = 0xff3b1f;
const HAUNT = 0x8c6bff;
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;

/** Each floor wears its own colour band so a route reads from across the shaft. */
const FLOOR_HUES = [0.02, 0.08, 0.13, 0.33, 0.48, 0.55, 0.62, 0.75, 0.0];
/**
 * Procedural concrete: value noise plus panel seams on a 512² canvas, tiled per slab. No download,
 * no licence, and the instance colour still tints it per floor.
 */
export function concreteTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(size, size);
  let seed = 1234567;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  // Coarse lattice of random values, bilinearly sampled: cheap value noise.
  const n = 16;
  const lattice = Array.from({ length: (n + 1) * (n + 1) }, () => rnd());
  const at = (i: number, j: number) => lattice[(j % n) * (n + 1) + (i % n)]!;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * n;
      const v = (y / size) * n;
      const i = Math.floor(u);
      const j = Math.floor(v);
      const fu = u - i;
      const fv = v - j;
      const a = at(i, j) * (1 - fu) + at(i + 1, j) * fu;
      const b = at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu;
      const noise = a * (1 - fv) + b * fv;
      // Darker, higher-contrast concrete: poured in panels, stained, with a grime gradient toward
      // the seams and a cold tint so the warm key light reads on it.
      let g = 0.5 + (noise - 0.5) * 0.3 + (rnd() - 0.5) * 0.08;
      const sx = x % (size / 2);
      const sy = y % (size / 2);
      const edge = Math.min(sx, sy, size / 2 - sx, size / 2 - sy);
      if (edge < 3) g *= 0.4;
      else if (edge < 6) g *= 1.1;
      else g *= 0.85 + Math.min(1, edge / 60) * 0.15; // grime collects along the seams
      if (noise > 0.68) g *= 0.82; // damp stains
      const k = (y * size + x) * 4;
      const c = Math.max(0, Math.min(255, Math.round(g * 255)));
      img.data[k] = Math.max(0, c - 4);
      img.data[k + 1] = c;
      img.data[k + 2] = Math.min(255, c + 6);
      img.data[k + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function floorHex(floor: number, ramp: boolean): number {
  const c = new THREE.Color().setHSL(FLOOR_HUES[floor] ?? 0, floor === 8 ? 0 : 0.35, ramp ? 0.5 : 0.42);
  return c.getHex();
}
const SLAB = (floor: number) => floorHex(floor, false);
const RAMP = (floor: number) => floorHex(floor, true);

/**
 * Concrete that glows where it is about to go. `heat` is an instanced float on the geometry
 * (every tower mesh carries one, so the material can be shared), the pulse is the same 9 rad/s
 * the HUD timer breathes at, and the emissive strength is high enough to cross the bloom
 * threshold on WebGPU while staying a plain tint on WebGL2.
 */
function towerMaterial(map: THREE.Texture): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.78, metalness: 0.08, map });
  const heat = attribute("heat", "float");
  const pulse = time.mul(9).sin().abs().mul(0.45).add(0.55);
  const tint = mix(color(CRACK), color(HAUNT), heat.sub(1).saturate());
  // HDR emissive (2.2× at full pulse) so only doomed and haunted slabs cross the bloom threshold.
  material.emissiveNode = tint.mul(pulse).mul(float(2.2)).mul(heat.saturate());
  return material;
}

function heatAttribute(count: number): THREE.InstancedBufferAttribute {
  const a = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, count)), 1);
  a.setUsage(THREE.DynamicDrawUsage);
  return a;
}

export class TowerView {
  readonly group = new THREE.Group();
  private slabs: THREE.InstancedMesh;
  private ramps: THREE.InstancedMesh;
  private columns: THREE.InstancedMesh;
  /** segment id → instance index in slabs or ramps */
  private slabIndex = new Map<number, number>();
  private rampIndex = new Map<number, number>();
  private status = new Map<number, number>();
  private columnMask = new Map<number, number>();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private p = new THREE.Vector3();
  private color = new THREE.Color();
  private slabHeat: THREE.InstancedBufferAttribute;
  private rampHeat: THREE.InstancedBufferAttribute;
  private debris: DebrisField;
  private lastUpdate = 0;

  constructor(private tower: Tower) {
    const real = tower.segments.filter((s) => s.kind !== "void");
    // Every real slot has a slab, ramps included: the slope is laid over its own floor.
    const slabSegs = real;
    const rampSegs = real.filter((s) => s.kind === "ramp");
    const concrete = concreteTexture();
    const material = towerMaterial(concrete);
    const slabGeo = new THREE.BoxGeometry(SEGMENT_SIZE - 0.3, 0.5, SEGMENT_SIZE - 0.3);
    this.slabHeat = heatAttribute(slabSegs.length);
    slabGeo.setAttribute("heat", this.slabHeat);
    this.slabs = new THREE.InstancedMesh(slabGeo, material, slabSegs.length);
    const rampLen = Math.hypot(SEGMENT_SIZE, FLOOR_HEIGHT);
    const rampGeo = new THREE.BoxGeometry(SEGMENT_SIZE - 0.3, 0.4, rampLen);
    this.rampHeat = heatAttribute(rampSegs.length);
    rampGeo.setAttribute("heat", this.rampHeat);
    this.ramps = new THREE.InstancedMesh(rampGeo, material, Math.max(1, rampSegs.length));
    const columnGeo = new THREE.BoxGeometry(0.5, FLOOR_HEIGHT, 0.5);
    columnGeo.setAttribute("heat", heatAttribute(real.length * 4));
    this.columns = new THREE.InstancedMesh(columnGeo, material, real.length * 4);
    this.debris = new DebrisField(new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0.05, map: concrete }));
    this.group.add(this.debris.mesh);
    for (const mesh of [this.slabs, this.ramps, this.columns]) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }

    slabSegs.forEach((seg, i) => {
      this.slabIndex.set(seg.id, i);
      const c = segmentCenter(seg);
      this.setInstance(this.slabs, i, c.x, seg.floor * FLOOR_HEIGHT - 0.25, c.z, 0, 0, 1);
      this.slabs.setColorAt(i, this.color.setHex(seg.kind === "vault" ? VAULT : SLAB(seg.floor)));
    });
    rampSegs.forEach((seg, i) => {
      this.rampIndex.set(seg.id, i);
      const c = segmentCenter(seg);
      const [dx, dz] = dirVector(seg.rampDir!);
      this.setInstance(this.ramps, i, c.x, seg.floor * FLOOR_HEIGHT + FLOOR_HEIGHT / 2 - 0.2, c.z, Math.atan2(dx, dz), -Math.atan2(FLOOR_HEIGHT, SEGMENT_SIZE), 1);
      this.ramps.setColorAt(i, this.color.setHex(RAMP(seg.floor)));
    });
    real.forEach((seg, i) => {
      const c = segmentCenter(seg);
      CORNERS.forEach(([cx, cz], k) => {
        this.setInstance(this.columns, i * 4 + k, c.x + cx * 5.5, seg.floor * FLOOR_HEIGHT - FLOOR_HEIGHT / 2, c.z + cz * 5.5, 0, 0, 1);
        this.columns.setColorAt(i * 4 + k, this.color.setHex(COLUMN));
      });
      this.columnMask.set(seg.id, 0b1111);
      this.status.set(seg.id, 0);
    });
    this.columnBase = new Map(real.map((seg, i) => [seg.id, i * 4]));
    this.group.add(this.slabs, this.ramps, this.columns);

    const shaft = new THREE.Mesh(new THREE.BoxGeometry(SEGMENT_SIZE * 3 + 2, 0.5, SEGMENT_SIZE * 3 + 2), new THREE.MeshStandardMaterial({ color: 0x0b0d14, roughness: 1 }));
    shaft.position.y = -FLOOR_HEIGHT * 2;
    this.group.add(shaft);
    for (const seg of real) if (seg.pregone) this.setStatus(seg.id, 2, 0);
    this.flush();
    this.built = true;
  }

  private columnBase: Map<number, number>;
  private built = false;
  private lastStatus = new Map<number, number>();
  /** Segments mid-fall: start time and a seed for the tumble. */
  private falling = new Map<number, { start: number; seed: number }>();
  static readonly FALL_MS = 1600;

  private setInstance(mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, yaw: number, tilt: number, scale: number) {
    const e = new THREE.Euler(tilt, yaw, 0, "YXZ");
    this.q.setFromEuler(e);
    this.s.setScalar(scale);
    this.p.set(x, y, z);
    this.m.compose(this.p, this.q, this.s);
    mesh.setMatrixAt(i, this.m);
  }

  segment(id: number): Segment | undefined {
    return this.tower.segments[id];
  }

  /** status: 0 standing, 1 cracking, 2 gone, 3 haunted. columns: bitmask of intact columns. */
  setStatus(id: number, status: number, columns: number) {
    const seg = this.tower.segments[id];
    if (!seg || seg.kind === "void") return;
    this.status.set(id, status);
    this.columnMask.set(id, columns);
    const c = segmentCenter(seg);
    const gone = status === 2;
    // A segment that goes during the match falls: it drops and tumbles for 1.6 s before it is
    // hidden. Pregone segments and anything hidden at build time just vanish.
    if (gone && this.built && !this.falling.has(id) && (this.lastStatus.get(id) ?? 0) !== 2) {
      this.falling.set(id, { start: performance.now(), seed: (id * 7919) % 97 });
      this.debris.shear(c.x, seg.floor * FLOOR_HEIGHT, c.z, SEGMENT_SIZE - 1, SLAB(seg.floor), performance.now() / 1000);
    }
    this.lastStatus.set(id, status);
    const heat = status === 1 ? 1 : status === 3 ? 2 : 0;
    const slab = this.slabIndex.get(id);
    if (slab !== undefined) {
      this.setInstance(this.slabs, slab, c.x, seg.floor * FLOOR_HEIGHT - 0.25, c.z, 0, 0, gone && !this.falling.has(id) ? 0 : 1);
      this.slabs.setColorAt(slab, this.color.setHex(status === 1 ? CRACK : status === 3 ? HAUNT : seg.kind === "vault" ? VAULT : SLAB(seg.floor)));
      this.slabs.instanceMatrix.needsUpdate = true;
      if (this.slabs.instanceColor) this.slabs.instanceColor.needsUpdate = true;
      this.slabHeat.setX(slab, heat);
      this.slabHeat.needsUpdate = true;
    }
    const ramp = this.rampIndex.get(id);
    if (ramp !== undefined && seg.rampDir) {
      const [dx, dz] = dirVector(seg.rampDir);
      this.setInstance(this.ramps, ramp, c.x, seg.floor * FLOOR_HEIGHT + FLOOR_HEIGHT / 2 - 0.2, c.z, Math.atan2(dx, dz), -Math.atan2(FLOOR_HEIGHT, SEGMENT_SIZE), gone && !this.falling.has(id) ? 0 : 1);
      this.ramps.setColorAt(ramp, this.color.setHex(status === 1 ? CRACK : status === 3 ? HAUNT : RAMP(seg.floor)));
      this.ramps.instanceMatrix.needsUpdate = true;
      if (this.ramps.instanceColor) this.ramps.instanceColor.needsUpdate = true;
      this.rampHeat.setX(ramp, heat);
      this.rampHeat.needsUpdate = true;
    }
    const base = this.columnBase.get(id);
    if (base !== undefined) {
      CORNERS.forEach(([cx, cz], k) => {
        const intact = !gone && (columns & (1 << k)) !== 0;
        this.setInstance(this.columns, base + k, c.x + cx * 5.5, seg.floor * FLOOR_HEIGHT - FLOOR_HEIGHT / 2, c.z + cz * 5.5, 0, 0, intact ? 1 : 0);
      });
      this.columns.instanceMatrix.needsUpdate = true;
    }
  }

  private flush() {
    for (const mesh of [this.slabs, this.ramps, this.columns]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  /** Animate falling segments and their debris; the crack glow pulses in the shader. */
  update(time: number) {
    const dt = this.lastUpdate > 0 ? Math.min(0.1, time - this.lastUpdate) : 0;
    this.lastUpdate = time;
    this.debris.update(dt, performance.now() / 1000);
    if (this.falling.size > 0) {
      const now = performance.now();
      for (const [id, f] of this.falling) {
        const seg = this.tower.segments[id]!;
        const c = segmentCenter(seg);
        const u = (now - f.start) / TowerView.FALL_MS;
        if (u >= 1) {
          this.falling.delete(id);
          this.setStatus(id, 2, 0);
          continue;
        }
        // Free fall with a lean: y drops with gravity, the slab tips toward a seeded side and
        // shrinks a little as it leaves the lit floors.
        const drop = 0.5 * 18 * (u * TowerView.FALL_MS / 1000) ** 2;
        const tilt = u * u * (0.5 + (f.seed % 5) * 0.1) * ((f.seed & 1) ? 1 : -1);
        const scale = 1 - u * 0.25;
        const slab = this.slabIndex.get(id);
        if (slab !== undefined) this.setInstance(this.slabs, slab, c.x, seg.floor * FLOOR_HEIGHT - 0.25 - drop, c.z, (f.seed % 7) * 0.4, tilt, scale);
        const ramp = this.rampIndex.get(id);
        if (ramp !== undefined && seg.rampDir) {
          const [dx, dz] = dirVector(seg.rampDir);
          this.setInstance(this.ramps, ramp, c.x, seg.floor * FLOOR_HEIGHT + FLOOR_HEIGHT / 2 - 0.2 - drop, c.z, Math.atan2(dx, dz), -Math.atan2(FLOOR_HEIGHT, SEGMENT_SIZE) + tilt, scale);
        }
      }
      this.slabs.instanceMatrix.needsUpdate = true;
      this.ramps.instanceMatrix.needsUpdate = true;
    }
  }
}
