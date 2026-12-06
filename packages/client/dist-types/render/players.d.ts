import * as THREE from "three/webgpu";
export declare class PlayerView {
    readonly group: THREE.Group<THREE.Object3DEventMap>;
    private body;
    private label;
    /** The suit material: tinted blue for you, bone for others, violet and translucent when dead. */
    private material;
    private self;
    /** Rigged model: one mixer, Idle and Walk blended by ground speed. */
    private mixer;
    private idle;
    private walk;
    private last;
    private speed;
    constructor(name: string, self: boolean);
    private adopt;
    private squash;
    private wasGrounded;
    private airFrom;
    set(x: number, y: number, z: number, yaw: number, alive: boolean, shear: boolean, grounded?: boolean, dt?: number): void;
    /** The anchor Line, drawn in world space from the chest to the anchor point. */
    setLine(scene: THREE.Scene, anchored: boolean, ax: number, ay: number, az: number): void;
    private line?;
    markSelf(): void;
}
/** Four pods on the roof corners, hatches toward the shaft. Built by assets/blender/pod.py. */
export declare function placePods(scene: THREE.Scene, spots: readonly {
    x: number;
    z: number;
}[], y: number): Promise<void>;
//# sourceMappingURL=players.d.ts.map