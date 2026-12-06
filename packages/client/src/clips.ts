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

export class ClipBuffer {
  private frames: Frame[] = [];
  private last = 0;

  constructor(private readonly seconds = 12, private readonly hz = 10) {}

  push(now: number, poses: Map<string, Pose>): void {
    if (now - this.last < 1000 / this.hz) return;
    this.last = now;
    this.frames.push({ t: now, poses });
    const cutoff = now - this.seconds * 1000;
    while (this.frames.length > 0 && this.frames[0]!.t < cutoff) this.frames.shift();
  }

  /** The last `seconds` of frames, oldest first. */
  tail(seconds: number): Frame[] {
    if (this.frames.length === 0) return [];
    const from = this.frames[this.frames.length - 1]!.t - seconds * 1000;
    return this.frames.filter((f) => f.t >= from);
  }
}

export interface ReplayDeps {
  canvas: HTMLCanvasElement;
  camera: THREE.PerspectiveCamera;
  views: Map<string, PlayerView>;
  render: () => void;
  audio?: MediaStream | null;
}

export class Clips {
  lastClip: Blob | null = null;
  replaying = false;

  constructor(private deps: ReplayDeps) {}

  static mime(): string | null {
    if (typeof MediaRecorder === "undefined") return null;
    for (const m of ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]) {
      if (MediaRecorder.isTypeSupported(m)) return m;
    }
    return null;
  }

  /**
   * Replay the frames around `subject` from an orbiting camera at real speed while recording.
   * Resolves with the clip (or null when recording is unsupported). The caller must not touch the
   * views or the camera until it resolves.
   */
  async replay(frames: Frame[], subject: string): Promise<Blob | null> {
    if (frames.length < 2 || this.replaying) return null;
    this.replaying = true;
    const { canvas, camera, views, render } = this.deps;
    const mime = Clips.mime();
    const chunks: Blob[] = [];
    let recorder: MediaRecorder | null = null;
    try {
      if (mime) {
        const stream = canvas.captureStream(30);
        for (const t of this.deps.audio?.getAudioTracks() ?? []) stream.addTrack(t);
        recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4_000_000 });
        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) chunks.push(e.data);
        };
        recorder.start(250);
      }
      const t0 = frames[0]!.t;
      const span = frames[frames.length - 1]!.t - t0;
      const start = performance.now();
      const tmp = new THREE.Vector3();
      await new Promise<void>((resolve) => {
        const step = () => {
          const elapsed = performance.now() - start;
          const t = t0 + Math.min(span, elapsed);
          // Nearest two frames, linear blend.
          let i = 0;
          while (i < frames.length - 2 && frames[i + 1]!.t <= t) i++;
          const a = frames[i]!;
          const b = frames[Math.min(i + 1, frames.length - 1)]!;
          const u = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 0;
          let me: Pose | undefined;
          for (const [id, view] of views) {
            const pa = a.poses.get(id);
            const pb = b.poses.get(id) ?? pa;
            if (!pa || !pb) {
              view.group.visible = false;
              continue;
            }
            const x = pa.x + (pb.x - pa.x) * u;
            const y = pa.y + (pb.y - pa.y) * u;
            const z = pa.z + (pb.z - pa.z) * u;
            view.set(x, y, z, pb.yaw, pa.alive, pa.shear);
            if (id === subject) me = { ...pb, x, y, z };
          }
          if (me) {
            const ang = elapsed / 2600;
            tmp.set(me.x + Math.cos(ang) * 5.5, me.y + 2.4, me.z + Math.sin(ang) * 5.5);
            camera.position.lerp(tmp, 0.2);
            camera.lookAt(me.x, me.y + 1.2, me.z);
          }
          render();
          if (elapsed < span) requestAnimationFrame(step);
          else resolve();
        };
        requestAnimationFrame(step);
      });
      if (recorder) {
        // iOS Safari sometimes never fires onstop: ask for the data, then give up after 2 s and
        // use whatever chunks arrived.
        const done = new Promise<void>((resolve) => {
          recorder!.onstop = () => resolve();
          setTimeout(resolve, 2000);
        });
        try {
          recorder.requestData();
        } catch {
          /* inactive recorder */
        }
        recorder.stop();
        await done;
        this.lastClip = new Blob(chunks, { type: mime ?? "video/webm" });
        return this.lastClip;
      }
      return null;
    } catch (err) {
      console.warn(`[clips] ${(err as Error).message}`);
      return null;
    } finally {
      this.replaying = false;
    }
  }

  /** Share through the OS sheet when a file can be shared, else save it. */
  async share(name = "shearline-clip"): Promise<"shared" | "saved" | "none"> {
    const clip = this.lastClip;
    if (!clip) return "none";
    const ext = clip.type.includes("mp4") ? "mp4" : "webm";
    const file = new File([clip], `${name}.${ext}`, { type: clip.type });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ files: [file], title: "SHEARLINE" });
        return "shared";
      } catch {
        /* cancelled: fall through to save */
      }
    }
    const url = URL.createObjectURL(clip);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return "saved";
  }
}
