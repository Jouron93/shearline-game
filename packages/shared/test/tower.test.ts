import { describe, expect, it } from "vitest";
import {
  FLOORS,
  ROOF,
  SEGMENTS_PER_FLOOR,
  generateTower,
  segmentAt,
  groundHeight,
  segmentId,
  FLOOR_HEIGHT,
  SEGMENT_SIZE,
  segmentCenter,
  dirVector,
} from "../src/index.js";

describe("generateTower", () => {
  it("is deterministic for the same seed", () => {
    const a = generateTower("tower-7");
    const b = generateTower("tower-7");
    expect(a).toEqual(b);
  });

  it("differs between seeds", () => {
    const a = generateTower("tower-7");
    const b = generateTower("tower-8");
    expect(a.segments.map((s) => s.kind)).not.toEqual(b.segments.map((s) => s.kind));
  });

  it("has 8 segments per floor and 2 ramps on every floor below the roof", () => {
    const t = generateTower(42);
    expect(t.segments).toHaveLength(FLOORS * SEGMENTS_PER_FLOOR);
    for (let f = 0; f < ROOF; f++) {
      const ramps = t.segments.filter((s) => s.floor === f && s.kind === "ramp");
      expect(ramps).toHaveLength(2);
      for (const r of ramps) {
        expect(t.segments[segmentId(f + 1, r.ring)]!.kind).toBe("void");
        // the ramp must lead onto a standing ring segment of the floor above
        const [dx, dz] = dirVector(r.rampDir!);
        const landing = segmentAt(t, segmentCenter(r).x + dx * SEGMENT_SIZE, segmentCenter(r).z + dz * SEGMENT_SIZE, f + 1);
        expect(landing).toBeDefined();
        expect(landing!.kind).not.toBe("void");
      }
    }
    expect(t.segments.filter((s) => s.floor === ROOF && s.kind === "ramp")).toHaveLength(0);
  });

  it("never stacks a ramp directly on the ramp slot below", () => {
    for (const seed of [1, 2, 3, 99, 1234]) {
      const t = generateTower(seed);
      for (let f = 1; f < ROOF; f++) {
        const below = new Set(t.segments.filter((s) => s.floor === f - 1 && s.kind === "ramp").map((s) => s.ring));
        for (const s of t.segments.filter((s) => s.floor === f && s.kind === "ramp")) expect(below.has(s.ring)).toBe(false);
      }
    }
  });

  it("puts one vault on each of the three lowest floors", () => {
    const t = generateTower("v");
    for (let f = 0; f <= 2; f++) expect(t.segments.filter((s) => s.floor === f && s.kind === "vault")).toHaveLength(1);
    expect(t.segments.filter((s) => s.floor > 2 && s.kind === "vault")).toHaveLength(0);
  });

  it("schedules collapse times monotonically within each floor window and floors in order", () => {
    const t = generateTower("sched");
    for (let f = 0; f < FLOORS; f++) {
      const [start, end] = t.windows[f]!;
      const times = t.shearOrder[f]!.map((id) => t.segments[id]!.collapseAt);
      for (let i = 0; i < times.length; i++) {
        expect(times[i]!).toBeGreaterThan(start);
        expect(times[i]!).toBeLessThanOrEqual(end);
        if (i > 0) expect(times[i]!).toBeGreaterThan(times[i - 1]!);
      }
      // Windows are beat-snapped so they may overlap slightly at the seam; starts stay ordered.
      if (f > 0) expect(start).toBeGreaterThan(t.windows[f - 1]![0]);
      if (f > 0) expect(start).toBeGreaterThanOrEqual(t.windows[f - 1]![1] - 1);
    }
  });

  it("marks pregone segments and keeps the roof standing", () => {
    const t = generateTower("life", new Set([segmentId(0, 0), segmentId(ROOF, 0)]));
    expect(t.segments[segmentId(0, 0)]!.pregone).toBe(true);
    expect(t.segments[segmentId(ROOF, 0)]!.pregone).toBe(false);
  });
});

describe("segmentAt / groundHeight", () => {
  const t = generateTower(7);
  it("returns undefined over the shaft and outside the tower", () => {
    expect(segmentAt(t, 0, 0, 3)).toBeUndefined();
    expect(segmentAt(t, 100, 0, 3)).toBeUndefined();
  });
  it("returns floor height on flat segments and a rising height on ramps", () => {
    const flat = t.segments.find((s) => s.floor === 2 && s.kind === "floor")!;
    const c = segmentCenter(flat);
    expect(groundHeight(flat, c.x, c.z, new Set())).toBe(2 * FLOOR_HEIGHT);
    const ramp = t.segments.find((s) => s.floor === 2 && s.kind === "ramp")!;
    const rc = segmentCenter(ramp);
    const [dx, dz] = dirVector(ramp.rampDir!);
    const low = groundHeight(ramp, rc.x - dx * 5.9, rc.z - dz * 5.9, new Set())!;
    const high = groundHeight(ramp, rc.x + dx * 5.9, rc.z + dz * 5.9, new Set())!;
    expect(low).toBeCloseTo(2 * FLOOR_HEIGHT + FLOOR_HEIGHT * 0.1 / 12, 1);
    expect(high).toBeGreaterThan(low);
    expect(high).toBeLessThanOrEqual(3 * FLOOR_HEIGHT);
  });
  it("has no ground on gone or void segments", () => {
    const flat = t.segments.find((s) => s.floor === 1 && s.kind === "floor")!;
    const c = segmentCenter(flat);
    expect(groundHeight(flat, c.x, c.z, new Set([flat.id]))).toBeNull();
    const v = t.segments.find((s) => s.kind === "void")!;
    expect(groundHeight(v, 0, 0, new Set())).toBeNull();
  });
});
