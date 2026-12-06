/**
 * Keyboard + pointer-lock mouse, touch (a floating left stick for movement, the right half of
 * the screen for look, a right-thumb button cluster), or a gamepad polled once per frame.
 * Yaw/pitch accumulate; actions are edge-triggered per step.
 */
export declare class InputState {
    private canvas;
    keys: Set<string>;
    yaw: number;
    pitch: number;
    private mouseFire;
    private mouseLine;
    private padFire;
    private padLine;
    /** Left mouse or right trigger: hold to fire. */
    get firing(): boolean;
    /** Right mouse or left trigger: hold to fire and keep the anchor Line. */
    get lining(): boolean;
    readonly touch: boolean;
    /** A gamepad moved in the last 3 s: it owns movement and counts as captured input. */
    pad: boolean;
    /** Look multipliers from settings; invertY flips pitch. */
    sensitivity: number;
    invertY: boolean;
    private pressedOnce;
    private stick;
    private padHeld;
    /** Aim-assist friction for the pad: 1 = none, 0.55 = crosshair over a target. Set per frame by main. */
    assist: number;
    /**
     * Poll the gamepad: sticks integrate against dt (a stick is a rate), face buttons map onto the
     * same key codes the keyboard uses so the rest of the game needs no second path.
     */
    poll(dt: number): void;
    constructor(canvas: HTMLCanvasElement);
    private setupTouch;
    get locked(): boolean;
    /** True once per key press. */
    once(code: string): boolean;
    move(): {
        x: number;
        z: number;
    };
}
//# sourceMappingURL=input.d.ts.map