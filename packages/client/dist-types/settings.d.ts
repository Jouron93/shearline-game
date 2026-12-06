/**
 * Player settings: volumes, sensitivity, invert Y, screen shake, HUD scale. Saved in localStorage,
 * applied live through the callbacks the game registers. Esc toggles the panel.
 */
export interface Settings {
    master: number;
    pulse: number;
    sfx: number;
    sensitivity: number;
    invertY: boolean;
    shake: boolean;
    hudScale: number;
    /** Vertical field of view in degrees (74 ≈ the "90" of Apex at 16:9). */
    fov: number;
    /** Go fullscreen when play starts, so the keyboard lock can swallow browser shortcuts. */
    fullscreen: boolean;
    /** Chat & voice: off mutes duo voice and hides whispers (CrazyGames DisableChat honours this). */
    chat: boolean;
}
export declare class SettingsPanel {
    readonly value: Settings;
    private el;
    private listeners;
    constructor(hint?: string);
    private static load;
    get open(): boolean;
    toggleOpen(): void;
    /** Force a value from outside (a portal preference), saving and applying it. */
    force<K extends keyof Settings>(key: K, value: Settings[K]): void;
    onChange(fn: (s: Settings) => void): void;
    private emit;
    private save;
    private slider;
    private toggle;
}
//# sourceMappingURL=settings.d.ts.map