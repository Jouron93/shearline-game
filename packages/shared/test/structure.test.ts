import { describe, expect, it } from "vitest";
import {
  generateTower,
  createStructure,
  cutColumn,
  intactColumns,
  failingSegments,
  propagateLoss,
  segmentId,
  SEGMENTS_PER_FLOOR,
} from "../src/index.js";

describe("structure", () => {
  const tower = generateTower("struct");

  it("starts with every real segment on four columns and voids on none", () => {
    const st = createStructure(tower);
    for (const s of tower.segments) expect(intactColumns(st, s.id)).toBe(s.kind === "void" ? 0 : 4);
    expect(failingSegments(tower, st, new Set())).toEqual([]);
  });

  it("a segment with two cut columns stands while braced, three cut and it fails", () => {
    const st = createStructure(tower);
    const id = tower.segments.find((s) => s.floor === 4 && s.kind === "floor")!.id;
    expect(cutColumn(st, id, 0)).toBe(true);
    expect(cutColumn(st, id, 0)).toBe(false);
    cutColumn(st, id, 1);
    expect(failingSegments(tower, st, new Set())).toEqual([]);
    cutColumn(st, id, 2);
    expect(failingSegments(tower, st, new Set())).toEqual([id]);
  });

  it("two columns without a standing neighbour is not enough", () => {
    const st = createStructure(tower);
    const floor = 5;
    const ring = 1;
    const id = segmentId(floor, ring);
    cutColumn(st, id, 0);
    cutColumn(st, id, 1);
    const gone = new Set([segmentId(floor, 0), segmentId(floor, 2)]);
    expect(failingSegments(tower, st, gone)).toContain(id);
  });

  it("losing a segment takes one column from the segment above, and never from the roof's sky", () => {
    const st = createStructure(tower);
    const id = segmentId(2, 3);
    const above = propagateLoss(tower, st, id);
    expect(above).toBe(id + SEGMENTS_PER_FLOOR);
    expect(intactColumns(st, above!)).toBe(3);
    expect(propagateLoss(tower, st, segmentId(8, 3))).toBeUndefined();
  });

  it("a cut at the bottom climbs: repeated losses fail the segments above in turn", () => {
    const st = createStructure(tower);
    const ring = tower.segments.filter((s) => s.ring === 2 && s.kind !== "void").map((s) => s.id);
    const unavailable = new Set<number>();
    let current = ring[0]!;
    unavailable.add(current);
    let climbed = 0;
    for (let i = 0; i < 20; i++) {
      const above = propagateLoss(tower, st, current);
      if (above === undefined) break;
      propagateLoss(tower, st, current);
      propagateLoss(tower, st, current);
      const failing = failingSegments(tower, st, unavailable);
      if (!failing.includes(above)) break;
      unavailable.add(above);
      current = above;
      climbed++;
    }
    expect(climbed).toBeGreaterThan(0);
  });
});
