import * as THREE from "three/webgpu";
import type { PlayerView } from "./render/players.js";
/**
 * Clips: a 12 s ring buffer of everyone's poses during play; on your death the last six seconds
 * replay from an orbiting camera and are recorded (canvas.captureStream + MediaRecorder, with the
 * Pulse mixed in) into a clip you can share or save. Encoding only happens during the replay.
 */
export interface Pose {
    x: number;
    y: number;
    z: number;
    yaw: number;
    alive: boolean;
    shear: boolean;
}
export interface Frame {
    t: number;
    poses: Map<string, Pose>;
}
export declare class ClipBuffer {
    private readonly seconds;
    private readonly hz;
    private frames;
    private last;
    constructor(seconds?: number, hz?: number);
    push(now: number, poses: Map<string, Pose>): void;
    /** The last `seconds` of frames, oldest first. */
    tail(seconds: number): Frame[];
}
export interface ReplayDeps {
    canvas: HTMLCanvasElement;
    camera: THREE.PerspectiveCamera;
    views: Map<string, PlayerView>;
    render: () => void;
    audio?: MediaStream | null;
}
export declare class Clips {
    private deps;
    lastClip: Blob | null;
    replaying: boolean;
    constructor(deps: ReplayDeps);
    static mime(): string | null;
    /**
     * Replay the frames around `subject` from an orbiting camera at real speed while recording.
     * Resolves with the clip (or null when recording is unsupported). The caller must not touch the
     * views or the camera until it resolves.
     */
    replay(frames: Frame[], subject: string): Promise<Blob | null>;
    /** Share through the OS sheet when a file can be shared, else save it. */
    share(name?: string): Promise<"shared" | "saved" | "none">;
}
//# sourceMappingURL=clips.d.ts.map