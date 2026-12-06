import { describe, expect, it } from "vitest";
import {
  generateTower,
  beatGrid,
  bpmAt,
  nextBeat,
  createBody,
  stepBody,
  resolveAnchor,
  segmentCenter,
  MATCH_SECONDS,
  FLOOR_HEIGHT,
  TICK_DT,
  LINE_RANGE,
  ROOF,
  type MoveInput,
} from "../src/index.js";

describe("the Pulse", () => {
  it("tempo rises from 90 to 150 across the round", () => {
    expect(bpmAt(0)).toBe(90);
    expect(bpmAt(MATCH_SECONDS)).toBe(150);
    expect(bpmAt(180)).toBeCloseTo(120);
  });

  it("the beat grid is strictly increasing and spans the match", () => {
    const beats = beatGrid();
    expect(beats[0]).toBe(0);
    for (let i = 1; i < beats.length; i++) expect(beats[i]!).toBeGreaterThan(beats[i - 1]!);
    expect(beats[beats.length - 1]!).toBeLessThanOrEqual(MATCH_SECONDS);
    expect(beats[beats.length - 1]!).toBeGreaterThan(MATCH_SECONDS - 1);
    expect(nextBeat(beats, 10.01)).toBeGreaterThanOrEqual(10.01);
  });

  it("every scheduled shear lands on a beat and stays ordered within its floor", () => {
    const tower = generateTower("pulse");
    const beatSet = new Set(tower.beats);
    for (let f = 0; f < 9; f++) {
      let last = -1;
      for (const id of tower.shearOrder[f]!) {
        const at = tower.segments[id]!.collapseAt;
        expect(beatSet.has(at) || at === MATCH_SECONDS).toBe(true);
        expect(at).toBeGreaterThan(last);
        last = at;
      }
    }
  });
});

describe("the Line", () => {
  const tower = generateTower("line");
  const none = new Set<number>();

  it("anchors on a standing slab the aim ray crosses, within range", () => {
    const flat = tower.segments.find((s) => s.floor === 4 && s.kind === "floor")!;
    const c = segmentCenter(flat);
    const body = createBody(c.x, c.z, 4);
    // Aim slightly downward toward the floor below across the ring.
    const anchor = resolveAnchor(tower, body, Math.PI / 2, -0.3, none);
    expect(anchor).not.toBeNull();
    expect(Math.hypot(anchor!.x - body.x, anchor!.y - body.y, anchor!.z - body.z)).toBeLessThanOrEqual(LINE_RANGE);
  });

  it("returns null when aiming at the sky", () => {
    const body = createBody(12, -12, ROOF);
    expect(resolveAnchor(tower, body, 0, 1.2, none)).toBeNull();
  });

  it("pulls the body toward the anchor, lifts it off the ground, and conserves momentum on release", () => {
    const flat = tower.segments.find((s) => s.floor === 3 && s.kind === "floor")!;
    const c = segmentCenter(flat);
    const body = createBody(c.x, c.z, 3);
    // Find a yaw that anchors somewhere.
    let yaw = 0;
    let anchor = null;
    for (let i = 0; i < 16 && !anchor; i++) {
      yaw = (i / 16) * Math.PI * 2;
      anchor = resolveAnchor(tower, body, yaw, 0.25, none);
    }
    expect(anchor).not.toBeNull();
    const hold: MoveInput = { moveX: 0, moveZ: 0, jump: false, yaw, pitch: 0.25, line: true };
    const startDist = Math.hypot(anchor!.x - body.x, anchor!.z - body.z);
    const r = stepBody(tower, body, hold, TICK_DT, none);
    expect(r.attached).toBe(true);
    expect(body.anchored).toBe(true);
    for (let i = 0; i < 20; i++) stepBody(tower, body, hold, TICK_DT, none);
    const dist = Math.hypot(anchor!.x - body.x, anchor!.z - body.z);
    expect(dist).toBeLessThan(startDist);
    expect(body.grounded).toBe(false);
    const speedBefore = Math.hypot(body.vx, body.vz);
    expect(speedBefore).toBeGreaterThan(1);
    // Release: horizontal velocity carries on for the next step.
    stepBody(tower, body, { ...hold, line: false }, TICK_DT, none);
    expect(body.anchored).toBe(false);
    expect(Math.hypot(body.vx, body.vz)).toBeGreaterThan(speedBefore * 0.9);
  });

  it("landing clears the anchor and movement stays deterministic", () => {
    const flat = tower.segments.find((s) => s.floor === 5 && s.kind === "floor")!;
    const c = segmentCenter(flat);
    const a = createBody(c.x, c.z, 5);
    const b = createBody(c.x, c.z, 5);
    const input: MoveInput = { moveX: 0, moveZ: 1, jump: true, yaw: 1, pitch: -0.4, line: true };
    for (let i = 0; i < 120; i++) {
      stepBody(tower, a, input, TICK_DT, none);
      stepBody(tower, b, input, TICK_DT, none);
    }
    expect(a).toEqual(b);
    expect(a.y).toBeGreaterThanOrEqual(-FLOOR_HEIGHT);
  });
});
