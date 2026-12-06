import * as THREE from "three/webgpu";
import { type Tower, type Segment } from "@shearline/shared";
/**
 * Procedural concrete: value noise plus panel seams on a 512² canvas, tiled per slab. No download,
 * no licence, and the instance colour still tints it per floor.
 */
export declare function concreteTexture(): THREE.CanvasTexture;
export declare class TowerView {
    private tower;
    readonly group: THREE.Group<THREE.Object3DEventMap>;
    private slabs;
    private ramps;
    private columns;
    /** segment id → instance index in slabs or ramps */
    private slabIndex;
    private rampIndex;
    private status;
    private columnMask;
    private m;
    private q;
    private s;
    private p;
    private color;
    private slabHeat;
    private rampHeat;
    private debris;
    private lastUpdate;
    constructor(tower: Tower);
    private columnBase;
    private built;
    private lastStatus;
    /** Segments mid-fall: start time and a seed for the tumble. */
    private falling;
    static readonly FALL_MS = 1600;
    private setInstance;
    segment(id: number): Segment | undefined;
    /** status: 0 standing, 1 cracking, 2 gone, 3 haunted. columns: bitmask of intact columns. */
    setStatus(id: number, status: number, columns: number): void;
    private flush;
    /** Animate falling segments and their debris; the crack glow pulses in the shader. */
    update(time: number): void;
}
//# sourceMappingURL=tower.d.ts.map