import { schema, t, type SchemaType } from "@colyseus/schema";

/** One input per fixed step. Flat primitives only (Colyseus input contract). */
export const MoveInput = schema({
  moveX: t.float32(),
  moveZ: t.float32(),
  jump: t.boolean(),
  yaw: t.float32(),
  pitch: t.float32(),
  fire: t.boolean(),
  saw: t.boolean(),
  line: t.boolean(),
});
export type MoveInputT = SchemaType<typeof MoveInput>;

export const Player = schema({
  id: t.string(),
  name: t.string(),
  bot: t.boolean(),
  x: t.float32(),
  y: t.float32(),
  z: t.float32(),
  yaw: t.float32(),
  vx: t.float32(),
  vy: t.float32(),
  vz: t.float32(),
  grounded: t.boolean(),
  anchored: t.boolean(),
  anchorX: t.float32(),
  anchorY: t.float32(),
  anchorZ: t.float32(),
  lineCooldown: t.float32(),
  floor: t.uint8(),
  hp: t.int16(),
  alive: t.boolean(),
  /** Dead and now a Shear. */
  shear: t.boolean(),
  bagValue: t.int32().view(),
  bagCount: t.uint8().view(),
  safeValue: t.int32().view(),
  kills: t.uint8(),
  wrath: t.int32(),
  squad: t.string(),
  /** Seat state: 0 none, 1 won, 2 boarded, 3 extracted, 4 chute, 5 purged. */
  seat: t.uint8(),
  /** Pod number 1–4 once a seat is won, 0 otherwise. */
  pod: t.uint8(),
});
export type PlayerT = SchemaType<typeof Player>;

export const SegmentState = schema({
  id: t.uint8(),
  /** 0 standing, 1 cracking, 2 gone, 3 haunted (cracking look, will not shear). */
  status: t.uint8(),
  columns: t.uint8(),
});

export const Container = schema({
  id: t.uint16(),
  seg: t.uint8(),
  x: t.float32(),
  z: t.float32(),
  vault: t.boolean(),
  opened: t.boolean(),
});

export const MatchState = schema({
  seed: t.string(),
  /** 0 lobby, 1 drop, 2 play, 3 auction closed (climb), 4 launched, 5 results. */
  phase: t.uint8(),
  /** Match seconds. */
  t: t.float32(),
  players: t.map(Player),
  segments: t.array(SegmentState),
  containers: t.array(Container),
  /** Bid heat 0..1 without amounts. */
  pressure: t.float32(),
  clearingPrice: t.int32(),
  /** Collapse votes tally, segment id → votes, for the Shear HUD. */
  votes: t.map("uint8"),
});
export type MatchStateT = SchemaType<typeof MatchState>;

// ---- SKYHOOK (docs/SKYHOOK.md) -------------------------------------------------------------

export const ArenaPlayer = schema({
  id: t.string(),
  name: t.string(),
  bot: t.boolean(),
  x: t.float32(),
  y: t.float32(),
  z: t.float32(),
  yaw: t.float32(),
  pitch: t.float32(),
  vx: t.float32(),
  vy: t.float32(),
  vz: t.float32(),
  grounded: t.boolean(),
  anchored: t.boolean(),
  anchorX: t.float32(),
  anchorY: t.float32(),
  anchorZ: t.float32(),
  lineCooldown: t.float32(),
  hp: t.int16(),
  shield: t.int16(),
  alive: t.boolean(),
  score: t.int32(),
  kills: t.uint8(),
  deaths: t.uint8(),
  streak: t.uint8(),
  /** Seconds until respawn while dead. */
  respawnIn: t.float32(),
  /** Spawn protection active. */
  shielded: t.boolean(),
  /** Roof id under the feet (255 airborne). */
  roof: t.uint8(),
});
export type ArenaPlayerT = SchemaType<typeof ArenaPlayer>;

export const ArenaState = schema({
  seed: t.string(),
  /** 0 lobby, 1 play, 2 results. */
  phase: t.uint8(),
  t: t.float32(),
  players: t.map(ArenaPlayer),
  /** The Hot Roof id, when it stops being hot, and the one announced next (-1 none). */
  hot: t.uint8(),
  hotUntil: t.float32(),
  nextHot: t.int16(),
  leader: t.string(),
  /** Whoever is scoring on the hot roof right now ("" when empty or contested). */
  holder: t.string(),
});
