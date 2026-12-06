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
export declare const PROP_SHADOW_LAYER = 5;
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
export declare class PropInstances extends THREE.LOD {
    /** [level][part] */
    readonly meshes: THREE.InstancedMesh[][];
    /** [level][part]: the part's matrix relative to its level's scene root. */
    private parts;
    private placementMatrices;
    private placementPositions;
    /** Cull sphere around every level of this kind, in prop space (placement yaw applied per test). */
    private localSphere;
    private cull;
    private skipLayer;
    private distances;
    private hysteresis;
    /** Current level per placement; -1 when culled or before the first pick. */
    readonly current: Int8Array;
    private assigned;
    constructor(levels: PropLevel[], placements: PropPlacement[], opts?: {
        hysteresis?: number;
        prepare?: (m: THREE.InstancedMesh) => void;
        name?: string;
        cull?: boolean;
        layer?: number;
        skipLayer?: number;
    });
    /** The level THREE.LOD would show for a placement at this distance, given its current level. */
    pickLevel(distance: number, current: number): number;
    update(camera: THREE.Camera): void;
    /** Re-pick every placement; rewrites the instance buffers only if a level or visibility changed. */
    private assign;
    /** Instances drawn per level (for probes and tests). */
    counts(): number[];
}
//# sourceMappingURL=prop-instances.d.ts.map