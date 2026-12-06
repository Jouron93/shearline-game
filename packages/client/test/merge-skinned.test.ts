import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { mergeSkinnedParts, CULL_RADIUS_PAD } from "../src/render/merge-skinned.js";

/** A two-bone rig with N box parts, each its own SkinnedMesh and colour, like the soldiers. */
function rig(parts: { colour: number; offset: [number, number, number]; textured?: boolean }[]) {
  const root = new THREE.Group();
  const armature = new THREE.Group();
  armature.scale.setScalar(0.5); // a scaled armature, as exported rigs often have
  root.add(armature);
  const hip = new THREE.Bone(); hip.name = "hip";
  const spine = new THREE.Bone(); spine.name = "spine"; spine.position.y = 1;
  hip.add(spine);
  armature.add(hip);
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton([hip, spine]);
  const meshes: THREE.SkinnedMesh[] = [];
  for (const p of parts) {
    const g = new THREE.BoxGeometry(0.2, 0.2, 0.2);
    g.translate(...p.offset);
    const n = g.getAttribute("position").count;
    g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(new Array(n * 4).fill(0).map((_, i) => (i % 4 === 0 ? (p.offset[1] > 0.5 ? 1 : 0) : 0)), 4));
    g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(new Array(n * 4).fill(0).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
    const mat = new THREE.MeshStandardMaterial({ color: p.colour, roughness: 0.5, metalness: 0 });
    if (p.textured) mat.map = new THREE.Texture();
    const m = new THREE.SkinnedMesh(g, mat);
    armature.add(m);
    root.updateMatrixWorld(true);
    m.bind(new THREE.Skeleton(skeleton.bones, skeleton.boneInverses), m.matrixWorld);
    meshes.push(m);
  }
  return { root, meshes, spine };
}

/** World positions of every skinned vertex, the same maths the shader runs. */
function skinnedWorld(root: THREE.Object3D): number[][] {
  root.updateMatrixWorld(true);
  const out: number[][] = [];
  const v = new THREE.Vector3();
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh) return;
    const pos = m.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      m.getVertexPosition(i, v); // bone-transformed, in the mesh's local space
      v.applyMatrix4(m.matrixWorld);
      out.push([v.x, v.y, v.z].map((x) => Math.round(x * 1e4) / 1e4));
    }
  });
  return out.sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]!);
}

describe("mergeSkinnedParts", () => {
  it("folds every part into one skinned mesh with per-vertex colour", () => {
    const { root } = rig([{ colour: 0xff0000, offset: [0, 0, 0] }, { colour: 0x00ff00, offset: [0, 1.2, 0] }, { colour: 0x0000ff, offset: [0.3, 0.2, 0] }]);
    const r = mergeSkinnedParts(root);
    expect(r.merged).toBe(true);
    expect(r.parts).toBe(3);
    let skinned = 0;
    root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) skinned++; });
    expect(skinned).toBe(1);
    const colour = r.mesh!.geometry.getAttribute("color");
    expect(colour.count).toBe(24 * 3);
    expect([colour.getX(0), colour.getY(0), colour.getZ(0)]).toEqual([1, 0, 0]);
    expect([colour.getX(24), colour.getY(24), colour.getZ(24)]).toEqual([0, 1, 0]);
    expect((r.mesh!.material as THREE.MeshStandardMaterial).vertexColors).toBe(true);
  });

  it("keeps every vertex where the shader put it, at rest and with a bent bone", () => {
    const a = rig([{ colour: 0xff0000, offset: [0, 0, 0] }, { colour: 0x00ff00, offset: [0, 1.2, 0] }]);
    const b = rig([{ colour: 0xff0000, offset: [0, 0, 0] }, { colour: 0x00ff00, offset: [0, 1.2, 0] }]);
    mergeSkinnedParts(b.root);
    expect(skinnedWorld(b.root)).toEqual(skinnedWorld(a.root));
    a.spine.rotation.z = 0.7; b.spine.rotation.z = 0.7;
    a.root.position.set(5, 2, -3); b.root.position.set(5, 2, -3);
    expect(skinnedWorld(b.root)).toEqual(skinnedWorld(a.root));
  });

  it("pads the bounding sphere so the figure can be culled", () => {
    const { root } = rig([{ colour: 0xff0000, offset: [0, 0, 0] }, { colour: 0x00ff00, offset: [0, 1.2, 0] }]);
    const r = mergeSkinnedParts(root);
    const s = r.mesh!.boundingSphere!;
    expect(s.radius).toBeGreaterThan(0);
    const plain = new THREE.Sphere();
    r.mesh!.geometry.computeBoundingSphere();
    plain.copy(r.mesh!.geometry.boundingSphere!);
    expect(s.radius).toBeGreaterThan(plain.radius * (CULL_RADIUS_PAD - 1));
  });

  it("leaves textured models alone", () => {
    const { root } = rig([{ colour: 0xff0000, offset: [0, 0, 0], textured: true }, { colour: 0x00ff00, offset: [0, 1.2, 0] }]);
    const r = mergeSkinnedParts(root);
    expect(r.merged).toBe(false);
    expect(r.reason).toBe("textured part");
  });
});
