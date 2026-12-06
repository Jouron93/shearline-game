import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { PropInstances, PROP_SHADOW_LAYER, type PropLevel, type PropPlacement } from "../src/render/prop-instances.js";
import { numberAtlasLayout, numberCellUv } from "../src/render/number-atlas.js";

/** A level scene like a loaded glTF: a root group, a transformed node, one or two meshes. */
function level(tris: number, parts = 1): THREE.Group {
  const root = new THREE.Group();
  const node = new THREE.Group();
  node.position.set(0.3, 0.1, -0.2);
  node.rotation.set(0.1, 0.4, 0);
  node.scale.setScalar(1.5);
  root.add(node);
  for (let k = 0; k < parts; k++) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(new Array(tris * 9).fill(0).map((_, i) => ((i * 7919) % 13) / 13 + k), 3));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial());
    m.position.set(k, 0.5, 0);
    node.add(m);
  }
  return root;
}

const placements: PropPlacement[] = [
  { x: 0, y: 10, z: 0, rot: 0 },
  { x: 30, y: 12, z: 5, rot: Math.PI / 2 },
  { x: -70, y: 20, z: 40, rot: Math.PI },
  { x: 10, y: 14, z: -20, rot: (3 * Math.PI) / 2 },
];
const DIST = [0, 26, 55];

function setup(parts = 1, opts: ConstructorParameters<typeof PropInstances>[2] = { cull: false }) {
  const levels: PropLevel[] = DIST.map((d, i) => ({ scene: level(10 - i * 3, parts), distance: d }));
  const inst = new PropInstances(levels, placements, { name: "t", ...opts });
  // The old way: a THREE.LOD of clones per placement, positioned and yawed like rooftops.ts did.
  const lods = placements.map((p) => {
    const lod = new THREE.LOD();
    levels.forEach((lv) => lod.addLevel(lv.scene.clone(true), lv.distance));
    lod.position.set(p.x, p.y, p.z);
    lod.rotation.y = p.rot;
    return lod;
  });
  const parent = new THREE.Group();
  parent.position.set(0, -3, 0); // a transformed parent, like a scene group
  parent.add(inst, ...lods);
  parent.updateMatrixWorld(true);
  return { inst, lods, parent };
}

/** World matrices of what each side draws, per level, sorted so the two can be compared. */
function drawnByInstances(inst: PropInstances): string[][] {
  const out: string[][] = [];
  const m = new THREE.Matrix4();
  inst.meshes.forEach((meshes, li) => {
    const rows: string[] = [];
    for (const im of meshes) {
      if (!im.visible) continue;
      for (let i = 0; i < im.count; i++) {
        im.getMatrixAt(i, m);
        m.premultiply(im.matrixWorld);
        rows.push(m.elements.map((e) => e.toFixed(4)).join(","));
      }
    }
    out[li] = rows.sort();
  });
  return out;
}
function drawnByLods(lods: THREE.LOD[]): string[][] {
  const out: string[][] = DIST.map(() => []);
  for (const lod of lods) {
    lod.levels.forEach((lv, li) => {
      if (!lv.object.visible) return;
      lv.object.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) out[li]!.push(o.matrixWorld.elements.map((e) => e.toFixed(4)).join(","));
      });
    });
  }
  return out.map((r) => r.sort());
}

describe("PropInstances", () => {
  it("draws every placement at the same world transform and level THREE.LOD would", () => {
    for (const parts of [1, 2]) {
      const { inst, lods, parent } = setup(parts);
      const cams: [number, number, number][] = [[0, 12, 0], [0, 40, 60], [-60, 25, 30], [200, 200, 200], [25, 12, 0]];
      for (const c of cams) {
        const cam = new THREE.PerspectiveCamera(70, 1, 0.1, 1000);
        cam.position.set(...c);
        parent.add(cam);
        parent.updateMatrixWorld(true);
        inst.update(cam);
        for (const l of lods) l.update(cam);
        parent.updateMatrixWorld(true);
        expect(drawnByInstances(inst)).toEqual(drawnByLods(lods));
        expect(inst.counts().reduce((a, b) => a + b, 0)).toBe(placements.length);
        parent.remove(cam);
      }
    }
  });

  it("uses one draw per mesh per level, whatever the number of placements", () => {
    const { inst } = setup(2);
    expect(inst.meshes.length).toBe(3);
    expect(inst.meshes.every((m) => m.length === 2)).toBe(true);
    expect(inst.children.length).toBe(6);
  });

  it("the view copy ignores the shadow camera (it renders mid view pass)", () => {
    const { inst, parent } = setup(1, { skipLayer: PROP_SHADOW_LAYER });
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(0, 12, 0);
    parent.add(cam);
    parent.updateMatrixWorld(true);
    inst.update(cam);
    const before = Array.from(inst.current);
    const sun = new THREE.OrthographicCamera(-200, 200, 200, -200, 0.1, 2000);
    sun.layers.enable(PROP_SHADOW_LAYER);
    sun.position.set(500, 500, 500);
    sun.lookAt(0, 0, 0);
    parent.add(sun);
    parent.updateMatrixWorld(true);
    inst.update(sun);
    expect(Array.from(inst.current)).toEqual(before);
    expect(before).toContain(0);
  });

  it("the shadow copy is only on the shadow layer and casts; it culls and picks for the shadow camera", () => {
    const { inst, parent } = setup(1, { layer: PROP_SHADOW_LAYER, prepare: (m) => (m.castShadow = true) });
    const view = new THREE.PerspectiveCamera();
    expect(inst.layers.test(view.layers)).toBe(false);
    expect(inst.meshes.flat().every((m) => !m.layers.test(view.layers) && m.castShadow)).toBe(true);
    const sun = new THREE.OrthographicCamera(-200, 200, 200, -200, 0.1, 2000);
    sun.layers.enable(PROP_SHADOW_LAYER);
    expect(inst.layers.test(sun.layers)).toBe(true);
    sun.position.set(500, 500, 500);
    sun.lookAt(0, 0, 0);
    parent.add(sun);
    parent.updateMatrixWorld(true);
    inst.update(sun);
    expect(Array.from(inst.current)).toEqual([2, 2, 2, 2]); // ~860 m away: every one at LOD2
  });

  it("culls per placement, never dropping one a clone would have drawn", () => {
    const { inst, lods, parent } = setup(2, { cull: true });
    const frustum = new THREE.Frustum();
    const sphere = new THREE.Sphere();
    const looks: [[number, number, number], [number, number, number]][] = [
      [[0, 12, 0], [30, 12, 5]],
      [[0, 12, 0], [-30, 12, 0]],
      [[0, 300, 0.01], [0, 0, 0]],
      [[0, 15, 0], [0, 500, 0]],
      [[-60, 25, 30], [-70, 20, 40]],
    ];
    let culledSomewhere = 0;
    for (const [pos, at] of looks) {
      const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 700);
      cam.position.set(...pos);
      parent.add(cam);
      parent.updateMatrixWorld(true);
      cam.lookAt(...at);
      parent.updateMatrixWorld(true);
      inst.update(cam);
      frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
      lods.forEach((lod, i) => {
        let clone = false; // what the renderer would draw of this placement's clone
        lod.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
          if (frustum.intersectsSphere(sphere.copy(m.geometry.boundingSphere!).applyMatrix4(m.matrixWorld))) clone = true;
        });
        if (clone) expect(inst.current[i]).toBeGreaterThanOrEqual(0);
        if (inst.current[i] === -1) culledSomewhere++;
      });
      parent.remove(cam);
    }
    expect(culledSomewhere).toBeGreaterThan(0);
  });

  it("only rewrites the instance buffer when a placement changes level or visibility", () => {
    const { inst, parent } = setup(1, { cull: true });
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(0, 12, 0);
    parent.add(cam);
    parent.updateMatrixWorld(true);
    inst.update(cam);
    const v0 = inst.meshes.map((m) => m[0]!.instanceMatrix.version);
    cam.position.x += 0.01; // no level or visibility change
    parent.updateMatrixWorld(true);
    inst.update(cam);
    expect(inst.meshes.map((m) => m[0]!.instanceMatrix.version)).toEqual(v0);
  });

  it("applies hysteresis like THREE.LOD's per-level hysteresis", () => {
    const { inst } = setup();
    const h = new PropInstances([{ scene: level(3), distance: 0 }, { scene: level(2), distance: 26 }], [placements[0]!], { hysteresis: 0.1 });
    expect(h.pickLevel(25, 0)).toBe(0);
    expect(h.pickLevel(25, 1)).toBe(1); // stays far until 23.4 m
    expect(h.pickLevel(23, 1)).toBe(0);
    expect(inst.pickLevel(26, 0)).toBe(1);
    expect(inst.pickLevel(55, 1)).toBe(2);
  });

  it("a single-level kind is drawn once, at level 0, with no per-frame work", () => {
    const one = new PropInstances([{ scene: level(4), distance: 0 }], placements, { cull: false });
    expect(one.counts()).toEqual([placements.length]);
    expect(one.meshes[0]![0]!.boundingSphere!.radius).toBeGreaterThan(40); // spans every placement
  });
});

describe("roof number atlas", () => {
  it("gives each roof its own 256 px cell, inside the texture, with no overlap", () => {
    const n = 16;
    const { width, height } = numberAtlasLayout(n);
    expect([width, height]).toEqual([1152, 1152]);
    const rects = Array.from({ length: n }, (_, i) => numberCellUv(i, n));
    for (const [u0, v0, u1, v1] of rects) {
      expect(u0).toBeGreaterThan(0);
      expect(v0).toBeGreaterThan(0);
      expect(u1).toBeLessThan(1);
      expect(v1).toBeLessThan(1);
      expect((u1 - u0) * width).toBeCloseTo(256, 6);
      expect((v1 - v0) * height).toBeCloseTo(256, 6);
    }
    for (let a = 0; a < n; a++) {
      for (let b = a + 1; b < n; b++) {
        const A = rects[a]!, B = rects[b]!;
        const overlap = A[0] < B[2] && B[0] < A[2] && A[1] < B[3] && B[1] < A[3];
        expect(overlap).toBe(false);
      }
    }
    // Cell 0 is the canvas's top-left (flipY): highest v.
    expect(rects[0]![3]).toBeGreaterThan(rects[n - 1]![3]);
  });
});
