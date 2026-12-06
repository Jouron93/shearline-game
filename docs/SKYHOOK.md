# SKYHOOK — the pivot (2026-10-07)

The operator played SHEARLINE on a pad and rejected the concept itself: "I hate the concept in
general, make something different." The agent research reviews said the same
in gentler words: seven systems in match one, no reason to leave the roof, nobody meets anybody
across 72 segments, a camera that trails the player. SHEARLINE stays in git history; this is the
replacement, built on the parts that work.

## The pitch

**Hook, hold, hunt.** A first-person arena shooter across the rooftops of a brutalist city at
dusk. Grapple between roofs, fight with Halo-style recharging shields so every duel is a dance,
respawn in four seconds so death costs seconds, and chase one Hot Roof that moves every 45 s so
the whole lobby converges and fights there. Five-minute rounds, kill streaks, a scoreboard.

What is unique: three-dimensional grapple movement is the traversal, not a gadget. Rooftops are
islands; the grapple is the only way between them, and a grapple mid-fight is a dodge, an escape
and an attack angle at once.

## What carries over

Colyseus 0.18 room, fixed 30 Hz step, prediction and rewind (`netcode` skill); the shared
deterministic movement with the Line (grapple) and fall physics; hitscan with headshots and the
hit confirmation; the city world, lighting and post stack; synthesised audio with positional
one-shots; the HUD type, panels and hit markers; gamepad with aim assist; the rigged tenant for
other players; e2e and probe tooling; the skills.

What is cut: the tower, shearing, the auction, pods, seats, the lever, Shear votes, the market,
Tower Lifetime, contracts in their current form.

## Rules (v1)

- 8–12 players, free-for-all; `maxClients 12`, bots fill.
- Rooftops: 14–18 flat roofs of varying height (12–48 m) and size (10–24 m) on a 120 m square,
  gaps 8–20 m, a few bridges and billboards for cover, a ground that kills (fall out = respawn).
- Movement: 7 m/s run, 5.5 jump, the Line (grapple) to any roof surface within 40 m, momentum
  kept; mantling onto a ledge when the capsule top clears it.
- Combat: one rifle (bolt: 26 dmg, 0.32 s), one shotgun pickup per roof cluster; shields 70 +
  health 100, shield recharges 5 s after last damage at 35/s; headshot 1.6×. Time-to-kill ≈ 1.3 s
  on a shielded target, 0.6 s on a stripped one.
- Respawn: 4 s, at the roof farthest from the nearest enemy, 2 s spawn protection.
- Hot Roof: one roof is hot for 45 s; standing on it earns 1 point per second (contested = no
  points); a kill anywhere earns 3, a kill on the hot roof 5. Next hot roof announced 10 s
  before it moves, always ≥ 30 m away. First to 150 or the leader at 5:00 wins.
- Streaks: 3 kills without dying = Overshield (+70, decays), 5 = a second grapple charge.

## First-person

Camera at the eyes (y + 1.62), no smoothing, FOV 90 (pad 80), viewmodel: right hand with the
rifle, grapple hook in the left on use; sway from look delta, bob from speed, kick on fire, dip
on land. The own figure is not rendered; others use the rigged tenant with a shield shimmer.

## Build order (each step playable with bots, each proven by probe/e2e)

1. `ArenaRoom` + rooftop map generator in shared (seeded), spawn, respawn, Hot Roof, scoring.
2. First-person camera + viewmodel in the client; the HUD: shield/health bars, score, hot roof
   marker and compass pip, kill feed, streak banner, scoreboard on Tab.
3. Shields and TTK in the shared combat; hit confirmation already exists.
4. Bots: rooftop navigation by grapple graph (roof-to-roof edges within range), hunt the hot roof.
5. Audio: shield break/recharge, grapple, respawn, point ticks; the beat follows the hot roof
   timer. World: hot roof beacon, billboards, cables.
6. Load test 12 bots × 3 rooms; e2e with two browsers; the operator's pad session.
