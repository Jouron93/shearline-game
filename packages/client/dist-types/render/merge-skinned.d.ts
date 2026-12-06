import * as THREE from "three";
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
export declare const CULL_RADIUS_PAD = 2.2;
export declare function mergeSkinnedParts(root: THREE.Object3D): MergeResult;
//# sourceMappingURL=merge-skinned.d.ts.map