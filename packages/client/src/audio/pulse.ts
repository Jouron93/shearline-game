import { beatGrid, nextBeat } from "@shearline/shared";

/**
 * The Pulse: the match's beat, synthesised in the browser from the same beat grid the server
 * quantises collapse to. A look-ahead scheduler (MDN pattern) queues each hit against the
 * AudioContext clock, so main-thread hitches never move the beat. Oscillators and gain envelopes
 * only — nothing to download, nothing to license.
 */
export type Pos = [number, number, number];

export class Pulse {
  private ctx: AudioContext | null = null;
  /** Where the ears are (the camera), for the distance lowpass on positional one-shots. */
  private ear: Pos = [0, 0, 0];
  private master: GainNode | null = null;
  /** Beat (kick, hat) and one-shot effects go through their own gains under the master. */
  private beat: GainNode | null = null;
  private fx: GainNode | null = null;
  private level = 0.5;
  private noise: AudioBuffer | null = null;
  private brown: AudioBuffer | null = null;
  private ambience: { gain: GainNode; gust: GainNode } | null = null;
  private lastDuck = 0;
  private lastShot = 0;
  /** Recorded one-shots (Kenney, CC0, public/audio/kenney): a family is a few takes, picked at random. */
  private samples = new Map<string, AudioBuffer[]>();
  private readonly beats = beatGrid();
  private nextIndex = 0;
  /** Match time `matchT` corresponds to context time `matchAt`. */
  private matchT = 0;
  private matchAt = 0;
  private synced = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** 0 = the front is far below, 1 = it is at your feet. Drives the hat and the kick's weight. */
  intensity = 0;
  private playing = false;

  constructor() {
    try {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0;
      // A soft limiter on the way out: no clipping when a shear, a shot and the kick land together.
      const limiter = this.ctx.createDynamicsCompressor();
      limiter.threshold.value = -3;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.001;
      limiter.release.value = 0.12;
      this.master.connect(limiter).connect(this.ctx.destination);
      this.beat = this.ctx.createGain();
      this.fx = this.ctx.createGain();
      this.beat.connect(this.master);
      this.fx.connect(this.master);
      // Four seconds of white and of brown noise; every source starts at a random offset so no
      // two shots, steps or shears share a waveform.
      const n = this.ctx.sampleRate * 4;
      this.noise = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      this.brown = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
      const b = this.brown.getChannelData(0);
      let y = 0;
      let peak = 0;
      for (let i = 0; i < n; i++) {
        y = (y + 0.02 * (Math.random() * 2 - 1)) * 0.998;
        b[i] = y;
        peak = Math.max(peak, Math.abs(y));
      }
      for (let i = 0; i < n; i++) b[i] = (b[i] ?? 0) / (peak || 1);
      this.timer = setInterval(() => this.schedule(), 25);
      void this.loadSamples();
    } catch {
      this.ctx = null;
    }
  }

  private async loadSamples(): Promise<void> {
    if (!this.ctx) return;
    const families: Record<string, string[]> = {
      step: ["footstep_concrete_000", "footstep_concrete_001", "footstep_concrete_002", "footstep_concrete_003", "footstep_concrete_004"],
      metalL: ["impactMetal_light_000", "impactMetal_light_001", "impactMetal_light_002"],
      metalM: ["impactMetal_medium_000", "impactMetal_medium_001"],
      metalH: ["impactMetal_heavy_000", "impactMetal_heavy_001"],
      genericL: ["impactGeneric_light_000", "impactGeneric_light_001", "impactGeneric_light_002"],
      punchM: ["impactPunch_medium_000", "impactPunch_medium_001"],
      punchH: ["impactPunch_heavy_000"],
      plateH: ["impactPlate_heavy_000", "impactPlate_heavy_001"],
      softH: ["impactSoft_heavy_000", "impactSoft_heavy_001"],
      laser: ["scifi_laserLarge_000", "scifi_laserLarge_001", "scifi_laserLarge_002", "scifi_laserLarge_003", "scifi_laserLarge_004"],
      laserS: ["scifi_laserSmall_000", "scifi_laserSmall_001", "scifi_laserSmall_002"],
      crunch: ["scifi_explosionCrunch_000", "scifi_explosionCrunch_001", "scifi_explosionCrunch_002"],
      lowBoom: ["scifi_lowFrequency_explosion_000", "scifi_lowFrequency_explosion_001"],
      force: ["scifi_forceField_000", "scifi_forceField_001", "scifi_forceField_002", "scifi_forceField_003"],
    };
    const ctx = this.ctx;
    await Promise.all(
      Object.entries(families).map(async ([family, names]) => {
        const buffers: AudioBuffer[] = [];
        for (const name of names) {
          try {
            const res = await fetch(`/audio/kenney/${name}.ogg`);
            if (!res.ok) continue;
            buffers.push(await ctx.decodeAudioData(await res.arrayBuffer()));
          } catch {
            /* a missing take just narrows the family */
          }
        }
        if (buffers.length) this.samples.set(family, buffers);
      }),
    );
  }

  /** One recorded take from a family, pitch-varied a little, into the fx bus or a panner. Silent until loaded. */
  private sample(family: string, level: number, to: AudioNode | null = null, rate = 1, at = this.ctx?.currentTime ?? 0): void {
    const takes = this.samples.get(family);
    if (!this.ctx || !takes || !takes.length) return;
    const src = this.ctx.createBufferSource();
    src.buffer = takes[Math.floor(Math.random() * takes.length)]!;
    src.playbackRate.value = rate * (0.94 + Math.random() * 0.12);
    const g = this.ctx.createGain();
    g.gain.value = level;
    src.connect(g).connect(to ?? this.fx ?? this.master!);
    src.start(at);
  }

  /**
   * Where the ears are: the camera, every frame. Positional one-shots pan and fade against it.
   * AudioParam targets rather than setPosition, so a fast camera cut does not zip.
   */
  listen(x: number, y: number, z: number, fx: number, fy: number, fz: number): void {
    if (!this.ctx) return;
    this.ear = [x, y, z];
    const l = this.ctx.listener;
    const at = this.ctx.currentTime;
    if (l.positionX) {
      l.positionX.setTargetAtTime(x, at, 0.02);
      l.positionY.setTargetAtTime(y, at, 0.02);
      l.positionZ.setTargetAtTime(z, at, 0.02);
      l.forwardX.setTargetAtTime(fx, at, 0.02);
      l.forwardY.setTargetAtTime(fy, at, 0.02);
      l.forwardZ.setTargetAtTime(fz, at, 0.02);
      l.upX.setTargetAtTime(0, at, 0.02);
      l.upY.setTargetAtTime(1, at, 0.02);
      l.upZ.setTargetAtTime(0, at, 0.02);
    } else {
      // Older Safari: the deprecated setters are all it has.
      (l as unknown as { setPosition(x: number, y: number, z: number): void }).setPosition(x, y, z);
      (l as unknown as { setOrientation(...v: number[]): void }).setOrientation(fx, fy, fz, 0, 1, 0);
    }
  }

  /**
   * A destination for a one-shot: the fx bus, or a panner at a world position feeding it, with a
   * lowpass that closes with distance so timbre says how far while level says that something
   * moved. Footsteps use the flatter law (ref 8 m, rolloff 0.3, Banana Shipment's stepLaw):
   * a step is information, and under the shot's 1/r law it vanished by 20 m.
   */
  private out(pos?: Pos, flat = false): AudioNode | null {
    if (!this.ctx || !this.fx) return null;
    if (!pos) return this.fx;
    const d = Math.hypot(pos[0] - this.ear[0], pos[1] - this.ear[1], pos[2] - this.ear[2]);
    if (d > (flat ? 26 : 90)) return null;
    const p = new PannerNode(this.ctx, { panningModel: "equalpower", distanceModel: "inverse", refDistance: flat ? 8 : 4, rolloffFactor: flat ? 0.3 : 1, maxDistance: 120, positionX: pos[0], positionY: pos[1], positionZ: pos[2] });
    const lp = this.ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = Math.max(1200, 9000 - d * 180);
    p.connect(lp).connect(this.fx);
    return p;
  }

  /** A footstep: heel thud plus a scuff, pitch-varied. Remote steps are positional on the flat law. */
  step(pos?: Pos): void {
    if (!this.ctx || !this.playing) return;
    const to = this.out(pos, true);
    if (pos && !to) return;
    const v = 0.9 + Math.random() * 0.2;
    if (this.samples.has("step")) {
      this.sample("step", pos ? 0.5 : 0.22, to, v);
      this.blip("sine", 90 * v, 60, 0.05, pos ? 0.08 : 0.03, undefined, to);
      return;
    }
    this.blip("sine", 90 * v, 60, 0.05, pos ? 0.2 : 0.06, undefined, to);
    this.sweep(pos ? 0.1 : 0.035, 0.05, 1400 * v, 350, to);
    this.burst(pos ? 0.08 : 0.03, 0.02, 800 * v, 1, to);
  }

  /** Landing after a drop: a heavier thud, and a crack of grit when it was a long one. */
  land(pos?: Pos, hard = false): void {
    if (!this.ctx || !this.playing) return;
    const to = this.out(pos, true);
    if (pos && !to) return;
    this.blip("sine", 80, 36, 0.16, hard ? 0.4 : 0.22, undefined, to);
    this.sweep(hard ? 0.18 : 0.08, 0.1, 1800, 250, to);
    this.sample(hard ? "plateH" : "softH", hard ? 0.5 : 0.3, to, hard ? 0.85 : 1);
  }

  /** A stream of the mix, for clip recording. */
  captureStream(): MediaStream | null {
    if (!this.ctx || !this.master) return null;
    this.dest ??= this.ctx.createMediaStreamDestination();
    if (!this.destConnected) {
      this.master.connect(this.dest);
      this.destConnected = true;
    }
    return this.dest.stream;
  }
  private dest: MediaStreamAudioDestinationNode | null = null;
  private destConnected = false;

  /** Volumes from settings, 0–1 each. */
  setVolumes(master: number, beat: number, fx: number): void {
    this.level = master * 0.6;
    this.beatLevel = beat;
    if (this.beat) this.beat.gain.value = beat;
    if (this.fx) this.fx.gain.value = fx;
    if (this.master && this.playing) this.master.gain.value = this.level;
  }

  /** Browsers start contexts suspended until a gesture; call from any key or pointer handler. */
  resume(): void {
    if (this.ctx && this.ctx.state === "suspended") void this.ctx.resume();
  }

  /** Called every frame with the server clock and whether the match is live. */
  sync(t: number, live: boolean): void {
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    const predicted = this.matchT + (now - this.matchAt);
    if (!this.synced || Math.abs(predicted - t) > 0.15) {
      this.matchT = t;
      this.matchAt = now;
      this.synced = true;
      this.nextIndex = this.beats.indexOf(nextBeat(this.beats, t));
      if (this.nextIndex < 0) this.nextIndex = this.beats.length;
    }
    if (live !== this.playing) {
      this.playing = live;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(this.master.gain.value, now);
      this.master.gain.linearRampToValueAtTime(live ? this.level : 0, now + 0.4);
      if (live) this.startAmbience();
    }
  }

  private schedule(): void {
    if (!this.ctx || !this.synced || !this.playing) return;
    const horizon = this.ctx.currentTime + 0.1;
    while (this.nextIndex < this.beats.length) {
      const beat = this.beats[this.nextIndex]!;
      const at = this.matchAt + (beat - this.matchT);
      if (at > horizon) break;
      this.nextIndex++;
      if (at < this.ctx.currentTime - 0.05) continue; // already past (after a resync)
      if (beat < 45) continue; // the first 45 s are wind and the pad: nothing has fallen yet
      const bar = this.nextIndex % 4;
      if (this.intensity > 0.3 || bar === 1 || bar === 3) this.kick(Math.max(at, this.ctx.currentTime), 0.35 + this.intensity * 0.35);
      if (this.intensity > 0.6) {
        const next = this.beats[this.nextIndex];
        if (next !== undefined) this.hat(Math.max(at + (next - beat) / 2, this.ctx.currentTime), 0.03 + this.intensity * 0.04);
      }
    }
  }

  private kick(at: number, weight: number): void {
    if (!this.ctx || !this.master) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(110, at);
    osc.frequency.exponentialRampToValueAtTime(38, at + 0.1);
    g.gain.setValueAtTime(weight, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.32);
    osc.connect(g).connect(this.beat ?? this.master);
    osc.start(at);
    osc.stop(at + 0.3);
  }

  private hat(at: number, level: number): void {
    if (!this.ctx || !this.master || !this.noise) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 4200;
    bp.Q.value = 0.9;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(level, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.05);
    src.connect(bp).connect(g).connect(this.beat ?? this.master);
    src.start(at, Math.random() * 3);
    src.stop(at + 0.06);
  }

  /** A segment let go: a sub drop under everything. */
  shear(pos?: Pos): void {
    if (!this.ctx || !this.master || !this.playing) return;
    this.duck(0.35);
    const to = this.out(pos);
    if (pos && !to) return;
    const at = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(60, at);
    osc.frequency.exponentialRampToValueAtTime(28, at + 0.6);
    g.gain.setValueAtTime(0.8, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.9);
    osc.connect(g).connect(to ?? this.fx ?? this.master);
    this.sweep(0.45, 1.3, 700, 70, to, at);
    osc.start(at);
    osc.stop(at + 1);
  }

  /** A segment started cracking: a short rising tick, the warning you hear before you look. */
  crack(pos?: Pos): void {
    if (!this.ctx || !this.master || !this.playing) return;
    const to = this.out(pos);
    if (pos && !to) return;
    const at = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(70, at);
    osc.frequency.exponentialRampToValueAtTime(42, at + 0.35);
    g.gain.setValueAtTime(0.22, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.4);
    osc.connect(g).connect(to ?? this.fx ?? this.master);
    osc.start(at);
    osc.stop(at + 0.42);
    // Grit shifting in the slab: filtered noise sliding down, the sound of something giving.
    this.sweep(0.18, 0.45, 1100, 180, to, at);
  }

  // ---- one-shot effects, all synthesised ------------------------------------------------

  /** Sidechain by hand: the beat dips under an important one-shot and comes back in 300 ms. */
  private duck(depth = 0.63): void {
    if (!this.ctx || !this.beat) return;
    const at = this.ctx.currentTime;
    if (at - this.lastDuck < 0.15) return;
    this.lastDuck = at;
    const g = this.beat.gain;
    const base = this.beatLevel;
    g.cancelScheduledValues(at);
    g.setValueAtTime(base * depth, at);
    g.linearRampToValueAtTime(base, at + 0.3);
  }
  private beatLevel = 1;

  private blip(type: OscillatorType, f0: number, f1: number, dur: number, level: number, at = this.ctx?.currentTime ?? 0, to: AudioNode | null = null): void {
    if (!this.ctx || !this.master) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, at);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), at + dur);
    g.gain.setValueAtTime(level, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + dur);
    osc.connect(g).connect(to ?? this.fx ?? this.master);
    osc.start(at);
    osc.stop(at + dur + 0.02);
  }

  /**
   * Noise through a lowpass that slides from f0 to f1 over the envelope: the body of a gunshot,
   * a landing, grit in a cracking slab. Nothing here rings like an oscillator tone.
   */
  private sweep(level: number, dur: number, f0: number, f1: number, to: AudioNode | null = null, at = this.ctx?.currentTime ?? 0): void {
    if (!this.ctx || !this.master || !this.noise) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const lp = this.ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.Q.value = 0.7;
    lp.frequency.setValueAtTime(f0, at);
    lp.frequency.exponentialRampToValueAtTime(Math.max(40, f1), at + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(level, at + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, at + dur);
    src.connect(lp).connect(g).connect(to ?? this.fx ?? this.master);
    src.start(at, Math.random() * 3);
    src.stop(at + dur + 0.03);
  }

  private burst(level: number, dur: number, freq: number, q = 0.8, to: AudioNode | null = null): void {
    if (!this.ctx || !this.master || !this.noise) return;
    const at = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = freq;
    bp.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(level, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + dur);
    src.connect(bp).connect(g).connect(to ?? this.fx ?? this.master);
    src.start(at, Math.random() * 3);
    src.stop(at + dur + 0.02);
  }

  /**
   * A zero-attack click through a highpass: the "now" of a gunshot or a hit. The corner cycles
   * through three values so bursts of fire do not repeat one transient.
   */
  private click(level: number, to: AudioNode | null = null, at = this.ctx?.currentTime ?? 0): void {
    if (!this.ctx || !this.master || !this.noise) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const hp = this.ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = [2500, 3200, 4000][this.clickIdx++ % 3]!;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(level, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.012);
    src.connect(hp).connect(g).connect(to ?? this.fx ?? this.master);
    src.start(at, Math.random() * 3);
    src.stop(at + 0.02);
  }
  private clickIdx = 0;

  /** Your shot: a short noise crack with a low thump. Pitch varies ±10% against repetition fatigue. */
  shot(pos?: Pos): void {
    if (!this.ctx) return;
    const to = this.out(pos);
    if (pos && !to) return;
    const now = this.ctx.currentTime;
    if (!pos && now - this.lastShot > 0.15) this.duck(0.63);
    if (!pos) this.lastShot = now;
    const v = 0.92 + Math.random() * 0.16;
    const level = pos ? 0.7 : 1;
    this.sample("laser", 0.28 * level, to, pos ? 0.9 : 1.05);
    // Near and far are different sounds, not one sound turned down: a far shot loses its crack
    // and keeps a low, slow slap off the buildings (the two-sample rule from Kong of Duty).
    const dist = pos ? Math.hypot(pos[0] - this.ear[0], pos[1] - this.ear[1], pos[2] - this.ear[2]) : 0;
    if (dist > 28) {
      const far = Math.min(1, (dist - 28) / 60);
      this.sweep(0.5 * level, 0.22 + far * 0.2, 1400 * v, 120, to);
      this.blip("sine", 120 * v, 40, 0.14, 0.45 * level, undefined, to);
      this.sweep(0.22 * level, 0.9 + far * 0.6, 700, 70, to); // the slap off the far walls
      this.sweep(0.08 * level, 1.6, 400, 50, to);
      this.sample("lowBoom", 0.12 * level, to, 0.8);
      return;
    }
    this.click(0.9 * level, to);
    this.sweep(0.55 * level, 0.14, 5000 * v, 300, to);
    this.blip("sine", 180 * v, 50, 0.09, 0.5 * level, undefined, to);
    this.blip("triangle", 360 * v, 180, 0.03, 0.15 * level, undefined, to);
    this.sweep(0.16 * level, 0.45, 2500, 200, to); // the room
    this.sweep(0.07 * level, 0.9, 900, 90, to); // the tower hall
  }

  /** The Line catching: a rising whip. */
  whip(): void {
    this.sample("laserS", 0.22, null, 0.8);
    const v = 0.95 + Math.random() * 0.1;
    this.sweep(0.16, 0.18, 500 * v, 3800 * v);
    this.blip("sine", 220 * v, 90, 0.12, 0.08);
  }

  /** A crate opening: two-note chime, higher for a bigger find. */
  chime(value: number): void {
    if (!this.ctx) return;
    const base = value >= 70 ? 880 : 660;
    const at = this.ctx.currentTime;
    this.blip("sine", base, base, 0.25, 0.25, at);
    this.blip("sine", base * 1.5, base * 1.5, 0.35, 0.22, at + 0.09);
  }

  /** Taking damage: a dull thud under a tiny click. */
  hurt(): void {
    this.duck(0.5);
    this.sample("punchM", 0.5);
    this.blip("sine", 100, 44, 0.22, 0.4);
    this.sweep(0.2, 0.12, 1400, 200);
  }

  /** The saw biting a column: yours on the bus, someone else's from where the column is. */
  saw(pos?: Pos): void {
    const to = this.out(pos);
    if (pos && !to) return;
    this.grind(0.28, 0.32, to);
    this.blip("sine", 62, 55, 0.3, 0.1, undefined, to);
  }

  private grind(level: number, dur: number, to: AudioNode | null): void {
    if (!this.ctx || !this.master || !this.noise) return;
    const at = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(1500, at);
    bp.frequency.exponentialRampToValueAtTime(900, at + dur);
    bp.Q.value = 3;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(level, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + dur);
    // Tremolo at 27 Hz: the teeth.
    const lfo = this.ctx.createOscillator();
    lfo.type = "square";
    lfo.frequency.value = 27;
    const depth = this.ctx.createGain();
    depth.gain.value = 0.45;
    lfo.connect(depth).connect(g.gain);
    src.connect(bp).connect(g).connect(to ?? this.fx ?? this.master);
    lfo.start(at);
    src.start(at, Math.random() * 3);
    lfo.stop(at + dur + 0.02);
    src.stop(at + dur + 0.02);
  }

  /** You hit someone: a dry tick, no pitch rise (that is loot's). */
  hit(): void {
    if (!this.ctx || !this.playing) return;
    this.burst(0.25, 0.015, 3000, 2);
    this.blip("sine", 1800, 1800, 0.04, 0.12);
    this.sample("metalL", 0.35, null, 1.1);
  }

  /** Your shot landed on a shield: the field takes it. */
  shieldHit(): void {
    if (!this.ctx || !this.playing) return;
    this.sample("force", 0.3, null, 1.3);
  }

  /** You killed someone: the hit, a low body and two ticks. */
  kill(): void {
    if (!this.ctx) return;
    const at = this.ctx.currentTime;
    this.click(0.6);
    this.blip("sine", 120, 60, 0.15, 0.4);
    this.sample("crunch", 0.4, null, 1.15);
    this.blip("sine", 1800, 1800, 0.05, 0.14, at + 0.02);
    this.blip("sine", 2400, 2400, 0.05, 0.12, at + 0.08);
  }

  /** Your death: the mix closes down, a slow heartbeat, then the beat stops. */
  death(): void {
    if (!this.ctx || !this.fx || !this.beat) return;
    const at = this.ctx.currentTime;
    this.blip("sine", 70, 35, 0.5, 0.5);
    this.sweep(0.3, 0.6, 1200, 120);
    this.sample("lowBoom", 0.55, null, 0.7);
    this.beat.gain.cancelScheduledValues(at);
    this.beat.gain.setValueAtTime(this.beat.gain.value, at);
    this.beat.gain.linearRampToValueAtTime(0, at + 1.5);
    for (let i = 0; i < 3; i++) this.blip("sine", 60, 45, 0.18, 0.35, at + 0.6 + i * 0.8);
  }

  /** Auction closed: two notes, then a low pulse. */
  auction(): void {
    if (!this.ctx) return;
    const at = this.ctx.currentTime;
    this.blip("sine", 440, 440, 0.2, 0.2, at);
    this.blip("sine", 660, 660, 0.3, 0.18, at + 0.14);
    this.blip("sine", 110, 110, 0.4, 0.3, at + 0.4);
  }

  /** Pods launch: a two-second rise with a fifth above it. */
  pod(): void {
    if (!this.ctx) return;
    const at = this.ctx.currentTime;
    this.sweep(0.35, 2.0, 150, 1200);
    this.blip("sine", 50, 90, 2.0, 0.4, at);
    this.blip("sine", 75, 135, 2.0, 0.14, at);
  }

  /**
   * The ambience bed: brown noise through two bandpasses with slow LFOs (wind through the
   * shaft), and a metal groan (two detuned saws through a swept bandpass). Both rise with
   * `intensity` so the tower sounds nearer to going as the front climbs.
   */
  private startAmbience(): void {
    if (!this.ctx || !this.master || !this.brown || this.ambience) return;
    const ctx = this.ctx;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(this.master);
    const gust = ctx.createGain();
    gust.gain.value = 1;
    gust.connect(gain);
    for (const [f, rate, depth] of [[300, 0.13, 120], [900, 0.21, 300]] as const) {
      const src = ctx.createBufferSource();
      src.buffer = this.brown;
      src.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = f;
      bp.Q.value = 1.5;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = rate;
      const amt = ctx.createGain();
      amt.gain.value = depth;
      lfo.connect(amt).connect(bp.frequency);
      const g = ctx.createGain();
      g.gain.value = 0.5;
      src.connect(bp).connect(g).connect(gust);
      lfo.start();
      src.start(0, Math.random() * 3);
    }
    // The groan.
    const groan = ctx.createGain();
    groan.gain.value = 0.08;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 400;
    bp.Q.value = 8;
    const sweepLfo = ctx.createOscillator();
    sweepLfo.frequency.value = 0.4;
    const sweepAmt = ctx.createGain();
    sweepAmt.gain.value = 150;
    sweepLfo.connect(sweepAmt).connect(bp.frequency);
    for (const f of [52, 52 * 1.007]) {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = f;
      osc.connect(bp);
      osc.start();
    }
    bp.connect(groan).connect(gust);
    sweepLfo.start();
    // Gusts: every 6–14 s the bed swells for two seconds.
    const swell = () => {
      if (!this.ctx || !this.ambience) return;
      const at = this.ctx.currentTime;
      gust.gain.cancelScheduledValues(at);
      gust.gain.setValueAtTime(gust.gain.value, at);
      gust.gain.linearRampToValueAtTime(2, at + 1.2);
      gust.gain.linearRampToValueAtTime(1, at + 3);
      setTimeout(swell, 6000 + Math.random() * 8000);
    };
    setTimeout(swell, 3000);
    this.ambience = { gain, gust };
  }

  /** Called every frame with the collapse intensity (0 far below … 1 at your feet) and height. */
  setAmbience(intensity: number, heightFraction: number): void {
    if (!this.ctx || !this.ambience || !this.playing) return;
    const target = this.level * (0.1 + heightFraction * 0.08 + intensity * 0.25);
    this.ambience.gain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.5);
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
    void this.ctx?.close();
  }
}
