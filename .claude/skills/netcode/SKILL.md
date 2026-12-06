---
name: netcode
description: Multiplayer netcode for SHEARLINE on Colyseus 0.18 — the authoritative fixed-step loop, shared step function, client prediction and reconciliation, interpolation delay, lag-compensated rewind, input sanitising and speed validation, reconnection, interest management, and the tests that prove no desync. Use for any change to MatchRoom, the shared sim, the client's predict/reconcile path, or anti-cheat.
---

# Netcode (Colyseus 0.18, three fixed rules)

1. **The server is the only truth.** Clients send intent (`MoveInput`: `moveX/moveZ` int8,
   `jump`, `yaw`, `pitch`, `fire`, `saw`, `line`), never positions. `stepBody` in
   `@shearline/shared` is the SAME module the client predicts with and the server simulates with.
2. **Fixed timestep.** `setFixedTimestep(step, 30)` on the room advertises 30 Hz to predicting
   clients. Never `setInterval` game logic; never read wall-clock inside the step.
3. **Deterministic shared sim.** No `Math.random()` in `@shearline/shared` (seeded `rng` only),
   no floating-point order changes between client and server, no DOM or THREE imports.

## What 0.18 gives us (and where it lives)

- `defineInput(MoveInput, { bufferMaxSize: 64, idle })` — `MatchRoom.ts`; inputs are buffered per
  client and consumed by the step. Sanitise here: the shared step normalises `moveX/moveZ` when
  their length exceeds 1 (diagonals and hacked magnitudes are both clamped), yaw/pitch are
  `float32`; pitch is clamped to ±π/2 in `MatchRoom` before the step. Add any new input field with a clamp in the same place.
- `allowRewindState({ maxRewindMs: 500 })` + `rewind.attachAll(players, { fields })` — hitscan
  resolves against what the shooter saw. SHEARLINE's Saw and shots use this; a Line anchor does
  not (it anchors to the tower, which is static per step).
- Prediction on the client: `@colyseus/sdk` `predict.value(player, "x")` gives the predicted
  value for you and the interpolated value for others. Never read raw state for rendering.
- Reconnection: `onDrop` → `allowReconnection(client, 30)`, `onReconnect` restores the view.
  the seat is held for those 30 s, so no bot backfills it (backfill only replaces bots).
- Rooms: `defineRoom(MatchRoom).filterBy(["seed"])` — a seed is a room key; the load tool and
  e2e use distinct seeds so parallel runs never share a tower. `maxClients = 12`, `lock()` at 60 s.

## Interpolation

Remote players are rendered in the past by the SDK's interpolation delay. Banana Rocket's
`net.ts` rule applies: render `interpDelay` behind, interpolate between the two snapshots that
bracket that moment, and expose `bufferedSnaps`/`interpolating` so a starved buffer is visible in
a probe instead of guessed at. 80 ms is the right default at 30 Hz.

## Anti-cheat that server authority buys

Speed hacks, teleports, item duplication, instant kills and cooldown abuse die at the input
boundary because the client cannot assert state. What it does not buy: aimbots (valid inputs,
inhuman timing) and data-only wallhacks. Mitigations in this repo: `StateView` per client
(`attachView`) so a client only receives what it could plausibly see, the token bucket
`guarded()` (burst 10, 5/s, kick after 30 drops), the name sanitiser, and per-player event
tracking so behaviour can be audited after the round.

## Tests that count

- `packages/shared` vitest: every movement rule has a test (ramps keep their slab, void drop,
  Line speed cap). A netcode change without a shared test is not done.
- `tools/load/src/index.ts --players 12 --rooms 3 --seconds 400`: overruns must stay 0 and the
  three seeded rooms must produce different results.
- `tools/e2e/match.e2e.ts`: two real browsers, lobby fills, clock runs, voice live.
- Measure before tuning: `[fall]`, `[death]`, `[lever]` server log lines are the evidence.

## Do not

- Do not send positions from the client, ever, even "just for the camera".
- Do not add a per-client timer; use the step's `ctx.dt`.
- Do not bump the tick rate without re-running the load tool: 30 → 60 Hz doubles rewind memory
  and snapshot bandwidth for twelve players.
