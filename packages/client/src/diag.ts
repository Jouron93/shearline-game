/**
 * Diagnostics: percentile samplers for frame time, draw CPU time, RTT, state-patch gaps and
 * eye corrections, plus time to first frame and the GPU string. `?diag=1` draws the overlay;
 * `window.__skyhook.diag.report()` returns the JSON. Every perf or netcode claim cites this.
 */
export class Sampler {
  private v: number[] = [];
  total = 0;
  constructor(private cap = 240) {}
  add(x: number): void {
    this.v.push(x);
    this.total++;
    if (this.v.length > this.cap) this.v.shift();
  }
  report(): { samples: number; total: number; p50: number | null; p95: number | null; p99: number | null; max: number | null } {
    const t = [...this.v].sort((a, b) => a - b);
    const q = (p: number) => (t.length ? t[Math.min(t.length - 1, Math.floor((t.length - 1) * p))]! : null);
    return { samples: t.length, total: this.total, p50: q(0.5), p95: q(0.95), p99: q(0.99), max: t.at(-1) ?? null };
  }
}

const fmt = (x: number | null, d = 1) => (x === null ? "-" : x.toFixed(d));

export class Diag {
  frameMs = new Sampler();
  drawMs = new Sampler();
  rttMs = new Sampler(60);
  snapGapMs = new Sampler();
  /** Metres the eye moved beyond what velocity explains: reconciliation snaps and collisions. */
  correctionM = new Sampler();
  firstFrameAt = 0;
  readonly started = performance.now();
  private lastSnap = 0;
  private lastDraw = 0;
  private el: HTMLDivElement | null = null;

  constructor(private context: () => Record<string, unknown>, overlay: boolean) {
    if (overlay) {
      this.el = document.createElement("div");
      this.el.id = "diag";
      document.body.appendChild(this.el);
    }
  }

  snapshot(now: number): void {
    if (this.lastSnap) this.snapGapMs.add(now - this.lastSnap);
    this.lastSnap = now;
  }

  report(): Record<string, unknown> {
    return {
      version: 1,
      durationSeconds: (performance.now() - this.started) / 1000,
      readyAtPageMs: this.firstFrameAt,
      context: this.context(),
      frameMs: this.frameMs.report(),
      drawCpuMs: this.drawMs.report(),
      rttMs: this.rttMs.report(),
      snapshotGapMs: this.snapGapMs.report(),
      correctionMeters: this.correctionM.report(),
      interpretation: "RTT includes browser and server scheduling. Snapshot gaps are state-patch delivery gaps at the client, not server tick jitter. Correction metres are eye moves beyond velocity: reconciliation snaps, landings, walls.",
    };
  }

  tick(now: number): void {
    if (!this.el || now - this.lastDraw < 250) return;
    this.lastDraw = now;
    const f = this.frameMs.report();
    const d = this.drawMs.report();
    const r = this.rttMs.report();
    const g = this.snapGapMs.report();
    const c = this.correctionM.report();
    const fps = f.p50 ? 1000 / f.p50 : 0;
    this.el.textContent = [
      `fps ${fps.toFixed(0)}  frame p50 ${fmt(f.p50)} p99 ${fmt(f.p99)} ms`,
      `draw p50 ${fmt(d.p50, 2)} p99 ${fmt(d.p99, 2)} ms`,
      `rtt p50 ${fmt(r.p50, 0)} p99 ${fmt(r.p99, 0)} ms`,
      `snap gap p50 ${fmt(g.p50, 0)} p99 ${fmt(g.p99, 0)} ms`,
      `eye jump p99 ${fmt(c.p99, 2)} max ${fmt(c.max, 2)} m`,
      `first frame ${this.firstFrameAt.toFixed(0)} ms`,
      String(this.context().gpu ?? ""),
    ].join("\n");
  }
}
