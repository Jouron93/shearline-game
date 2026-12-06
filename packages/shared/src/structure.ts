import type { Tower } from "./tower.js";
import { FLOORS, ROOF, SEGMENTS_PER_FLOOR, segmentId } from "./tower.js";

/**
 * Structural support, legible on purpose. Every segment rests on 4 columns (a bitmask).
 * A segment stands while it keeps at least 2 columns and, when down to 2, at least one
 * standing ring neighbour braces it. When a segment goes, the segment directly above loses
 * the column that stood on it (its lowest-index intact column), so a cut at the bottom climbs
 * the tower one crack-warning at a time. The Saw cuts one column per swing.
 */
export const COLUMNS = 4;
export const ALL_COLUMNS = 0b1111;

export interface Structure {
  /** Segment id → intact column bitmask. */
  columns: Uint8Array;
}

export function createStructure(tower: Tower): Structure {
  const columns = new Uint8Array(tower.segments.length).fill(ALL_COLUMNS);
  for (const s of tower.segments) if (s.kind === "void" || s.pregone) columns[s.id] = 0;
  return { columns };
}

export function intactColumns(st: Structure, id: number): number {
  let n = 0;
  let m = st.columns[id] ?? 0;
  while (m) {
    n += m & 1;
    m >>= 1;
  }
  return n;
}

/** Cut one column. Returns false when it was already cut. */
export function cutColumn(st: Structure, id: number, column: number): boolean {
  const bit = 1 << (column & 3);
  const cur = st.columns[id] ?? 0;
  if (!(cur & bit)) return false;
  st.columns[id] = cur & ~bit;
  return true;
}

function ringNeighbours(id: number): [number, number] {
  const floor = Math.floor(id / SEGMENTS_PER_FLOOR);
  const ring = id % SEGMENTS_PER_FLOOR;
  return [segmentId(floor, (ring + SEGMENTS_PER_FLOOR - 1) % SEGMENTS_PER_FLOOR), segmentId(floor, (ring + 1) % SEGMENTS_PER_FLOOR)];
}

/**
 * Segments that can no longer stand given the columns and the set of segments already gone
 * or pending. Pure: does not mutate. The caller queues them with a crack warning.
 */
export function failingSegments(tower: Tower, st: Structure, unavailable: ReadonlySet<number>): number[] {
  const out: number[] = [];
  for (const s of tower.segments) {
    if (s.kind === "void" || unavailable.has(s.id)) continue;
    const n = intactColumns(st, s.id);
    if (n >= 3) continue;
    if (n < 2) {
      out.push(s.id);
      continue;
    }
    const braced = ringNeighbours(s.id).some((nb) => !unavailable.has(nb) && tower.segments[nb]!.kind !== "void");
    if (!braced) out.push(s.id);
  }
  return out;
}

/** When `id` is gone, the segment above loses one column. Returns the id affected, if any. */
export function propagateLoss(tower: Tower, st: Structure, id: number): number | undefined {
  const floor = Math.floor(id / SEGMENTS_PER_FLOOR);
  if (floor >= ROOF) return undefined;
  const above = id + SEGMENTS_PER_FLOOR;
  const seg = tower.segments[above];
  if (!seg || seg.kind === "void") return undefined;
  const mask = st.columns[above] ?? 0;
  if (mask === 0) return undefined;
  const lowest = mask & -mask; // lowest set bit
  st.columns[above] = mask & ~lowest;
  return above;
}

export { FLOORS };
