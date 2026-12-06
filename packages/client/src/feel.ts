/**
 * Game feel: trauma-based screen shake, a one-frame damage flash, and a short hitstop on your own
 * kills. Trauma decays linearly (1.4/s) and the shake is trauma², so small hits barely register and
 * a shear under your feet throws the camera. All of it is zero under prefers-reduced-motion.
 */
export class Feel {
  private trauma = 0;
  private seed = Math.random() * 1000;
  private flashEl: HTMLDivElement;
  private flashUntil = 0;
  private stopUntil = 0;
  /** Set from settings; starts as the inverse of prefers-reduced-motion. */
  reduced: boolean;

  constructor() {
    this.reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.flashEl = document.createElement("div");
    this.flashEl.style.cssText = "position:fixed;inset:0;background:#fff;opacity:0;pointer-events:none;z-index:9;transition:none";
    document.body.appendChild(this.flashEl);
  }

  /** Add trauma in [0, 1]; clamps at 1. */
  add(amount: number): void {
    if (this.reduced) return;
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** White flash for one frame (about 16 ms); damage taken. */
  flash(): void {
    if (this.reduced) return;
    this.flashUntil = performance.now() + 16;
    this.flashEl.style.opacity = "0.55";
  }

  /** Freeze the local prediction clock for `ms`; the camera and HUD keep running. */
  hitstop(ms: number): void {
    if (this.reduced) return;
    this.stopUntil = performance.now() + ms;
  }

  get stopped(): boolean {
    return performance.now() < this.stopUntil;
  }

  /** Camera offset for this frame, in metres; call once per frame. */
  offset(dt: number, now: number): { x: number; y: number; z: number } {
    if (now >= this.flashUntil && this.flashEl.style.opacity !== "0") this.flashEl.style.opacity = "0";
    if (this.trauma <= 0) return { x: 0, y: 0, z: 0 };
    this.trauma = Math.max(0, this.trauma - 1.4 * dt);
    const s = this.trauma * this.trauma * 0.55;
    const t = now * 0.03 + this.seed;
    // Cheap per-axis noise: sums of incommensurate sines, deterministic in time.
    const n = (k: number) => Math.sin(t * (1.3 + k)) * 0.6 + Math.sin(t * (2.9 + k * 0.7)) * 0.4;
    return { x: n(0) * s, y: n(1) * s, z: n(2) * s };
  }
}
