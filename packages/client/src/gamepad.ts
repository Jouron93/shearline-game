/**
 * Gamepad reader, ported from Banana Shipment's `gamepad.ts` and trimmed to SHEARLINE's verbs.
 *
 * A READER, not a controller: `pollPad()` returns what the sticks and buttons are doing now and
 * `InputState` decides what that means. Two lessons carried over:
 * - a stick is an angular VELOCITY, so look rates are per second and the caller multiplies by
 *   dt (a mouse is a displacement and is consumed raw);
 * - the deadzone is radial (a disc, rescaled), never per axis, so a gentle diagonal does not snap
 *   to a cardinal direction.
 * Triggers get release hysteresis so a resting finger cannot chatter, and the look magnitude is
 * squared so fine aim lives in the first part of the travel without lowering the top rate.
 */
export interface PadSnapshot {
  active: boolean;
  /** Look rates in radians per second at the current deflection. */
  lookX: number;
  lookY: number;
  moveX: number;
  moveZ: number;
  fire: boolean;
  line: boolean;
  jump: boolean;
  saw: boolean;
  /** Edge-triggered this poll. */
  loot: boolean;
  bid: boolean;
  pod: boolean;
  haunt: boolean;
  menu: boolean;
}

const EMPTY: PadSnapshot = { active: false, lookX: 0, lookY: 0, moveX: 0, moveZ: 0, fire: false, line: false, jump: false, saw: false, loot: false, bid: false, pod: false, haunt: false, menu: false };

/** Standard-mapping indices (w3c "standard" gamepad). */
const B = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, START: 9 } as const;
const TRIGGER_ON = 0.15;
const TRIGGER_OFF = 0.1;
/** Full-deflection look rate, radians per second (≈ 250°/s), before sensitivity and the boost. */
const LOOK_RATE = 4.0;
/** Pitch is slower than yaw, as on every console shooter. */
const PITCH_SCALE = 0.75;
const LOOK_CURVE = 1.5;
const DEADZONE = 0.07;
/** Pinning the stick for longer than this ramps the rate up to BOOST× over the next 0.25 s. */
const BOOST_AFTER = 0.25;
const BOOST = 1.6;
let pinnedSince = 0;

let prev: boolean[] = [];
let prevTrigger = { lt: false, rt: false };

function firstPad(): Gamepad | null {
  if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") return null;
  for (const p of navigator.getGamepads()) if (p && p.connected) return p;
  return null;
}

function edge(pressed: boolean, idx: number): boolean {
  const was = prev[idx] ?? false;
  prev[idx] = pressed;
  return pressed && !was;
}

/** Radial deadzone: kill the centre as a disc, then rescale the rest over the full range. */
function radial(x: number, y: number, dz: number): [number, number] {
  const mag = Math.hypot(x, y);
  if (mag <= dz) return [0, 0];
  const k = Math.min(1, (mag - dz) / (1 - dz)) / mag;
  return [x * k, y * k];
}

export function padConnected(): boolean {
  return firstPad() !== null;
}

export function pollPad(sensitivity: number, focused: boolean): PadSnapshot {
  const pad = firstPad();
  if (!pad) return EMPTY;
  const ax = pad.axes;
  const btn = pad.buttons;
  if (!focused) {
    for (let i = 0; i < btn.length; i++) prev[i] = btn[i]?.pressed ?? false;
    prevTrigger = { lt: false, rt: false };
    return EMPTY;
  }
  const [mx, mz] = radial(ax[0] ?? 0, ax[1] ?? 0, DEADZONE);
  const [rx, ry] = radial(ax[2] ?? 0, ax[3] ?? 0, DEADZONE);
  const mag = Math.hypot(rx, ry);
  let curved = mag > 0 ? Math.pow(mag, LOOK_CURVE) / mag : 0;
  // Turn acceleration: a stick held at the stop wants a fast 180, not the same crawl as a nudge.
  const now = performance.now();
  if (mag > 0.92) {
    if (pinnedSince === 0) pinnedSince = now;
    const held = (now - pinnedSince) / 1000;
    if (held > BOOST_AFTER) curved *= 1 + (BOOST - 1) * Math.min(1, (held - BOOST_AFTER) / 0.2);
  } else pinnedSince = 0;
  const ltRaw = btn[B.LT]?.value ?? 0;
  const rtRaw = btn[B.RT]?.value ?? 0;
  const lt = ltRaw > (prevTrigger.lt ? TRIGGER_OFF : TRIGGER_ON);
  const rt = rtRaw > (prevTrigger.rt ? TRIGGER_OFF : TRIGGER_ON);
  prevTrigger = { lt, rt };
  const idle = mx === 0 && mz === 0 && mag === 0 && !lt && !rt && !btn.some((b) => b.pressed);
  return {
    active: !idle || lastActive(pad),
    // Firing steadies the view: tracking a target is easier at three quarters of the rate.
    lookX: rx * curved * LOOK_RATE * sensitivity * (rt ? 0.75 : 1),
    lookY: ry * curved * LOOK_RATE * PITCH_SCALE * sensitivity * (rt ? 0.75 : 1),
    moveX: mx,
    moveZ: -mz, // stick up is -1; forward is +1 in the sim
    fire: rt || (btn[B.RT]?.pressed ?? false),
    line: lt || (btn[B.LT]?.pressed ?? false),
    jump: btn[B.A]?.pressed ?? false,
    saw: btn[B.X]?.pressed ?? false,
    loot: edge(btn[B.B]?.pressed ?? false, B.B),
    bid: edge(btn[B.Y]?.pressed ?? false, B.Y),
    pod: edge(btn[B.RB]?.pressed ?? false, B.RB),
    haunt: edge(btn[B.LB]?.pressed ?? false, B.LB),
    menu: edge(btn[B.START]?.pressed ?? false, B.START),
  };
}

/** A pad stays "active" (owns the HUD hints, counts as captured input) for 3 s after it last moved. */
let activeUntil = 0;
function lastActive(pad: Gamepad): boolean {
  const moved = pad.axes.some((a) => Math.abs(a) > DEADZONE) || pad.buttons.some((b) => b.pressed);
  if (moved) activeUntil = performance.now() + 3000;
  return performance.now() < activeUntil;
}

export function resetPadEdges(): void {
  prev = [];
  prevTrigger = { lt: false, rt: false };
}

/**
 * Force feedback. `playEffect` pre-empts the previous call, so a per-frame call is sixty
 * cancellations a second and the motors never spin up (Banana Shipment's haptics.ts). A jolt
 * asks for one short effect and refuses to re-issue within its own duration.
 */
let joltUntil = 0;
export function jolt(strength: number, ms = 120): void {
  const pad = firstPad();
  const actuator = (pad as (Gamepad & { vibrationActuator?: { playEffect?: (type: string, p: Record<string, number>) => Promise<string> } }) | null)?.vibrationActuator;
  if (!actuator?.playEffect) return;
  const now = performance.now();
  if (now < joltUntil) return;
  joltUntil = now + ms;
  const s = Math.max(0, Math.min(1, strength));
  void actuator.playEffect("dual-rumble", { duration: ms, strongMagnitude: s, weakMagnitude: s * 0.6 }).catch(() => undefined);
}
