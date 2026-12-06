/**
 * Game feel: trauma-based screen shake, a one-frame damage flash, and a short hitstop on your own
 * kills. Trauma decays linearly (1.4/s) and the shake is trauma², so small hits barely register and
 * a shear under your feet throws the camera. All of it is zero under prefers-reduced-motion.
 */
export declare class Feel {
    private trauma;
    private seed;
    private flashEl;
    private flashUntil;
    private stopUntil;
    /** Set from settings; starts as the inverse of prefers-reduced-motion. */
    reduced: boolean;
    constructor();
    /** Add trauma in [0, 1]; clamps at 1. */
    add(amount: number): void;
    /** White flash for one frame (about 16 ms); damage taken. */
    flash(): void;
    /** Freeze the local prediction clock for `ms`; the camera and HUD keep running. */
    hitstop(ms: number): void;
    get stopped(): boolean;
    /** Camera offset for this frame, in metres; call once per frame. */
    offset(dt: number, now: number): {
        x: number;
        y: number;
        z: number;
    };
}
//# sourceMappingURL=feel.d.ts.map