import type { Tower } from "./tower.js";
import { CRACK_WARNING_SECONDS, FLOORS } from "./constants.js";

/**
 * Live collapse state. The seeded order is the fallback; Shears (dead players) vote each tick on
 * which eligible segment goes next. Haunts are false cracks that never shear.
 */
export interface CollapseState {
  gone: Set<number>;
  /** Segment id → match second it will shear (crack warning shows from shearAt - CRACK_WARNING_SECONDS). */
  pending: Map<number, number>;
  /** Segment id → second the haunt ends. */
  haunts: Map<number, number>;
  /** Floors whose window has been fully consumed. */
  nextSlot: number[]; // per floor, index of the next default slot to shear
}

export function createCollapseState(tower: Tower): CollapseState {
  const gone = new Set<number>();
  for (const s of tower.segments) if (s.pregone) gone.add(s.id);
  return { gone, pending: new Map(), haunts: new Map(), nextSlot: Array.from({ length: FLOORS }, () => 0) };
}

/** Floors whose collapse window contains `t`. */
export function activeFloors(tower: Tower, t: number): number[] {
  const out: number[] = [];
  tower.windows.forEach(([start, end], f) => {
    if (t >= start && t < end) out.push(f);
  });
  return out;
}

/** Segments on active floors that are not gone and not already pending. */
export function eligibleSegments(tower: Tower, state: CollapseState, t: number): number[] {
  const floors = new Set(activeFloors(tower, t));
  return tower.segments
    .filter((s) => floors.has(s.floor) && !state.gone.has(s.id) && !state.pending.has(s.id))
    .map((s) => s.id);
}

/**
 * Advance the schedule to time `t`.
 * 1. Every pending segment whose time has come shears.
 * 2. For each active floor, when the default slot time arrives, a segment is queued to shear
 *    CRACK_WARNING_SECONDS later: the vote winner among eligible segments on that floor if any
 *    vote exists, else the next segment in the seeded order that is still standing.
 * Returns the ids that sheared during this step.
 */
export function advanceCollapse(
  tower: Tower,
  state: CollapseState,
  t: number,
  votes: ReadonlyMap<number, number> = new Map(),
): number[] {
  const sheared: number[] = [];
  for (const [id, at] of state.pending) {
    if (t >= at) {
      state.pending.delete(id);
      state.gone.add(id);
      sheared.push(id);
    }
  }
  for (const [id, until] of state.haunts) if (t >= until) state.haunts.delete(id);

  // A floor queues cracks from CRACK_WARNING_SECONDS before its window opens (so the first crack
  // shows before the first shear) until the window closes.
  const queueing: number[] = [];
  tower.windows.forEach(([start, end], f) => {
    if (t + CRACK_WARNING_SECONDS >= start && t < end) queueing.push(f);
  });
  for (const f of queueing) {
    const order = tower.shearOrder[f]!;
    while (state.nextSlot[f]! < order.length) {
      const slotId = order[state.nextSlot[f]!]!;
      const slotTime = tower.segments[slotId]!.collapseAt;
      if (t + CRACK_WARNING_SECONDS < slotTime) break;
      state.nextSlot[f] = state.nextSlot[f]! + 1;
      const candidates = tower.segments.filter((s) => s.floor === f && !state.gone.has(s.id) && !state.pending.has(s.id)).map((s) => s.id);
      if (candidates.length === 0) continue;
      let chosen: number | undefined;
      let best = 0;
      for (const id of candidates) {
        const v = votes.get(id) ?? 0;
        if (v > best) {
          best = v;
          chosen = id;
        }
      }
      if (chosen === undefined) chosen = candidates.includes(slotId) ? slotId : candidates[0]!;
      state.pending.set(chosen, Math.max(slotTime, t + CRACK_WARNING_SECONDS * 0.999));
    }
  }
  return sheared;
}

/** Segments showing a crack (real pending or haunted) at time t. */
export function crackingSegments(state: CollapseState, t: number): number[] {
  const out = new Set<number>();
  for (const [id, at] of state.pending) if (t >= at - CRACK_WARNING_SECONDS) out.add(id);
  for (const id of state.haunts.keys()) out.add(id);
  return [...out];
}

/** A Shear plants a false crack. Returns false if the segment is gone or already cracking. */
export function haunt(state: CollapseState, id: number, t: number, seconds = CRACK_WARNING_SECONDS * 2): boolean {
  if (state.gone.has(id) || state.pending.has(id) || state.haunts.has(id)) return false;
  state.haunts.set(id, t + seconds);
  return true;
}

/** Tally Shear votes: sessionId → segment id. One vote per Shear. */
export function tallyVotes(ballots: ReadonlyMap<string, number>): Map<number, number> {
  const tally = new Map<number, number>();
  for (const id of ballots.values()) tally.set(id, (tally.get(id) ?? 0) + 1);
  return tally;
}
