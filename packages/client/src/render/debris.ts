import * as THREE from "three/webgpu";

/**
 * Debris: chunks of slab that fly when a segment shears. One BatchedMesh holds three chunk
 * shapes (slab shard, column stub, splinter) and a fixed pool of instances; a shear takes the
 * next twelve from the pool, gives them a position, a velocity and a spin, and they fall with
 * gravity for three seconds before the slot is reused. One draw call for everything.
 */
const POOL = 240;
const PER_SHEAR = 12;
const LIFE = 3.0;

interface Chunk {
  active: boolean;
  born: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  wx: number;
  wy: number;
  wz: number;
  scale: number;
}

export class DebrisField {
  readonly mesh: THREE.BatchedMesh;
  private chunks: Chunk[] = [];
  private next = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private colour = new THREE.Color();

  constructor(material: THREE.Material) {
    const shapes = [new THREE.BoxGeometry(1.6, 0.4, 1.2), new THREE.BoxGeometry(0.5, 1.4, 0.5), new THREE.ConeGeometry(0.45, 0.9, 4)];
    const verts = shapes.reduce((n, g) => n + g.getAttribute("position").count, 0);
    const idx = shapes.reduce((n, g) => n + (g.index ? g.index.count : g.getAttribute("position").count), 0);
    this.mesh = new THREE.BatchedMesh(POOL, verts, idx, material);
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;
    this.mesh.sortObjects = false;
    this.mesh.perObjectFrustumCulled = false;
    const ids = shapes.map((g) => this.mesh.addGeometry(g));
    for (let i = 0; i < POOL; i++) {
      const id = this.mesh.addInstance(ids[i % ids.length]!);
      this.mesh.setVisibleAt(id, false);
      this.chunks.push({ active: false, born: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, wx: 0, wy: 0, wz: 0, scale: 1 });
    }
  }

  /** A segment of `size` metres centred at (x, y, z) let go: scatter a dozen chunks from it. */
  shear(x: number, y: number, z: number, size: number, tint: number, now: number): void {
    for (let k = 0; k < PER_SHEAR; k++) {
      const id = this.next;
      this.next = (this.next + 1) % POOL;
      const c = this.chunks[id]!;
      c.active = true;
      c.born = now;
      c.x = x + (Math.random() - 0.5) * size;
      c.y = y + Math.random() * 0.4;
      c.z = z + (Math.random() - 0.5) * size;
      c.vx = (Math.random() - 0.5) * 4;
      c.vy = -1 - Math.random() * 3;
      c.vz = (Math.random() - 0.5) * 4;
      c.rx = Math.random() * Math.PI;
      c.ry = Math.random() * Math.PI;
      c.rz = Math.random() * Math.PI;
      c.wx = (Math.random() - 0.5) * 6;
      c.wy = (Math.random() - 0.5) * 6;
      c.wz = (Math.random() - 0.5) * 6;
      c.scale = 0.6 + Math.random() * 0.8;
      this.mesh.setVisibleAt(id, true);
      this.mesh.setColorAt(id, this.colour.setHex(tint).multiplyScalar(0.8));
    }
  }

  /** Integrate; call once per frame. */
  update(dt: number, now: number): void {
    let any = false;
    for (let id = 0; id < POOL; id++) {
      const c = this.chunks[id]!;
      if (!c.active) continue;
      any = true;
      const age = now - c.born;
      if (age > LIFE) {
        c.active = false;
        this.mesh.setVisibleAt(id, false);
        continue;
      }
      c.vy -= 18 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;
      c.rx += c.wx * dt;
      c.ry += c.wy * dt;
      c.rz += c.wz * dt;
      const fade = age > LIFE - 0.5 ? (LIFE - age) / 0.5 : 1;
      this.p.set(c.x, c.y, c.z);
      this.e.set(c.rx, c.ry, c.rz);
      this.q.setFromEuler(this.e);
      this.s.setScalar(c.scale * fade);
      this.m.compose(this.p, this.q, this.s);
      this.mesh.setMatrixAt(id, this.m);
    }
    if (any) this.mesh.computeBoundingSphere?.();
  }
}
