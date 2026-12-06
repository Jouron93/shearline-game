import * as THREE from "three/webgpu";
/**
 * Other players in SKYHOOK: Quaternius soldiers (CC0) in public/models/raiders. The Soldier has
 * a full shooter clip set (gun idle, run in four directions, run-and-shoot, hit, death); the
 * Soldier/BlueSoldier Male/Female have the simpler set. A figure is a SkeletonUtils clone with
 * its own mixer; clips are chosen by role from the model's map so the two rigs share one view.
 */
interface ClipMap {
    idle: string;
    run: string;
    runL?: string;
    runR?: string;
    runB?: string;
    air: string;
    death: string;
    hit: string;
    shoot?: string;
}
declare const MODELS: {
    Soldier: {
        file: string;
        scale: number;
        faceOffset: number;
        clips: {
            idle: string;
            run: string;
            runL: string;
            runR: string;
            runB: string;
            air: string;
            death: string;
            hit: string;
            shoot: string;
        };
    };
    Soldier_Male: {
        file: string;
        scale: number;
        faceOffset: number;
        clips: ClipMap;
    };
    Soldier_Female: {
        file: string;
        scale: number;
        faceOffset: number;
        clips: ClipMap;
    };
    BlueSoldier_Male: {
        file: string;
        scale: number;
        faceOffset: number;
        clips: ClipMap;
    };
    BlueSoldier_Female: {
        file: string;
        scale: number;
        faceOffset: number;
        clips: ClipMap;
    };
};
type Character = keyof typeof MODELS;
export declare function characterFor(name: string): Character;
export declare class RaiderView {
    readonly group: THREE.Group<THREE.Object3DEventMap>;
    private model;
    private mixer;
    private actions;
    private current;
    private label;
    private last;
    private speed;
    private shield;
    private wasAlive;
    private diedAt;
    private materials;
    private spec;
    private vel;
    constructor(name: string);
    private play;
    set(x: number, y: number, z: number, yaw: number, alive: boolean, grounded: boolean, anchored: boolean, shield: number, dt: number): void;
    /** Body opacity: 1 is the opaque material; below 1 (the death fade only) it blends. */
    private setFade;
    /** True while every body material is opaque (for probes and tests). */
    get opaque(): boolean;
    /** A hit on the shield: flash the shell. */
    shieldHit(): void;
    dispose(scene: THREE.Scene): void;
}
export {};
//# sourceMappingURL=raiders.d.ts.map