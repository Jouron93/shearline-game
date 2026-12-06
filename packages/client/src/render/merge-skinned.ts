import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/**
 * One draw call per figure. The Quaternius soldiers ship as 6–11 skinned meshes that share one
 * skin and differ only in an untextured base colour (metalness 0, roughness 0.5 on every one).
 * Each mesh was a draw in the main pass and another in the shadow pass, for all twelve figures,
 * whether they were on screen or not. This folds every such mesh into a single SkinnedMesh:
 *  - each part's base colour becomes a per-vertex COLOR_0 (linear, the same space as the factor),
 *  - each part is moved into world bind space by its own bindMatrix, so the merged mesh binds the
 *    shared skeleton with an identity bind matrix (attached mode recomputes the inverse from the
 *    mesh's world matrix every frame, so the skinned result is unchanged),
 *  - the merged mesh gets a bounding sphere padded for the animation set (death falls flat), so
 *    it can be frustum culled instead of always drawn.
 * Models it cannot merge safely (textures, differing skeletons, mixed attributes) are left as
 * they are and the reason is returned.
 */
export interface MergeResult {
  merged: boolean;
  parts: number;
  reason?: string;
  mesh?: THREE.SkinnedMesh;
}

/** Pad on the bind-pose sphere radius: covers a figure lying flat after the death clip. */
export const CULL_RADIUS_PAD = 2.2;

export function mergeSkinnedParts(root: THREE.Object3D): MergeResult {
  root.updateMatrixWorld(true);
  const parts: THREE.SkinnedMesh[] = [];
  let other = 0;
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (m.isSkinnedMesh) parts.push(m);
    else if ((o as THREE.Mesh).isMesh) other++;
  });
  if (parts.length < 2) return { merged: false, parts: parts.length, reason: "fewer than two skinned parts" };
  if (other > 0) return { merged: false, parts: parts.length, reason: "model has non-skinned meshes" };
  const skeleton = parts[0]!.skeleton;
  const bones = skeleton.bones;
  const geos: THREE.BufferGeometry[] = [];
  const col = new THREE.Color();
  for (const p of parts) {
    const sk = p.skeleton;
    if (sk.bones.length !== bones.length || sk.bones.some((b, i) => b !== bones[i])) return { merged: false, parts: parts.length, reason: "parts use different skeletons" };
    const mats = Array.isArray(p.material) ? p.material : [p.material];
    if (mats.length !== 1) return { merged: false, parts: parts.length, reason: "multi-material part" };
    const mat = mats[0] as THREE.MeshStandardMaterial;
    if (mat.map || mat.normalMap || mat.roughnessMap || mat.metalnessMap || mat.emissiveMap || mat.alphaMap) return { merged: false, parts: parts.length, reason: "textured part" };
    if ((mat.metalness ?? 0) !== 0 || (mat.roughness ?? 1) !== 0.5) return { merged: false, parts: parts.length, reason: "parts differ beyond base colour" };
    const g = p.geometry.clone();
    for (const name of Object.keys(g.attributes)) if (!["position", "normal", "skinIndex", "skinWeight"].includes(name)) g.deleteAttribute(name);
    // Dequantize so every part has the same attribute types and mergeGeometries accepts them.
    for (const name of ["position", "normal"]) {
      const a = g.getAttribute(name) as THREE.BufferAttribute;
      if (!(a.array instanceof Float32Array) || a.normalized || (a as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) {
        const out = new Float32Array(a.count * a.itemSize);
        for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) out[i * a.itemSize + c] = a.getComponent(i, c);
        g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
      }
    }
    for (const name of ["skinIndex", "skinWeight"]) {
      const a = g.getAttribute(name) as THREE.BufferAttribute;
      const isIndex = name === "skinIndex";
      const out = isIndex ? new Uint16Array(a.count * 4) : new Float32Array(a.count * 4);
      for (let i = 0; i < a.count; i++) for (let c = 0; c < 4; c++) out[i * 4 + c] = a.getComponent(i, c);
      g.setAttribute(name, new THREE.BufferAttribute(out, 4));
    }
    g.applyMatrix4(p.bindMatrix);
    col.copy(mat.color);
    const colours = new Float32Array(g.getAttribute("position").count * 3);
    for (let i = 0; i < colours.length; i += 3) { colours[i] = col.r; colours[i + 1] = col.g; colours[i + 2] = col.b; }
    g.setAttribute("color", new THREE.BufferAttribute(colours, 3));
    if (!g.index) {
      const n = g.getAttribute("position").count;
      const idx = new (n > 65535 ? Uint32Array : Uint16Array)(n);
      for (let i = 0; i < n; i++) idx[i] = i;
      g.setIndex(new THREE.BufferAttribute(idx, 1));
    }
    geos.push(g);
  }
  const merged = mergeGeometries(geos, false);
  if (!merged) return { merged: false, parts: parts.length, reason: "mergeGeometries refused" };
  const first = parts[0]!;
  const src = first.material as THREE.MeshStandardMaterial;
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.5, metalness: 0, side: src.side });
  const mesh = new THREE.SkinnedMesh(merged, material);
  mesh.name = "merged-figure";
  // Attach where the first part lived, so SkeletonUtils.clone finds the bones in the same graph.
  const parent = first.parent ?? root;
  parent.add(mesh);
  parent.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones, skeleton.boneInverses), new THREE.Matrix4());
  mesh.updateMatrixWorld(true); // attached mode: bindMatrixInverse = inverse(world), so the sphere below is in local space
  for (const p of parts) p.removeFromParent();
  for (const g of geos) g.dispose();
  // Bind-pose sphere, padded for the clips; clones copy it (SkinnedMesh.copy).
  mesh.computeBoundingSphere();
  mesh.boundingSphere!.radius *= CULL_RADIUS_PAD;
  return { merged: true, parts: parts.length, mesh };
}
