/**
 * Gamepad reader, ported from Banana Shipment's `gamepad.ts` and trimmed to SHEARLINE's verbs.
 *
 * A READER, not a controller: `pollPad()` returns what the sticks and buttons are doing now and
 * `InputState` decides what that means. Two lessons carried over:
 * - a stick is an angular VELOCITY, so look rates are per second and the caller multiplies by
 *   dt (a mouse is a displacement and is consumed raw);
 * - the deadzone is radial (a disc, rescaled), never per axis, so a gentle diagonal does not snap
 *   to a cardinal direction.
 * Triggers get release hysteresis so a resting finger cannot chatter, and the look magnitude is
 * squared so fine aim lives in the first part of the travel without lowering the top rate.
 */
export interface PadSnapshot {
    active: boolean;
    /** Look rates in radians per second at the current deflection. */
    lookX: number;
    lookY: number;
    moveX: number;
    moveZ: number;
    fire: boolean;
    line: boolean;
    jump: boolean;
    saw: boolean;
    /** Edge-triggered this poll. */
    loot: boolean;
    bid: boolean;
    pod: boolean;
    haunt: boolean;
    menu: boolean;
}
export declare function padConnected(): boolean;
export declare function pollPad(sensitivity: number, focused: boolean): PadSnapshot;
export declare function resetPadEdges(): void;
export declare function jolt(strength: number, ms?: number): void;
//# sourceMappingURL=gamepad.d.ts.map