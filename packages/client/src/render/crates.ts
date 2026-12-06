import * as THREE from "three/webgpu";
import { gltfLoader } from "./loaders.js";
import { FLOOR_HEIGHT } from "@shearline/shared";

/**
 * Every container as one instance of the Blender crate (assets/blender/crate.py). Vault crates
 * are scaled 1.3× and tinted gold through the instance colour; opened crates sink into the slab.
 */
export class CrateView {
  readonly group = new THREE.Group();
  private mesh: THREE.InstancedMesh | null = null;
  private pending: { id: number; x: number; y: number; z: number; vault: boolean; opened: boolean }[] = [];
  private index = new Map<number, number>();
  private m = new THREE.Matrix4();
  private p = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private colour = new THREE.Color();
  private ready = false;

  constructor(private capacity: number) {
    void gltfLoader()
      .loadAsync("/models/crate.glb")
      .then((gltf) => {
        let src: THREE.Mesh | null = null;
        gltf.scene.traverse((o) => {
          if (!src && (o as THREE.Mesh).isMesh) src = o as THREE.Mesh;
        });
        if (!src) return;
        const mesh = src as THREE.Mesh;
        this.mesh = new THREE.InstancedMesh(mesh.geometry, mesh.material, this.capacity);
        this.mesh.castShadow = true;
        this.mesh.receiveShadow = true;
        this.mesh.frustumCulled = false;
        this.mesh.count = 0;
        this.group.add(this.mesh);
        this.ready = true;
        for (const c of this.pending) this.set(c.id, c.x, c.y, c.z, c.vault, c.opened);
        this.pending = [];
      })
      .catch(() => undefined);
  }

  /** Place or update a container. `y` is the floor height; the crate's feet sit on it. */
  set(id: number, x: number, y: number, z: number, vault: boolean, opened: boolean): void {
    if (!this.ready || !this.mesh) {
      const existing = this.pending.findIndex((c) => c.id === id);
      const entry = { id, x, y, z, vault, opened };
      if (existing >= 0) this.pending[existing] = entry;
      else this.pending.push(entry);
      return;
    }
    let i = this.index.get(id);
    if (i === undefined) {
      i = this.mesh.count;
      if (i >= this.capacity) return;
      this.mesh.count = i + 1;
      this.index.set(id, i);
    }
    // An opened crate is gone: what is left is in someone's bag.
    const scale = opened ? 0 : vault ? 1.3 : 1;
    const yaw = ((id * 2654435761) % 628) / 100; // deterministic scatter
    this.p.set(x, y, z);
    this.q.setFromEuler(new THREE.Euler(0, yaw, 0));
    this.s.setScalar(scale);
    this.m.compose(this.p, this.q, this.s);
    this.mesh.setMatrixAt(i, this.m);
    this.mesh.setColorAt(i, this.colour.setHex(vault ? 0xffd27a : 0xffffff));
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  /** Floor height helper for callers that only know the floor index. */
  static floorY(floor: number): number {
    return floor * FLOOR_HEIGHT;
  }
}
