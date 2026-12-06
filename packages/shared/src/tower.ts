import { Rng, hashSeed } from "./rng.js";
import {
  FLOORS,
  ROOF,
  RING,
  SEGMENTS_PER_FLOOR,
  SEGMENT_SIZE,
  FLOOR_HEIGHT,
  MATCH_SECONDS,
  PODS_LAUNCH_SECONDS,
} from "./constants.js";

export type Dir = "px" | "nx" | "pz" | "nz";

export interface Segment {
  /** Stable id: floor * 8 + ring index. */
  id: number;
  floor: number;
  ring: number;
  col: number;
  row: number;
  /** Segment is open floor, a ramp rising toward `rampDir`, a void above a ramp, or a vault. */
  kind: "floor" | "ramp" | "void" | "vault";
  rampDir?: Dir;
  /** Seconds into the match when this segment shears in the default (seeded) order. */
  collapseAt: number;
  /** Segment removed by a previous match (Tower Lifetime). */
  pregone: boolean;
}

export interface Tower {
  seed: number;
  segments: Segment[]; // length FLOORS * 8, index = id
  /** Default shear order per floor, as segment ids, earliest first. */
  shearOrder: number[][];
  /** [start, end] seconds of each floor's collapse window. */
  windows: [number, number][];
  /** The Pulse: beat times in match seconds. Every scheduled shear lands on one. */
  beats: number[];
}

export const BPM_START = 90;
export const BPM_END = 150;

/** Tempo rises linearly through the round. */
export function bpmAt(t: number): number {
  const u = Math.max(0, Math.min(1, t / MATCH_SECONDS));
  return BPM_START + (BPM_END - BPM_START) * u;
}

/** Beat grid for the whole match from the tempo curve. Deterministic. */
export function beatGrid(): number[] {
  const beats: number[] = [];
  let t = 0;
  while (t <= MATCH_SECONDS) {
    beats.push(Number(t.toFixed(4)));
    t += 60 / bpmAt(t);
  }
  return beats;
}

/** First beat at or after `t`. */
export function nextBeat(beats: readonly number[], t: number): number {
  let lo = 0;
  let hi = beats.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (beats[mid]! < t) lo = mid + 1;
    else hi = mid;
  }
  return beats[lo] ?? t;
}

/** Collapse windows: the front rises from floor 0; the roof goes with the pods. */
export function floorWindows(): [number, number][] {
  // One rule a player can hold in their head: the bottom floor starts falling at 1:00, one floor
  // every 30 s after that, and the last floor under the roof is gone at 5:00 when seats lock.
  const w: [number, number][] = Array.from({ length: FLOORS - 1 }, (_, f) => [60 + 30 * f, 90 + 30 * f] as [number, number]);
  w.push([PODS_LAUNCH_SECONDS, MATCH_SECONDS]);
  if (w.length !== FLOORS) throw new Error("floorWindows must cover every floor");
  return w;
}

export function segmentId(floor: number, ring: number): number {
  return floor * SEGMENTS_PER_FLOOR + ring;
}

const DIRS: Record<Dir, [number, number]> = { px: [1, 0], nx: [-1, 0], pz: [0, 1], nz: [0, -1] };

export function dirVector(d: Dir): [number, number] {
  return DIRS[d];
}

function ringIndexOf(col: number, row: number): number {
  return RING.findIndex(([c, r]) => c === col && r === row);
}

/** Directions from a ring segment that land on another ring segment (never the shaft or outside). */
function rampDirsFrom(ring: number): Dir[] {
  const [c, r] = RING[ring]!;
  const out: Dir[] = [];
  for (const d of Object.keys(DIRS) as Dir[]) {
    const [dx, dz] = DIRS[d];
    if (ringIndexOf(c + dx, r + dz) >= 0) out.push(d);
  }
  return out;
}

/**
 * Build a tower from a seed. Deterministic. Ramps: two per floor below the roof, never in the
 * same ring slot as the floor below's ramps, and the slot above a ramp is a void (the ramp shaft).
 * Vaults: one per floor on floors 0–2. `pregone` marks segments a previous match destroyed.
 */
export function generateTower(seed: number | string, pregone: ReadonlySet<number> = new Set()): Tower {
  const rng = new Rng(typeof seed === "string" ? hashSeed(seed) : seed);
  const segments: Segment[] = [];
  const windows = floorWindows();

  for (let f = 0; f < FLOORS; f++) {
    for (let i = 0; i < SEGMENTS_PER_FLOOR; i++) {
      const [col, row] = RING[i]!;
      segments.push({ id: segmentId(f, i), floor: f, ring: i, col, row, kind: "floor", collapseAt: 0, pregone: false });
    }
  }

  let previousRamps: number[] = [];
  for (let f = 0; f < ROOF; f++) {
    const candidates = rng.shuffle(
      Array.from({ length: SEGMENTS_PER_FLOOR }, (_, i) => i).filter((i) => !previousRamps.includes(i)),
    );
    const ramps: number[] = [];
    for (const i of candidates) {
      if (ramps.length === 2) break;
      // keep the two ramps apart so one floor is not trivially climbable from one spot
      if (ramps.some((r) => Math.abs(r - i) === 1 || Math.abs(r - i) === SEGMENTS_PER_FLOOR - 1)) continue;
      const dirs = rampDirsFrom(i);
      const seg = segments[segmentId(f, i)]!;
      seg.kind = "ramp";
      seg.rampDir = rng.pick(dirs);
      const above = segments[segmentId(f + 1, i)]!;
      above.kind = "void";
      ramps.push(i);
    }
    previousRamps = ramps;
  }

  for (let f = 0; f <= 2; f++) {
    const open = segments.filter((s) => s.floor === f && s.kind === "floor");
    if (open.length > 0) rng.pick(open).kind = "vault";
  }

  const beats = beatGrid();
  const shearOrder: number[][] = [];
  for (let f = 0; f < FLOORS; f++) {
    const [start, end] = windows[f]!;
    const ids = rng.shuffle(Array.from({ length: SEGMENTS_PER_FLOOR }, (_, i) => segmentId(f, i)));
    const span = end - start;
    let last = start;
    ids.forEach((id, k) => {
      const raw = start + (span * (k + 1)) / SEGMENTS_PER_FLOOR;
      // Snap to the Pulse, strictly after the previous shear on this floor.
      let at = nextBeat(beats, raw);
      if (at <= last) at = nextBeat(beats, last + 1e-3);
      segments[id]!.collapseAt = Math.min(at, MATCH_SECONDS);
      last = segments[id]!.collapseAt;
    });
    // The window must still contain its last beat-snapped shear, or that slot never queues.
    windows[f] = [start, Math.max(end, Math.min(MATCH_SECONDS, last + 0.01))];
    shearOrder.push(ids);
  }

  for (const id of pregone) {
    const s = segments[id];
    if (s && s.floor < ROOF) s.pregone = true;
  }

  return { seed: typeof seed === "string" ? hashSeed(seed) : seed, segments, shearOrder, windows, beats };
}

/** Segment under a world position on a given floor, or undefined over the shaft / outside. */
export function segmentAt(tower: Tower, x: number, z: number, floor: number): Segment | undefined {
  const half = (SEGMENT_SIZE * 3) / 2;
  if (x < -half || x >= half || z < -half || z >= half) return undefined;
  const col = Math.floor((x + half) / SEGMENT_SIZE);
  const row = Math.floor((z + half) / SEGMENT_SIZE);
  const ring = ringIndexOf(col, row);
  if (ring < 0 || floor < 0 || floor >= FLOORS) return undefined;
  return tower.segments[segmentId(floor, ring)];
}

/** World-space centre of a segment footprint. */
export function segmentCenter(seg: Segment): { x: number; z: number } {
  return { x: (seg.col - 1) * SEGMENT_SIZE, z: (seg.row - 1) * SEGMENT_SIZE };
}

/**
 * Ground height at (x, z) on a segment, or null if there is no ground (void, shaft, gone).
 * Ramps rise linearly along rampDir from floor height to floor height + FLOOR_HEIGHT.
 */
export function groundHeight(seg: Segment, x: number, z: number, gone: ReadonlySet<number>): number | null {
  if (seg.kind === "void" || seg.pregone || gone.has(seg.id)) return null;
  const base = seg.floor * FLOOR_HEIGHT;
  if (seg.kind !== "ramp" || !seg.rampDir) return base;
  const c = segmentCenter(seg);
  const [dx, dz] = DIRS[seg.rampDir];
  const along = (x - c.x) * dx + (z - c.z) * dz; // -S/2 .. S/2
  const t = Math.min(1, Math.max(0, (along + SEGMENT_SIZE / 2) / SEGMENT_SIZE));
  return base + t * FLOOR_HEIGHT;
}

export function floorBounds(): { min: number; max: number } {
  const half = (SEGMENT_SIZE * 3) / 2;
  return { min: -half, max: half };
}

/** Is (x, z) over the central shaft? */
export function overShaft(x: number, z: number): boolean {
  const half = SEGMENT_SIZE / 2;
  return x >= -half && x < half && z >= -half && z < half;
}

export { FLOORS, ROOF, SEGMENTS_PER_FLOOR };
