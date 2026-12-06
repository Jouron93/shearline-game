import * as THREE from "three/webgpu";
export declare class World {
    readonly group: THREE.Group<THREE.Object3DEventMap>;
    private clouds;
    private ash;
    private ashVel;
    private ashPos;
    constructor(lowTier: boolean);
    update(dt: number, t: number): void;
}
//# sourceMappingURL=world.d.ts.map