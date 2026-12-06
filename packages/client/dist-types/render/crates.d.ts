import * as THREE from "three/webgpu";
/**
 * Every container as one instance of the Blender crate (assets/blender/crate.py). Vault crates
 * are scaled 1.3× and tinted gold through the instance colour; opened crates sink into the slab.
 */
export declare class CrateView {
    private capacity;
    readonly group: THREE.Group<THREE.Object3DEventMap>;
    private mesh;
    private pending;
    private index;
    private m;
    private p;
    private q;
    private s;
    private colour;
    private ready;
    constructor(capacity: number);
    /** Place or update a container. `y` is the floor height; the crate's feet sit on it. */
    set(id: number, x: number, y: number, z: number, vault: boolean, opened: boolean): void;
    /** Floor height helper for callers that only know the floor index. */
    static floorY(floor: number): number;
}
//# sourceMappingURL=crates.d.ts.map