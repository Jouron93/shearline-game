import { describe, expect, it } from "vitest";
import {
  generateTower,
  createCollapseState,
  advanceCollapse,
  eligibleSegments,
  crackingSegments,
  haunt,
  tallyVotes,
  MATCH_SECONDS,
  ROOF,
  CRACK_WARNING_SECONDS,
  segmentId,
} from "../src/index.js";

function runTo(seed: string, end: number, step = 1 / 30, votesAt?: (t: number) => Map<number, number>) {
  const tower = generateTower(seed);
  const state = createCollapseState(tower);
  const shearedAt = new Map<number, number>();
  for (let t = 0; t <= end; t += step) {
    const sheared = advanceCollapse(tower, state, t, votesAt ? votesAt(t) : undefined);
    for (const id of sheared) shearedAt.set(id, t);
  }
  return { tower, state, shearedAt };
}

describe("advanceCollapse", () => {
  it("shears nothing before 1:00 and everything by the end of the match", () => {
    const early = runTo("s1", 59);
    expect(early.state.gone.size).toBe(0);
    const full = runTo("s1", MATCH_SECONDS + 1);
    expect(full.state.gone.size).toBe(full.tower.segments.length);
  });

  it("follows the seeded order when nobody votes", () => {
    const { tower, shearedAt } = runTo("s2", 120);
    const order = tower.shearOrder[0]!;
    const times = order.map((id) => shearedAt.get(id)!);
    for (let i = 1; i < times.length; i++) expect(times[i]!).toBeGreaterThan(times[i - 1]!);
    for (const id of order) expect(shearedAt.get(id)!).toBeCloseTo(tower.segments[id]!.collapseAt, 0);
  });

  it("lets Shear votes pick which eligible segment goes next", () => {
    const tower = generateTower("s3");
    const target = tower.shearOrder[0]![7]!; // would be last by default
    const { shearedAt } = runTo("s3", 95, 1 / 30, () => new Map([[target, 3]]));
    const first = [...shearedAt.entries()].sort((a, b) => a[1] - b[1])[0]!;
    expect(first[0]).toBe(target);
  });

  it("keeps the floor's window: a vote cannot shear a floor that is not active", () => {
    const upper = segmentId(ROOF - 1, 0);
    const { state } = runTo("s4", 60, 1 / 30, () => new Map([[upper, 5]]));
    expect(state.gone.has(upper)).toBe(false);
  });

  it("shows a crack for CRACK_WARNING_SECONDS before shearing", () => {
    const tower = generateTower("s5");
    const state = createCollapseState(tower);
    const firstId = tower.shearOrder[0]![0]!;
    const at = tower.segments[firstId]!.collapseAt;
    advanceCollapse(tower, state, at - CRACK_WARNING_SECONDS + 0.01);
    expect(crackingSegments(state, at - CRACK_WARNING_SECONDS + 0.01)).toContain(firstId);
    expect(state.gone.has(firstId)).toBe(false);
    advanceCollapse(tower, state, at + 0.01);
    expect(state.gone.has(firstId)).toBe(true);
  });

  it("eligible segments are only on active floors and never gone or pending", () => {
    const tower = generateTower("s6");
    const state = createCollapseState(tower);
    expect(eligibleSegments(tower, state, 10)).toHaveLength(0);
    const e = eligibleSegments(tower, state, 65);
    expect(e).toHaveLength(8);
    for (const id of e) expect(tower.segments[id]!.floor).toBe(0);
  });
});

describe("haunt and votes", () => {
  it("haunts show as cracks but never shear, and expire", () => {
    const tower = generateTower("h");
    const state = createCollapseState(tower);
    const id = segmentId(4, 2);
    expect(haunt(state, id, 10)).toBe(true);
    expect(haunt(state, id, 10)).toBe(false);
    expect(crackingSegments(state, 11)).toContain(id);
    advanceCollapse(tower, state, 20);
    expect(crackingSegments(state, 20)).not.toContain(id);
    expect(state.gone.has(id)).toBe(false);
  });

  it("tallies one vote per Shear", () => {
    const t = tallyVotes(new Map([["a", 5], ["b", 5], ["c", 9]]));
    expect(t.get(5)).toBe(2);
    expect(t.get(9)).toBe(1);
  });
});
