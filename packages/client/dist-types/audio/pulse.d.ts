/**
 * The Pulse: the match's beat, synthesised in the browser from the same beat grid the server
 * quantises collapse to. A look-ahead scheduler (MDN pattern) queues each hit against the
 * AudioContext clock, so main-thread hitches never move the beat. Oscillators and gain envelopes
 * only — nothing to download, nothing to license.
 */
export type Pos = [number, number, number];
export declare class Pulse {
    private ctx;
    /** Where the ears are (the camera), for the distance lowpass on positional one-shots. */
    private ear;
    private master;
    /** Beat (kick, hat) and one-shot effects go through their own gains under the master. */
    private beat;
    private fx;
    private level;
    private noise;
    private brown;
    private ambience;
    private lastDuck;
    private lastShot;
    /** Recorded one-shots (Kenney, CC0, public/audio/kenney): a family is a few takes, picked at random. */
    private samples;
    private readonly beats;
    private nextIndex;
    /** Match time `matchT` corresponds to context time `matchAt`. */
    private matchT;
    private matchAt;
    private synced;
    private timer;
    /** 0 = the front is far below, 1 = it is at your feet. Drives the hat and the kick's weight. */
    intensity: number;
    private playing;
    constructor();
    private loadSamples;
    /** One recorded take from a family, pitch-varied a little, into the fx bus or a panner. Silent until loaded. */
    private sample;
    /**
     * Where the ears are: the camera, every frame. Positional one-shots pan and fade against it.
     * AudioParam targets rather than setPosition, so a fast camera cut does not zip.
     */
    listen(x: number, y: number, z: number, fx: number, fy: number, fz: number): void;
    /**
     * A destination for a one-shot: the fx bus, or a panner at a world position feeding it, with a
     * lowpass that closes with distance so timbre says how far while level says that something
     * moved. Footsteps use the flatter law (ref 8 m, rolloff 0.3, Banana Shipment's stepLaw):
     * a step is information, and under the shot's 1/r law it vanished by 20 m.
     */
    private out;
    /** A footstep: heel thud plus a scuff, pitch-varied. Remote steps are positional on the flat law. */
    step(pos?: Pos): void;
    /** Landing after a drop: a heavier thud, and a crack of grit when it was a long one. */
    land(pos?: Pos, hard?: boolean): void;
    /** A stream of the mix, for clip recording. */
    captureStream(): MediaStream | null;
    private dest;
    private destConnected;
    /** Volumes from settings, 0–1 each. */
    setVolumes(master: number, beat: number, fx: number): void;
    /** Browsers start contexts suspended until a gesture; call from any key or pointer handler. */
    resume(): void;
    /** Called every frame with the server clock and whether the match is live. */
    sync(t: number, live: boolean): void;
    private schedule;
    private kick;
    private hat;
    /** A segment let go: a sub drop under everything. */
    shear(pos?: Pos): void;
    /** A segment started cracking: a short rising tick, the warning you hear before you look. */
    crack(pos?: Pos): void;
    /** Sidechain by hand: the beat dips under an important one-shot and comes back in 300 ms. */
    private duck;
    private beatLevel;
    private blip;
    /**
     * Noise through a lowpass that slides from f0 to f1 over the envelope: the body of a gunshot,
     * a landing, grit in a cracking slab. Nothing here rings like an oscillator tone.
     */
    private sweep;
    private burst;
    /**
     * A zero-attack click through a highpass: the "now" of a gunshot or a hit. The corner cycles
     * through three values so bursts of fire do not repeat one transient.
     */
    private click;
    private clickIdx;
    /** Your shot: a short noise crack with a low thump. Pitch varies ±10% against repetition fatigue. */
    shot(pos?: Pos): void;
    /** The Line catching: a rising whip. */
    whip(): void;
    /** A crate opening: two-note chime, higher for a bigger find. */
    chime(value: number): void;
    /** Taking damage: a dull thud under a tiny click. */
    hurt(): void;
    /** The saw biting a column: yours on the bus, someone else's from where the column is. */
    saw(pos?: Pos): void;
    private grind;
    /** You hit someone: a dry tick, no pitch rise (that is loot's). */
    hit(): void;
    /** Your shot landed on a shield: the field takes it. */
    shieldHit(): void;
    /** You killed someone: the hit, a low body and two ticks. */
    kill(): void;
    /** Your death: the mix closes down, a slow heartbeat, then the beat stops. */
    death(): void;
    /** Auction closed: two notes, then a low pulse. */
    auction(): void;
    /** Pods launch: a two-second rise with a fifth above it. */
    pod(): void;
    /**
     * The ambience bed: brown noise through two bandpasses with slow LFOs (wind through the
     * shaft), and a metal groan (two detuned saws through a swept bandpass). Both rise with
     * `intensity` so the tower sounds nearer to going as the front climbs.
     */
    private startAmbience;
    /** Called every frame with the collapse intensity (0 far below … 1 at your feet) and height. */
    setAmbience(intensity: number, heightFraction: number): void;
    dispose(): void;
}
//# sourceMappingURL=pulse.d.ts.map