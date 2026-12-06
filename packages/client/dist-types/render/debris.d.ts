import * as THREE from "three/webgpu";
export declare class DebrisField {
    readonly mesh: THREE.BatchedMesh;
    private chunks;
    private next;
    private m;
    private q;
    private e;
    private p;
    private s;
    private colour;
    constructor(material: THREE.Material);
    /** A segment of `size` metres centred at (x, y, z) let go: scatter a dozen chunks from it. */
    shear(x: number, y: number, z: number, size: number, tint: number, now: number): void;
    /** Integrate; call once per frame. */
    update(dt: number, now: number): void;
}
//# sourceMappingURL=debris.d.ts.map