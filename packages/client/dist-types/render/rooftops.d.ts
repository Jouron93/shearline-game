import * as THREE from "three/webgpu";
import { type Arena } from "@shearline/shared";
export declare class Rooftops {
    private arena;
    readonly group: THREE.Group<THREE.Object3DEventMap>;
    private disposables;
    private neon;
    private numbers;
    private lamps;
    constructor(arena: Arena, roofMaterial: THREE.Material, lowTier: boolean, emissiveMRT?: boolean);
    /** Surface tint per roof style, applied to the building instance colours. */
    static tint(arena: Arena, roofId: number, out: THREE.Color): THREE.Color;
    update(now: number): void;
    dispose(scene: THREE.Scene): void;
}
//# sourceMappingURL=rooftops.d.ts.map