import * as THREE from "three/webgpu";

/** Where one copy of a prop stands, in the parent's space: position and yaw. */
export interface PropPlacement {
  x: number;
  y: number;
  z: number;
  rot: number;
}

/** One level of detail: the loaded scene and the camera distance (metres) it starts at. */
export interface PropLevel {
  scene: THREE.Object3D;
  distance: number;
}

/**
 * The layer the shadow-casting copies live on. The view camera does not see it; the sun's shadow
 * camera must have it enabled (arena/main.ts does), next to layer 0.
 */
export const PROP_SHADOW_LAYER = 5;

const _cam = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _vp = new THREE.Matrix4();
const _frustum = new THREE.Frustum();
const _sphere = new THREE.Sphere();
const _box = new THREE.Box3();

/**
 * Every copy of one prop kind as instanced draws: one InstancedMesh per mesh per LOD level,
 * instead of a cloned THREE.LOD (or plain clone) per placement. On the rooftops that is about
 * 65 meshes, each its own draw in the view and shadow passes, folded into a few per kind.
 *
 * It is a THREE.LOD to the renderer (isLOD, autoUpdate), so `update(camera)` runs while the
 * scene is projected for that camera, before its children are listed, exactly when a THREE.LOD
 * picks its level. Each placement is frustum-culled with a sphere around all of its levels and
 * picks its level the way THREE.LOD does (distance from the camera to the placement, divided by
 * zoom, per-level hysteresis). Instances are regrouped into the level meshes only when some
 * placement changes level or comes in or out of view.
 *
 * One object serves one pass. WebGPURenderer renders the shadow map in the middle of the view
 * pass, after the view's render list is built, so a shared object re-picked for the shadow camera
 * would change what the view then draws. So a shadow-casting kind is two of these: the view copy
 * (castShadow off, `skipLayer: PROP_SHADOW_LAYER` so the shadow camera leaves it alone) and the
 * shadow copy (castShadow on, `layer: PROP_SHADOW_LAYER`, which only the shadow camera sees).
 * That is also what the clones did: culled and LOD-picked separately per pass.
 */
export class PropInstances extends THREE.LOD {
  /** [level][part] */
  readonly meshes: THREE.InstancedMesh[][] = [];
  /** [level][part]: the part's matrix relative to its level's scene root. */
  private parts: THREE.Matrix4[][] = [];
  private placementMatrices: THREE.Matrix4[];
  private placementPositions: THREE.Vector3[];
  /** Cull sphere around every level of this kind, in prop space (placement yaw applied per test). */
  private localSphere = new THREE.Sphere();
  private cull: boolean;
  private skipLayer: number | undefined;
  private distances: number[];
  private hysteresis: number;
  /** Current level per placement; -1 when culled or before the first pick. */
  readonly current: Int8Array;
  private assigned = false;

  constructor(
    levels: PropLevel[],
    placements: PropPlacement[],
    opts: { hysteresis?: number; prepare?: (m: THREE.InstancedMesh) => void; name?: string; cull?: boolean; layer?: number; skipLayer?: number } = {},
  ) {
    super();
    this.cull = opts.cull ?? true;
    this.skipLayer = opts.skipLayer;
    if (opts.layer !== undefined) this.layers.set(opts.layer);
    if (levels.length === 0) throw new Error("PropInstances: no levels");
    this.name = opts.name ?? "props";
    this.distances = levels.map((l) => l.distance);
    this.hysteresis = opts.hysteresis ?? 0;
    const n = placements.length;
    this.current = new Int8Array(n).fill(-1);
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    this.placementMatrices = placements.map((p) => new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y, p.z), q.setFromAxisAngle(up, p.rot), one));
    this.placementPositions = placements.map((p) => new THREE.Vector3(p.x, p.y, p.z));
    const bounds = new THREE.Box3();
    levels.forEach((lv, li) => {
      lv.scene.updateMatrixWorld(true);
      const inv = new THREE.Matrix4().copy(lv.scene.matrixWorld).invert();
      const meshes: THREE.InstancedMesh[] = [];
      const parts: THREE.Matrix4[] = [];
      lv.scene.traverse((o) => {
        const src = o as THREE.Mesh;
        if (!src.isMesh) return;
        if ((src as THREE.SkinnedMesh).isSkinnedMesh) throw new Error(`PropInstances: ${this.name} has a skinned mesh`);
        const part = new THREE.Matrix4().multiplyMatrices(inv, src.matrixWorld);
        if (!src.geometry.boundingBox) src.geometry.computeBoundingBox();
        bounds.union(_box.copy(src.geometry.boundingBox!).applyMatrix4(part));
        const im = new THREE.InstancedMesh(src.geometry, src.material, Math.max(1, n));
        im.name = `${this.name}:L${li}:${src.name || meshes.length}`;
        // A bounding sphere around every placement, computed once with all of them in; the
        // per-level counts change later but the sphere still holds every instance.
        for (let i = 0; i < n; i++) im.setMatrixAt(i, _m.multiplyMatrices(this.placementMatrices[i]!, part));
        im.count = n;
        im.computeBoundingSphere();
        im.computeBoundingBox();
        im.count = 0;
        im.visible = false;
        if (opts.layer !== undefined) im.layers.set(opts.layer);
        opts.prepare?.(im);
        meshes.push(im);
        parts.push(part);
        this.add(im);
      });
      this.meshes.push(meshes);
      this.parts.push(parts);
    });
    bounds.getBoundingSphere(this.localSphere);
    if (!this.cull && this.distances.length === 1) this.assign(() => 0);
  }

  /** The level THREE.LOD would show for a placement at this distance, given its current level. */
  pickLevel(distance: number, current: number): number {
    let level = 0;
    for (let i = 1; i < this.distances.length; i++) {
      let d = this.distances[i]!;
      if (current === i) d -= d * this.hysteresis;
      if (distance >= d) level = i;
      else break;
    }
    return level;
  }

  override update(camera: THREE.Camera): void {
    if (this.skipLayer !== undefined && camera.layers.isEnabled(this.skipLayer)) return;
    if (!this.cull && this.distances.length === 1) return;
    _cam.setFromMatrixPosition(camera.matrixWorld);
    const zoom = (camera as THREE.PerspectiveCamera).zoom ?? 1;
    const world = this.matrixWorld;
    if (this.cull) {
      const c = camera as THREE.Camera & { coordinateSystem?: number; reversedDepth?: boolean };
      _vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      _frustum.setFromProjectionMatrix(_vp, c.coordinateSystem as THREE.CoordinateSystem, c.reversedDepth);
    }
    this.assign((i) => {
      if (this.cull) {
        _sphere.copy(this.localSphere).applyMatrix4(_m.multiplyMatrices(world, this.placementMatrices[i]!));
        if (!_frustum.intersectsSphere(_sphere)) return -1;
      }
      if (this.distances.length === 1) return 0;
      _pos.copy(this.placementPositions[i]!).applyMatrix4(world);
      return this.pickLevel(_cam.distanceTo(_pos) / zoom, this.current[i]!);
    });
  }

  /** Re-pick every placement; rewrites the instance buffers only if a level or visibility changed. */
  private assign(pick: (i: number) => number): void {
    let changed = !this.assigned;
    for (let i = 0; i < this.current.length; i++) {
      const lv = pick(i);
      if (lv !== this.current[i]) {
        this.current[i] = lv;
        changed = true;
      }
    }
    this.assigned = true;
    if (!changed) return;
    this.meshes.forEach((meshes, li) => {
      let slot = 0;
      for (let i = 0; i < this.current.length; i++) {
        if (this.current[i] !== li) continue;
        meshes.forEach((im, j) => im.setMatrixAt(slot, _m.multiplyMatrices(this.placementMatrices[i]!, this.parts[li]![j]!)));
        slot++;
      }
      for (const im of meshes) {
        im.count = slot;
        im.visible = slot > 0;
        im.instanceMatrix.needsUpdate = true;
      }
    });
  }

  /** Instances drawn per level (for probes and tests). */
  counts(): number[] {
    return this.meshes.map((m) => m[0]?.count ?? 0);
  }
}
