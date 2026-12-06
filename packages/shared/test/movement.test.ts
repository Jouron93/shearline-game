import { describe, expect, it } from "vitest";
import {
  generateTower,
  createBody,
  stepBody,
  segmentCenter,
  dirVector,
  FLOOR_HEIGHT,
  ROOF,
  TICK_DT,
  SEGMENT_SIZE,
  type MoveInput,
} from "../src/index.js";

const idle: MoveInput = { moveX: 0, moveZ: 0, jump: false, yaw: 0 };

describe("stepBody", () => {
  const tower = generateTower("move");
  const none = new Set<number>();

  it("stays put with no input and stays grounded", () => {
    const flat = tower.segments.find((s) => s.floor === ROOF && s.kind === "floor")!;
    const c = segmentCenter(flat);
    const body = createBody(c.x, c.z, ROOF);
    for (let i = 0; i < 60; i++) stepBody(tower, body, idle, TICK_DT, none);
    expect(body.x).toBeCloseTo(c.x);
    expect(body.y).toBeCloseTo(ROOF * FLOOR_HEIGHT);
    expect(body.grounded).toBe(true);
  });

  it("moves relative to yaw and is deterministic", () => {
    const flat = tower.segments.find((s) => s.floor === ROOF && s.kind === "floor")!;
    const c = segmentCenter(flat);
    const a = createBody(c.x, c.z, ROOF);
    const b = createBody(c.x, c.z, ROOF);
    const input: MoveInput = { moveX: 0, moveZ: 1, jump: false, yaw: Math.PI / 2 };
    for (let i = 0; i < 10; i++) {
      stepBody(tower, a, input, TICK_DT, none);
      stepBody(tower, b, input, TICK_DT, none);
    }
    expect(a).toEqual(b);
    expect(a.x).toBeLessThan(c.x); // forward with yaw = 90° moves along -x
    expect(a.z).toBeCloseTo(c.z, 5);
  });

  it("falls to the floor below when its segment is gone, one floor is free of damage", () => {
    const flat = tower.segments.find((s) => s.floor === 5 && s.kind === "floor" && tower.segments[s.id - 8]!.kind === "floor")!;
    const c = segmentCenter(flat);
    const body = createBody(c.x, c.z, 5);
    let damage = 0;
    for (let i = 0; i < 90; i++) damage += stepBody(tower, body, idle, TICK_DT, new Set([flat.id])).fallDamage;
    expect(body.floor).toBe(4);
    expect(body.y).toBeCloseTo(4 * FLOOR_HEIGHT);
    expect(damage).toBe(0);
  });

  it("takes fall damage past the free floor", () => {
    const col = tower.segments.filter((s) => s.ring === 3);
    const top = col.find((s) => s.floor === 6)!;
    const gone = new Set(col.filter((s) => s.floor === 5 || s.floor === 4 || s.floor === 6).map((s) => s.id));
    // make sure the landing floor exists
    expect(col.find((s) => s.floor === 3)!.kind).not.toBe("void");
    const c = segmentCenter(top);
    const body = createBody(c.x, c.z, 6);
    let damage = 0;
    for (let i = 0; i < 120; i++) damage += stepBody(tower, body, idle, TICK_DT, gone).fallDamage;
    expect(body.floor).toBe(3);
    expect(damage).toBeGreaterThan(0);
  });

  it("dies in the shaft", () => {
    const body = createBody(0, 0, 3);
    let died = false;
    for (let i = 0; i < 200 && !died; i++) died = stepBody(tower, body, idle, TICK_DT, none).died;
    expect(died).toBe(true);
  });

  it("walks up a ramp to the floor above", () => {
    const ramp = tower.segments.find((s) => s.floor === 2 && s.kind === "ramp")!;
    const c = segmentCenter(ramp);
    const [dx, dz] = dirVector(ramp.rampDir!);
    const body = createBody(c.x - dx * (SEGMENT_SIZE / 2 - 1), c.z - dz * (SEGMENT_SIZE / 2 - 1), 2);
    // walk straight along the ramp direction: yaw such that forward = (dx, dz)
    const yaw = Math.atan2(-dx, dz);
    const input: MoveInput = { moveX: 0, moveZ: 1, jump: false, yaw };
    // 11 m of ramp plus 7 m onto the landing segment (the slot after it may be a ramp shaft).
    for (let i = 0; i < 90; i++) stepBody(tower, body, input, TICK_DT, none);
    expect(body.floor).toBe(3);
    expect(body.y).toBeCloseTo(3 * FLOOR_HEIGHT, 1);
    expect(body.grounded).toBe(true);
  });

  it("walking into the high end of a ramp from the side lands on its slab, never the floor below", () => {
    // Every floor below the roof has ramps; pick one on the vault floor, where "the floor below"
    // is the void under the tower and round 16 lost three bots with full bags.
    const ramp = tower.segments.find((s) => s.floor === 0 && s.kind === "ramp")!;
    const c = segmentCenter(ramp);
    const [dx, dz] = dirVector(ramp.rampDir!);
    // Start on the slab beside the ramp's high end and walk straight into it.
    const sx = c.x + dx * (SEGMENT_SIZE / 2 - 1) - dz * (SEGMENT_SIZE / 2 + 2);
    const sz = c.z + dz * (SEGMENT_SIZE / 2 - 1) + dx * (SEGMENT_SIZE / 2 + 2);
    const body = createBody(sx, sz, 0);
    const yaw = Math.atan2(-dz, -dx); // forward = (dz, -dx): sideways into the ramp slot
    let died = false;
    for (let i = 0; i < 60 && !died; i++) died = stepBody(tower, body, { moveX: 0, moveZ: 1, jump: false, yaw }, TICK_DT, none).died;
    expect(died).toBe(false);
    expect(body.y).toBeGreaterThanOrEqual(-0.01);
    expect(body.floor).toBe(0);
  });

  it("jumps and lands", () => {
    const flat = tower.segments.find((s) => s.floor === ROOF && s.kind === "floor")!;
    const c = segmentCenter(flat);
    const body = createBody(c.x, c.z, ROOF);
    stepBody(tower, body, { ...idle, jump: true }, TICK_DT, none);
    expect(body.grounded).toBe(false);
    let maxY = body.y;
    for (let i = 0; i < 60; i++) {
      stepBody(tower, body, idle, TICK_DT, none);
      maxY = Math.max(maxY, body.y);
    }
    expect(maxY).toBeGreaterThan(ROOF * FLOOR_HEIGHT + 0.5);
    expect(body.grounded).toBe(true);
    expect(body.y).toBeCloseTo(ROOF * FLOOR_HEIGHT);
  });

  it("cannot leave the tower footprint", () => {
    const body = createBody(17, 17, ROOF);
    for (let i = 0; i < 60; i++) stepBody(tower, body, { moveX: 1, moveZ: 1, jump: false, yaw: 0 }, TICK_DT, none);
    expect(body.x).toBeLessThan(18);
    expect(body.z).toBeLessThan(18);
  });
});
