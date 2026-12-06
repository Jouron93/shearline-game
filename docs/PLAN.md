# SHEARLINE — Master Plan

*Twelve people in a tower that is coming apart. The living cut the floor out from under each other.
The dead decide what falls next. Four pods leave. Bid your loot for a seat.*

Status: approved concept, M0 scaffold done, M1 shared simulation in progress. Research log:
`docs/research/RESEARCH_LOG.md` (every decision below cites it). Spec: `docs/superpowers/specs/`.

## 1. The claim

No shipped game combines these, and each one is backed by evidence that it retains players:

| Pillar | What it is | Why it is in (research) |
| --- | --- | --- |
| **Structural combat** | Your primary tools are a **Saw** (cuts columns and floor edges) and an **anchor Line** (swing across the hollow shaft, tether a player to a segment). Load redistributes through a support graph; overloaded segments crack for 1.5 s, then shear. One sidearm (Bolt) for familiarity. | The Finals' most praised skill is dropping the floor under enemies ("Double Drop"); Rocket League / Apex retain for thousands of hours on a tiny physics verb set with emergent tech; load-propagation graphs are the expressive, legible destruction model (RFG, CSC8498). |
| **The dead shear the floors** | Death flips you to a **Shear**. Every 5 s you vote which eligible segment goes next; one **Haunt** (false crack) per life; you earn **Wrath** for collapse kills. Nobody spectates. | Crawl proved "dead players are the hazard" keeps everyone playing; interval voting on obstacles is the best-liked crowd mechanic (CHI '21, Hyper Scape); elimination boredom is the genre's biggest churn hole (TTT data). |
| **Shear Market** | Shears bet Wrath on who extracts, pari-mutuel pool, totals hidden until the auction closes. Winnings become next-match stake and Depth Rating. | Pari-mutuel pools are self-balancing and proven (Toribash, Twitch Predictions); hidden totals stop information leaks (TTT karma betting); an order-book market on eliminated players is an open design space (v2). |
| **Seat auction** | Four pods, two seats each. Uniform-price sealed bid in loot value: top bids win, all pay the first losing bid, payment burned cheapest-first. Duos bid as one. | Second-price removes bid-shading load ("bid what it is worth to you"); real opportunity cost + variable item value + information balance are the three auction-design criteria. |
| **The Hatch** | Seat-mates can purge each other at launch and take the bag, at the cost of their own safe pocket. | Betrayal with unenforced promises is the richest social-play engine (Diplomacy, Robinson's "Ruse, Trust, and the Fiction of Betrayal"). |
| **Whispers** | Proximity voice for the living (WebRTC mesh + PannerNode). Shears can speak only near cracking segments, voice distorted. Your dead duo partner is your radar. | Proximity voice is now core to the genre (Lethal Company, Content Warning, Arc Raiders); friends in-game cut churn 40–50 %. |
| **Pulse** | The collapse lands on the beat of the score; tempo and layers rise as the tower dies. Soft enforcement, no action locks. | Hellsinger's layered-reward model beat BPM's hard lock for broad appeal; Hi-Fi Rush synced the environment, not just enemies. |
| **Tower Lifetime** | One tower persists across matches until it is a skeleton, then a new tower rises. | Persistent destruction across rounds is unexplored in round-based shooters; wipe cadence data (Rustalyzer) says monthly-scale resets keep 83 % of day-6 population vs 13 % for weekly. |
| **Soft failure, hard clock** | Safe pocket keeps one item on death; 6-minute rounds; collapse front rises from floor 1 at 45 s; auction closes at 300 s; pods launch at 345 s; roof gone at 360 s. | Arc Raiders' softened failure + hard timer; short-format BRs cut the "looted but no fight" dead middle. |
| **Sixty seconds** | Link → name → in a match in under 15 s; first loot inside 30 s; account only after first extraction; the first match scripts one near-miss and one safe-pocket extraction. | Core play inside 60 s and "fun" by 90 s is the FTUE consensus; the first failure should be designed. |

## 2. Core loop (one round, 6:00)

1. **Drop (0:00–0:45).** Twelve players land on the roof. Pods are visible. Roof loot is scraps.
2. **Descend (0:45–4:00).** Floors 1→8 enter their shear windows bottom-up. Loot value climbs with depth; vaults on floors 1–3 pay an epic or better with a ticking reveal. Players cut, line, fight, ally.
3. **Die → Shear.** Dead players vote the next shear, haunt, whisper, and bet.
4. **Bid (5:00).** Auction closes. Pressure gauge shows bid heat, never amounts. Winners pay the clearing price, burned.
5. **Climb (5:00–5:45).** Winners race to their pod as the front rises. Losers take the chute with their safe pocket only.
6. **Launch (5:45).** Hatch moment. Pods leave. Roof shears at 6:00. Results, Shear Market payout, Depth Rating, clip link.

## 3. Systems

**Shared simulation (`packages/shared`, done in M1):** seeded tower (9 floors × 8 ring segments around a hollow shaft, 2 ramps per floor, vaults on floors 0–2), collapse schedule with Shear votes and haunts, kinematic controller (camera-relative, jump, fall damage past one free floor, shaft = death), loot tables with soft pity, uniform-price auction with cheapest-first burn, ray-vs-capsule hitscan.

**Structure (M2):** support graph over segments and 4 columns per segment; `capacity` per column; the Saw removes a column; load re-propagates from the roof down (BFS from grounded pieces, directed load); a segment over capacity becomes `pending` with the standard crack warning. Scheduled collapse and player cuts share one state. Replicated as segment states, never physics.

**Anchor line (M2/M3):** fire in mid-air; rope + input + gravity weighted sum (Titanfall model); momentum conserved on release; tether mode pins a player to a segment for 2 s.

**Server (`packages/server`, Colyseus 0.18):** `defineInput`, `setFixedTimestep(step, 30)`, `allowRewindState({ maxRewindMs: 500 })` for hitscan and saw hits, per-connection token bucket, schema-validated inputs, input-count-vs-ticks speed check, bots fill to 12 (Yuka steering + utility scoring, weighted-random choice), SQLite for tower state, accounts, stash, rating, markets.

**Client (`packages/client`, Vite + Three.js r186):** `three/webgpu` + `three/tsl` only, InstancedMesh per tile type, Kenney Modular Space Kit + Quaternius characters, pre-fractured debris via Blender Cell Fracture (swap at shear), TSL crack shader, Web Audio pulse score, hitstop + camera kick + coherent sound (the three impact-feel pillars), nipplejs dual sticks on phones, `canvas.captureStream` ring buffer for clips.

**Voice (M6):** WebRTC audio mesh for 12 (Opus 24 kbps, DTX), Colyseus as signaling, STUN plus a free TURN fallback; PannerNode per peer; Shear voices through a bandpass + delay only near cracking segments.

**Distribution (M8):** server on this PC behind Cloudflare Tunnel (RTT measured; direct port fallback), client on Cloudflare Pages, then CrazyGames Basic Launch (≤ 50 MB, land in gameplay, room info + invite link).

## 4. Milestones and proof

| M | Deliverable | Proof (exit codes go in the report) | Status 2026-10-07 |
| --- | --- | --- | --- |
| 0 | Scaffold, workspaces, lint, tests, GitHub repo | `npm test` green, `git push` ok | done |
| 1 | Shared sim + 40 unit tests | `npx vitest run` all green | done (59 tests) |
| 2 | Server match: structure graph, inputs, collapse, votes, bots, auction, lifecycle; load test | `npm run load -- --players 12` full round, 0 tick overruns | done; 3 rooms × 12 clients, 0 overruns |
| 3 | Playable client: tower, controller + prediction, line, saw, HUD, auction panel, results | Playwright: two browsers see each other move, cut, fall | done (`match` e2e 14 s) |
| 4 | Combat + loot + Shear role + market | Playwright kill → Shear → vote → shear kill; vitest market payout math | done; bots fight with human-like aim; `full` e2e covers loot → bid → board → results |
| 5 | Assets: CC0 kits wired, Blender pods/vaults/debris exported headless | `blender -b … -P export_glb.py` exit 0; every GLB loads headless | Tenant + pod built by headless Blender 4.5 and loaded; vault/debris kits pending |
| 6 | Voice, Hatch, squads, Tower Lifetime, accounts, Depth Rating, prestige | e2e duo extraction all-or-none; tower state persists across rooms | Hatch, duo invite links, Tower Lifetime, accounts, Depth Rating, weekly board done; voice and prestige pending |
| 7 | Juice: pulse score, hitstop, camera kick, death cam, clips | e2e death cam renders; audio graph builds | Pulse synth, SFX, shake, hitstop, death cam, bloom done; clips pending |
| 8 | Deploy, tunnel, Pages, CrazyGames submission, retention instrumented | public URL round completes from phone + desktop; RTT median recorded | tunnel template, serve script, production build, touch layout done; running the tunnel is the operator's call |

## 5. Research cadence

Every milestone opens with a search batch for its unknowns; findings and the decision they produced go in the research log before code. Standing questions still open: networked beat sync (NecroDancer Synchrony is the only shipped reference), TURN hosting at zero cost, order-book Shear Market for v2.

## 6. Risks and answers

- **Tunnel latency** (5–50 ms): rewind lag compensation; measure; direct port fallback.
- **Structural chaos** (Teardown's lesson: levels must be built for stress): the tower is designed for it, capacities are tuned in `shared`, and every cut has a 1.5 s warning.
- **Griefing via Hatch / votes**: purge costs the safe pocket; votes only pick among the floor already in its window; Shears cannot target the roof.
- **Voice abuse**: push-to-talk default, mute, `disableChat` honoured for portals.
- **Solo population**: bots fill to 12 from day one and read human (same flaws as humans, per Powerhoof).
