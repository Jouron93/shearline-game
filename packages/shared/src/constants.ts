/** World and match constants. Floor 0 is the lowest floor; FLOORS - 1 is the roof. */
export const FLOORS = 9;
export const ROOF = FLOORS - 1;
export const SEGMENT_SIZE = 12; // metres per segment side
export const FLOOR_HEIGHT = 4; // metres between floors
export const RING = [
  [0, 0], [1, 0], [2, 0],
  [2, 1], [2, 2],
  [1, 2], [0, 2],
  [0, 1],
] as const; // 8 segments around the central shaft, clockwise from the corner
export const SEGMENTS_PER_FLOOR = RING.length;

export const MATCH_SECONDS = 360;
export const MAX_PLAYERS = 12;
export const PODS = 4;
export const SEATS_PER_POD = 2;
export const SEATS = PODS * SEATS_PER_POD;
export const SQUAD_MAX = 2;

export const TICK_RATE = 30;
export const TICK_DT = 1 / TICK_RATE;

export const PLAYER_RADIUS = 0.4;
export const PLAYER_HEIGHT = 1.8;
export const PLAYER_HP = 100;
export const MOVE_SPEED = 6;
export const JUMP_SPEED = 5.5;
export const GRAVITY = -18;
export const SAFE_FALL_FLOORS = 1; // falling one floor is free
export const FALL_DAMAGE_PER_FLOOR = 25; // beyond the free floor

/** No shooting or sawing before this: the drop and the first look at the tower are safe. */
export const SPAWN_GRACE_SECONDS = 12;

/** A ramp is 12 m and walking speed 6 m/s: the warning must let you clear one. */
export const CRACK_WARNING_SECONDS = 2.4;
export const SHEAR_VOTE_SECONDS = 5; // the dead vote this often

export const AUCTION_CLOSE_SECONDS = 300; // T-60
export const PODS_LAUNCH_SECONDS = 345; // T-15
export const AUCTION_RESERVE = 20; // minimum loot value for a seat

export const SAFE_POCKET_SLOTS = 1;
