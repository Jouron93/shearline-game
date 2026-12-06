/**
 * Diagnostics: percentile samplers for frame time, draw CPU time, RTT, state-patch gaps and
 * eye corrections, plus time to first frame and the GPU string. `?diag=1` draws the overlay;
 * `window.__skyhook.diag.report()` returns the JSON. Every perf or netcode claim cites this.
 */
export declare class Sampler {
    private cap;
    private v;
    total: number;
    constructor(cap?: number);
    add(x: number): void;
    report(): {
        samples: number;
        total: number;
        p50: number | null;
        p95: number | null;
        p99: number | null;
        max: number | null;
    };
}
export declare class Diag {
    private context;
    frameMs: Sampler;
    drawMs: Sampler;
    rttMs: Sampler;
    snapGapMs: Sampler;
    /** Metres the eye moved beyond what velocity explains: reconciliation snaps and collisions. */
    correctionM: Sampler;
    firstFrameAt: number;
    readonly started: number;
    private lastSnap;
    private lastDraw;
    private el;
    constructor(context: () => Record<string, unknown>, overlay: boolean);
    snapshot(now: number): void;
    report(): Record<string, unknown>;
    tick(now: number): void;
}
//# sourceMappingURL=diag.d.ts.map