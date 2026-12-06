import { describe, it, expect } from "vitest";
import { generateArena, roofAt, rayRoof, stepArenaBody, createArenaBody, grappleTarget, moveDirection, ROOF_COUNT, ARENA_SIZE, STREET_Y, GRAPPLE_RANGE, NEON_HUES, HOOK_CLEARANCE } from "../src/arena.js";
import { LINE_COOLDOWN } from "../src/movement.js";

const input = (o: Partial<{ moveX: number; moveZ: number; jump: boolean; yaw: number; pitch: number; line: boolean }> = {}) => ({ moveX: 0, moveZ: 0, jump: false, yaw: 0, pitch: 0, line: false, ...o });

describe("arena", () => {
  it("is deterministic from the seed, inside the city, with neighbours within grapple reach", () => {
    const a = generateArena("sky-1");
    const b = generateArena("sky-1");
    expect(a.roofs.map((r) => [r.x, r.z, r.h])).toEqual(b.roofs.map((r) => [r.x, r.z, r.h]));
    expect(a.roofs).toHaveLength(ROOF_COUNT);
    for (const r of a.roofs) {
      expect(Math.abs(r.x) + r.hw).toBeLessThanOrEqual(ARENA_SIZE / 2);
      expect(Math.abs(r.z) + r.hd).toBeLessThanOrEqual(ARENA_SIZE / 2);
      expect(r.h).toBeGreaterThanOrEqual(10);
      expect(r.h).toBeLessThanOrEqual(48);
    }
    // Every roof has a neighbour whose nearest edge is within grapple range.
    for (const r of a.roofs) {
      const near = a.roofs.some((o) => o !== r && Math.hypot(Math.max(0, Math.abs(o.x - r.x) - o.hw - r.hw), o.h - r.h, Math.max(0, Math.abs(o.z - r.z) - o.hd - r.hd)) <= GRAPPLE_RANGE * 0.7);
      expect(near).toBe(true);
    }
    // Roofs never overlap.
    for (const r of a.roofs) for (const o of a.roofs) if (o.id > r.id) expect(Math.abs(o.x - r.x) > o.hw + r.hw || Math.abs(o.z - r.z) > o.hd + r.hd).toBe(true);
    expect(generateArena("sky-2").roofs.map((r) => r.h)).not.toEqual(a.roofs.map((r) => r.h));
  });

  it("stands on a roof, walks off its edge and falls to the street", () => {
    const a = generateArena("sky-3");
    const r = a.roofs[7]!; // east edge of the grid: nothing east of it but the street
    const body = createArenaBody(r.x, r.h, r.z);
    expect(roofAt(a, r.x, r.z)?.id).toBe(r.id);
    for (let i = 0; i < 30; i++) stepArenaBody(a, body, input(), 1 / 30);
    expect(body.grounded).toBe(true);
    expect(body.y).toBeCloseTo(r.h, 5);
    // Walk +x (yaw 0 faces +z, right is -x, so moveX -1 is +x) until past the edge, then fall.
    let died = false;
    for (let i = 0; i < 30 * 12 && !died; i++) died = stepArenaBody(a, body, input({ moveX: -1 }), 1 / 30).died;
    expect(died).toBe(true);
    expect(body.y).toBeLessThan(STREET_Y);
  });

  it("walls stop a body walking into a taller roof, and a ledge within reach is mantled", () => {
    const a = generateArena("sky-4");
    // Build a body just outside a roof's west wall, below its top, and push east into it.
    const r = a.roofs[6]!;
    const body = createArenaBody(r.x - r.hw - 2, r.h - 6, r.z);
    body.grounded = false;
    for (let i = 0; i < 20; i++) stepArenaBody(a, body, input({ moveX: -1 }), 1 / 30);
    expect(body.x).toBeLessThanOrEqual(r.x - r.hw);
    // Mantle: airborne, feet 0.8 m under the top, moving in.
    const m = createArenaBody(r.x - r.hw - 0.6, r.h - 0.8, r.z);
    m.grounded = false;
    m.vx = 3;
    for (let i = 0; i < 6; i++) stepArenaBody(a, m, input({ moveX: -1 }), 1 / 30);
    expect(m.y).toBeGreaterThanOrEqual(r.h - 1e-6);
  });

  it("grapples to a roof face in range and pulls toward it; the rope needs a cooldown after release", () => {
    const a = generateArena("sky-5");
    const from = a.roofs[0]!;
    const to = a.roofs[1]!;
    const body = createArenaBody(from.x, from.h, from.z);
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const yaw = Math.atan2(-dx, dz); // sim forward is (-sin yaw, cos yaw)
    const pitch = Math.atan2(to.h - 0.5 - (from.h + 1.6), Math.hypot(dx, dz)); // aim at the face or top, not over it
    const hit = rayRoof(a, from.x, from.h + 1.6, from.z, -Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch), 200);
    expect(hit?.roof.id).toBe(to.id);
    expect(grappleTarget(a, body, yaw, pitch)).not.toBeNull();
    const before = Math.hypot(to.x - body.x, to.z - body.z);
    for (let i = 0; i < 30; i++) stepArenaBody(a, body, input({ yaw, pitch, line: true }), 1 / 30);
    expect(body.anchored || body.lineCooldown > 0).toBe(true);
    expect(Math.hypot(to.x - body.x, to.z - body.z)).toBeLessThan(before);
    stepArenaBody(a, body, input({ yaw, pitch, line: false }), 1 / 30);
    expect(body.anchored).toBe(false);
    expect(body.lineCooldown).toBeGreaterThan(0);
    expect(body.lineCooldown).toBeLessThanOrEqual(LINE_COOLDOWN);
  });
});

it("no neon hue sits near the hot-roof orange", () => {
  for (const hue of NEON_HUES) {
    const d = Math.abs(hue - 0.05);
    expect(Math.min(d, 1 - d)).toBeGreaterThanOrEqual(0.12);
  }
});

it("a hook landing keeps clear of every solid prop on the roof", () => {
  let crowded = 0;
  let total = 0;
  for (const seed of ["hook-a", "hook-b", "hook-c", "hook-d"]) {
    const arena = generateArena(seed);
    for (const from of arena.roofs) {
      const body = createArenaBody(from.x, from.h, from.z);
      for (let k = 0; k < 24; k++) {
        const yaw = (k / 24) * Math.PI * 2;
        for (const pitch of [-0.2, 0.05, 0.3]) {
          const t = grappleTarget(arena, body, yaw, pitch);
          if (!t) continue;
          total++;
          const roof = roofAt(arena, t.x, t.z, 0.01);
          expect(roof).not.toBeNull();
          for (const p of arena.props) {
            if (p.roof !== roof!.id || !p.solid) continue;
            if (Math.abs(t.y - (p.h + 0.6)) < 0.01) continue; // a landing on the prop's own top
            const clear = Math.max(Math.abs(p.x - t.x) - p.hw, Math.abs(p.z - t.z) - p.hd);
            // Fully clear whenever the roof allows it; never inside a box (body radius 0.4).
            if (clear < HOOK_CLEARANCE - 0.05) crowded++;
            expect(clear).toBeGreaterThanOrEqual(0.45);
          }
        }
      }
    }
  }
  expect(crowded).toBeLessThan(total * 0.05);
});

it("a fast fall lands on the roof or the prop under it at the server's 30 Hz step, never through it", () => {
  const a = generateArena("drop-a");
  for (const dt of [1 / 30, 1 / 20]) {
    // Drop heights sweep the sub-tick phase: whether the top is crossed by more than the wall
    // threshold in one step depends on where in the step the crossing falls.
    for (let k = 0; k < 24; k++) {
      const drop = 6 + k * 0.29;
      for (const r of a.roofs) {
        // A clear spot: the roof centre, nudged off any solid prop.
        let x = r.x;
        const z = r.z;
        for (const p of a.props) if (p.roof === r.id && p.solid && Math.abs(p.x - x) <= p.hw + 0.6 && Math.abs(p.z - z) <= p.hd + 0.6) x = p.x + p.hw + 1.0;
        const body = createArenaBody(x, r.h + drop, z);
        body.grounded = false;
        body.floor = -1;
        let steps = 0;
        while (!body.grounded && steps++ < 200) {
          const res = stepArenaBody(a, body, input(), dt);
          expect(res.died, `roof ${r.id} drop=${drop.toFixed(2)} dt=${dt.toFixed(3)} fell through`).toBe(false);
        }
        expect(body.grounded).toBe(true);
        expect(body.floor).toBe(r.id);
        expect(body.y).toBeCloseTo(r.h, 5);
      }
    }
    // Onto a tall prop: the body stops on its top, not beside it.
    const tall = a.props.find((p) => p.solid && p.h - a.roofs[p.roof]!.h >= 1.0 && p.hw >= 0.5 && p.hd >= 0.5)!;
    expect(tall).toBeDefined();
    const body = createArenaBody(tall.x, tall.h + 10, tall.z);
    body.grounded = false;
    body.floor = -1;
    let steps = 0;
    while (!body.grounded && steps++ < 200) expect(stepArenaBody(a, body, input(), dt).died).toBe(false);
    expect(body.grounded).toBe(true);
    expect(body.y).toBeCloseTo(tall.h, 5);
    expect(Math.abs(body.x - tall.x)).toBeLessThan(0.01);
  }
});

it("a hook thrown at a higher roof's wall lands the body on that roof, never in the street", () => {
  // The bots' travel move: aim just under the target's ledge from the centre of a lower roof and
  // hold the line. Every such ride must end grounded on the target.
  let rides = 0;
  const lost: string[] = [];
  for (const seed of ["climb-a", "climb-b", "climb-c"]) {
    const a = generateArena(seed);
    for (const from of a.roofs) {
      for (const to of a.roofs) {
        if (to.id === from.id || to.h <= from.h + 2 || rides >= 60) continue;
        const d = Math.hypot(to.x - from.x, to.z - from.z);
        if (d > GRAPPLE_RANGE * 0.8 || d < 6) continue;
        const body = createArenaBody(from.x, from.h, from.z);
        const dx = to.x - from.x;
        const dz = to.z - from.z;
        const yaw = Math.atan2(-dx, dz);
        const pitch = Math.atan2(to.h - 0.3 - (from.h + 1.6), Math.hypot(dx, dz));
        stepArenaBody(a, body, input({ yaw, pitch }), 1 / 60); // settle: a fresh body learns its floor on its first step
        expect(body.floor).toBe(from.id);
        const first = stepArenaBody(a, body, input({ yaw, pitch, line: true }), 1 / 60);
        if (!first.attached) continue;
        rides++;
        let landed = false;
        for (let i = 0; i < 60 * 8 && !landed; i++) {
          const wasAnchored = body.anchored;
          const r = stepArenaBody(a, body, input({ yaw, pitch, line: true, moveZ: 1 }), 1 / 60);
          if (r.died) break;
          if (wasAnchored && !body.anchored) {
            // The rope lets go over the roof proper, never over its last few centimetres.
            expect(Math.abs(body.x - to.x), `${seed} ${from.id}->${to.id} released at the x edge`).toBeLessThanOrEqual(to.hw - 0.5);
            expect(Math.abs(body.z - to.z), `${seed} ${from.id}->${to.id} released at the z edge`).toBeLessThanOrEqual(to.hd - 0.5);
          }
          if (body.grounded && body.floor === to.id) landed = true;
        }
        if (!landed) lost.push(`${seed} ${from.id}(${from.h})->${to.id}(${to.h}) d=${d.toFixed(0)} end y=${body.y.toFixed(1)} grounded=${body.grounded} floor=${body.floor}`);
      }
    }
  }
  expect(rides).toBeGreaterThan(30);
  expect(lost, lost.join("\n")).toEqual([]);
});

it("a strafe moves the body along moveDirection, so an edge guard built on it predicts the right side", () => {
  const a = generateArena("strafe-a");
  const r = a.roofs[0]!;
  for (const [mx, mz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0.7, -0.7],
  ] as const) {
    const yaw = 0.9;
    const body = createArenaBody(r.x, r.h, r.z);
    for (let i = 0; i < 30; i++) stepArenaBody(a, body, input({ moveX: mx, moveZ: mz, yaw }), 1 / 60);
    const d = moveDirection(yaw, mx, mz);
    const dx = body.x - r.x;
    const dz = body.z - r.z;
    const len = Math.hypot(dx, dz);
    expect(len).toBeGreaterThan(0.2);
    expect(dx / len).toBeCloseTo(d.x / Math.hypot(d.x, d.z), 1);
    expect(dz / len).toBeCloseTo(d.z / Math.hypot(d.x, d.z), 1);
  }
  // Forward is (-sin, cos); right is (-cos, -sin).
  expect(moveDirection(0, 0, 1).x).toBeCloseTo(0);
  expect(moveDirection(0, 0, 1).z).toBeCloseTo(1);
  expect(moveDirection(0, 1, 0).x).toBeCloseTo(-1);
  expect(moveDirection(0, 1, 0).z).toBeCloseTo(0);
});
