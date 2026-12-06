# SHEARLINE research log

Continuous web research feeds design decisions. Each entry: date, question, what the sources said,
and the decision it produced. Decisions are binding until a later entry overturns them.

## 2026-10-07 — Concept and retention

- 2026 breakout multiplayer hits are small-team, cheap, social, short-session, one weird hook
  (Meccha Chameleon 245k CCU solo dev; Wardogs 400k; the "friendslop" wave: Peak, R.E.P.O.,
  Burglin' Gnomes). Sources: gamingbible.com, tech4gamers.com, installbaseforum CCU thread.
- Arc Raiders retention pillars: risk/reward + hard timer, emergent PvPvE, softened failure
  (safe pocket), voluntary prestige instead of forced wipes (a million players chose to wipe).
  Sources: exitlag.com guide, pcgamesn.com expedition stats, gamerant wipe guide.
- Balatro / Vampire Survivors: zero friction, first real choice inside 60 s, pageantry on reward
  (ticking score, escalating sound), hidden preview for suspense. Sources: GMTK substack, kokutech.
- Retention science: progression retains early, social ties retain late (51k-player study);
  friends in game cut churn 40–50 %; ranked ladders drive session frequency; rank decay adds
  loss aversion. Sources: arxiv 1702.08005, juegostudio, gameanalytics 2026 benchmarks.
- FTUE: core play inside 60 s, "fun" by 90 s, defer account creation, design the first failure.
  Sources: blog.playio.co, gamegrowthadvisor, recognizingpatterns substack.
- **Decision:** extraction loop in a collapsing tower, auctioned extraction seats, safe pocket,
  squads share a pod all-or-none, Depth Rating with decay, optional prestige reset.

## 2026-10-07 — Originality and name

- No shipped multiplayer game combines collapsing tower + extraction + auctioned seats. Nearest:
  Tower Off (GMTK 2026 jam, single-player), Dark and Darker descent + zone, Arena Breakout
  gear-value gate.
- "Collapse" is claimed on Steam by ESDigital/Creoteam (2008) and an unreleased 5v5 FPS named
  Collapse is in playtest. "Shearline" has no game, store page, or mark found.
- **Decision:** the game is SHEARLINE.

## 2026-10-07 — Stack

- Colyseus 0.18: `defineInput`, `setFixedTimestep(step, 30)`, `allowRewindState({maxRewindMs})`,
  `rewind.attachAll`, `rewind.lastSeenBy(sessionId)`; client `Predict.get(room)` with
  `predict.reconciler`, `predict.attachAll`, `predict.spawns`, `predict.tick(now)`.
  Source: docs.colyseus.io/netcode/*.
- Three.js r186: WebGPURenderer production-grade with WebGL 2 fallback; import from
  `three/webgpu` and `three/tsl` only; `await renderer.init()` or use `setAnimationLoop`;
  no ShaderMaterial/onBeforeCompile; PCFSoftShadowMap removed. Sources: utsubo.com migration
  guide, threejsresources.com.
- Cloudflare Tunnel adds 5–50 ms on WebSockets; fine for lobby, marginal for twitch. Durable
  Objects free tier (100k req/day) cannot carry a 30 Hz input stream. Sources: splatterfacegames
  issue #6, Cloudflare DO pricing, flare-tanks README.
- CC0 assets: Kenney Modular Space Kit 1.0 (2026, 40 files, glTF), Quaternius Universal Base
  Characters (rigged, glTF, CC0), Gobkit 38 rigged GLB characters, Poly Haven textures.
- Local AI assets on a 16 GB card: Hunyuan3D 2.0 full texture fits; 2.1 shape-only (10 GB);
  original TRELLIS fits; UniRig (MIT) auto-rigs. Optional lane only.
- Blender 4.5 headless: `blender -b file.blend -P script.py -- args`;
  `bpy.ops.export_scene.gltf(filepath=, export_format='GLB', export_apply=True,
  export_draco_mesh_compression_enable=True, collection=, export_animations=True, export_yup=True)`.
- **Decision:** browser client + Colyseus server on this PC behind a tunnel; measure RTT at deploy,
  direct port fallback if median > 60 ms.

## 2026-10-07 — Feel, destruction, bots, mobile, clips, distribution, anti-cheat

- The Finals runs destruction and movement server-side, non-deterministic, replicated; consistency
  is the design goal. Source: GDC 2024 "Engineering Mayhem", Digital Trends interview.
- Impact feel pillars: hit stop, sound coherence, camera control; missing any one ruins it.
  Source: Lin et al., "What Features Influence Impact Feel?".
- Bots: Yuka 0.7.8 (steering, perception, goal-driven), Mistreevous 4.3 (behavior trees);
  believability comes from logical tactics and focus; weighted-random action choice reads human.
- Mobile: nipplejs dual static sticks, `touch-action: none`, gyro behind a tap (iOS permission).
- Clips: `canvas.captureStream(30)` + MediaRecorder ring buffer for an MVP; WebCodecs + mediabunny
  for real MP4 later.
- CrazyGames: ≤ 50 MB initial download, land directly in gameplay, room info + invite link +
  instant multiplayer + chat with `disableChat`; Basic Launch needs no SDK. Poki: 8 MB initial.
- Anti-cheat: server authority, schema-validated inputs, per-connection token bucket, input count
  vs elapsed ticks as the speedhack signal.
- **Decision:** scheduled collapse replicated from the server; hitstop + sound + camera kick are
  M7 must-haves; CrazyGames Basic Launch is the M8 distribution target.

## 2026-10-07 — Auction, loot, movement, pacing (M1)

- Second-price (Vickrey) auctions remove bid-shading load ("bid your true value"); first-price
  invites shading and risk-averse overbidding; winners feel cheated when price ≈ own bid.
  Sources: Wikipedia Vickrey, debexpert, econlib, "Designing Simple Mechanisms".
- Loot tables: weights, null entries, soft pity escalating per dry open; keep top rarity under a
  few percent per roll; "scraps" loot kills the big-find moment. Sources: Lost Garden, PulseGeek,
  LootCalc, Arc Raiders critique.
- Kinematic controller: collide-and-slide, capsule sweep + ray, slide loop ≤ 4, skin width 10 %
  of radius, step-up pass, ground snap; keep gravity/jump in game code. Sources: shimakaze09
  Engine PR #1182, thevesperbell PR #75, PhysX CCT docs.
- Pacing: the lever is cutting early/mid waits where players have looted but not fought;
  short-format BRs start the zone within seconds (Blitz Royale ~5 min). Sources: Free Fire
  Winterlands notes, Fortnite storm change, PUBG Blue Zone letter.
- **Decisions:** uniform-price sealed bid (top 4 pay the 5th bid, reserve price); loot tables per
  depth with soft pity and visible value; axis-aligned segment collision with ramps and holes,
  jump with fixed arc, fall damage, void = death; 6-minute schedule with the collapse front
  rising from floor 1 at 45 s, auction close at 300 s, pods launch at 345 s, roof gone at 360 s.

## 2026-10-07 — Uniqueness sweep (operator: "different, unique, best of the best")

- IGF 2026: Titanium Court (grand prize + design), HORSES (Nuovo); innovation awards go to
  games that re-think one verb completely, not to feature lists. Source: igf.com finalists.
- "Dead players become the hazard" exists only as Crawl (2014, couch, 4 players): ghosts possess
  traps and monsters, and a "wrath" catch-up lets the dead depose the leader. Phasmophobia and
  Don't Starve Together let the dead meddle lightly. No 12-player extraction game does it.
- Spectator/crowd research (CHI '21, Pitcrew postmortem, Hyper Scape): interval voting on
  obstacles is the dominant and best-liked pattern; participants need explicit feedback that
  their vote landed.
- Persistent destruction across rounds: survival games persist builds, no round-based shooter
  persists terrain (WARDOGS persists cash, Marathon persists loot). Unexplored.
- Proximity voice is now core to the genre (Lethal Company, Content Warning, Arc Raiders, Tarkov);
  browser WebRTC mesh + Web Audio PannerNode works at 12 players; the dead going silent is part
  of the design. Sources: gamedesignlibrary.com, callsphere.ai, AdalricP/p2pproximityvoicechat.
- Asymmetric information + betrayal in digital multiplayer is thin in the literature
  (Harris et al. framework; Robinson "Ruse, Trust, and the Fiction of Betrayal").
- LLM NPCs: no breakout hit, VRAM contention with the renderer; constrained barks only. Skipped.
- **Decisions (binding):**
  1. **The dead shear the floors.** Death flips you to a Shear: every shear tick you vote which
     eligible segment goes next (seeded order is the fallback), you get one Haunt per life (a
     false crack), and you earn Depth Rating for collapse kills. Nobody spectates.
  2. **Whispers.** Shears can speak to the living only near segments that are cracking, voice
     distorted; your dead duo partner can still talk to you (your radar). Proximity voice for
     the living. Dead squadmates are the strongest reason to queue as a duo.
  3. **The Hatch.** A pod seat can be shared by boarding together; at launch any seated player
     can pull the purge lever to eject the other and take their bag, at the cost of their own
     safe pocket. Promises are not enforced.
  4. **Tower Lifetime.** One tower persists across matches; destroyed segments stay gone until
     the tower is a skeleton, then a new tower rises (a season). Routes change night by night.

## 2026-10-07 — "Better than that": the core verb (M1 close)

- Structural simulation: Teardown ships connectivity-only detachment and its author says levels
  must be designed for stress or they collapse randomly; RFG's GeoMod 2.0 and the Newcastle
  CSC8498 study show directed load propagation over a piece graph is the expressive, legible
  model. The Finals runs it server-side and its most praised skill is dropping the floor under
  enemies ("Double Drop", countered by goo). Sources: Steam Teardown threads, playxix RFG,
  github Keevunn/CSC8498Project_StructuralDestruction, thefinals.wiki.
- Traversal feel: Bionic Commando's defining upgrade was firing the hook in mid-air; Titanfall's
  grapple is a weighted sum of rope, input and gravity with momentum conserved; Spider-Man's
  swing assist slider shows how to keep a hard verb accessible. Sources: GDC Fristrom 2019,
  Sheahan 2019/2024, Titanfall wiki.
- Skill ceiling: Rocket League and Apex retain for thousands of hours on a tiny physics verb set
  whose techniques are discovered, not scripted; the challenge/skill balance self-renews.
- Betting on players: pari-mutuel pools are self-balancing (Toribash, Twitch Predictions);
  Brawl's fixed multipliers sat just under break-even; hidden bet totals prevent information
  leaks (TTT karma betting); collusion rules are needed; an order-book market on eliminated
  players is unexplored.
- Rhythm: soft enforcement (Hellsinger's layered reward) beat BPM's hard lock for broad appeal;
  Hi-Fi Rush synced the environment; a fixed tempo gets stale, so tempo must rise.
- MMO scale: one shared world needs interest management and sharding; not worth it at launch.
  Twelve-player rooms over one persistent tower state is the right shape.
- **Decisions (binding, supersede earlier where they conflict):**
  1. Primary verbs are the **Saw** (cut columns and floor edges) and the **Line** (anchor line:
     swing with momentum, tether a player to a segment). One sidearm. Load propagates through a
     support graph; overloaded segments crack 1.5 s then shear. Scheduled collapse and cuts
     share one state.
  2. **Shear Market**: dead players bet Wrath on who extracts, pari-mutuel, totals hidden until
     the auction closes, payout becomes next-match stake and Depth Rating.
  3. **Pulse**: shears land on the beat; tempo and layers rise through the round; no action locks.
  4. Name stays **SHEARLINE** (shear = the cut and the failure; line = the anchor line).

## 2026-10-07 — Client milestone (M3) research

- Camera: Nesky's "50 Game Camera Mistakes" (honor player intent; never let the camera enter
  an obstacle; same distance for all angles is wrong) and Martel's Game AI Pro chapter (OTS
  cameras pull in on collision; blend yaw back behind the character while moving; dedicated
  camera-collision flags). Smoothing must be exponential damping, never per-frame lerp.
- Headless WebGPU for Playwright: `--enable-unsafe-webgpu` always; full Chromium (`channel:
  "chromium"`, `--headless=new`) not the headless shell; no GPU → `--use-angle=swiftshader
  --enable-features=Vulkan --use-vulkan=swiftshader`; Chromium ≥ 145 for three r185+ WGSL.
  Sources: niivue/mono #253, pmndrs/drei #2844, gpuweb implementation status.
- Performance budget: < 100 draw calls and ~100k vertices on phones; one shadow-casting light
  costs ~3 ms; thermal throttling halves phone frame rates after ~30 s; adaptive quality on a
  rolling frame-time window; cap pixel ratio at 2; test the WebGL 2 path (pre-iOS-26 phones).
  Sources: utsubo 100 tips, intelligentgraphicandcode 60fps patterns, abratabia mobile support.
- **Decisions:** frame-rate-independent damping on the camera with a sweep from the pivot to
  the offset position; tower slabs and columns move to InstancedMesh before M5 (72 slabs + 288
  columns as separate meshes is over budget on phones); one directional shadow light, shadows
  off on the low tier; the e2e config launches full Chromium with the WebGPU flags above.
- Load test (this session): 12 headless clients, 40 s, 84 kills, no server crash.

## 2026-10-07 — Pulse, voice relay, music (loop iteration 1)

- Beat sync over the network: distribute one shared song-start timestamp with NTP-style offset
  estimation, map it to each client's `AudioContext.currentTime`, schedule with `start(when)`,
  compensate `outputLatency` locally, judge timing against local audio time. Sources: web.dev
  "A tale of two clocks", Rhythm Quest devlog 4, Godot BPM sync demo.
- TURN at zero cost: Cloudflare STUN is free and unlimited; Cloudflare TURN gives 1 TB/month
  free (needs a payment method on file); ExpressTURN 1 TB/month free; Metered Open Relay 20 GB
  with a card. Home coturn needs a real public IP (CGNAT kills it) and adds 60–140 ms.
- Adaptive music: vertical remixing (one GainNode per stem, equal-power fades of 0.5–1.5 s,
  all stems on one timeline, never restart tracks); CC0 stem packs exist (itch "Absolute Space
  & Sci-Fi – Free Dynamic Music", danzmacabre 8-bit stems). Sources: web.dev webaudio-intro,
  Castlegame issue #232, itch CC0 music tag.
- **Decisions:** the tower generator quantises every `collapseAt` to the beat grid of a tempo
  curve (90 → 150 BPM over the round), so shears land on beats by construction; the server
  publishes match-start server time and the client maps it to the audio clock; stems are
  procedural synth layers in v1 (no assets), CC0 stems in M7; voice uses Cloudflare STUN plus
  ExpressTURN's free relay; the first e2e passed (two browsers, lobby fill, drop, movement).

## 2026-10-07 — Line tuning, playtests, streamability (loop iteration 2)

- Apex Pathfinder is the only published tuning: 21 m range, the rope breaks past a 90° angle
  (that break is what makes swinging possible), 5 s travel cap, cooldown 10–30 s scaled by
  horizontal distance, momentum kept on release, a jump at arrival adds speed. Titanfall's
  grapple ramps acceleration and rewards releasing before deceleration. Sources: Apex wiki,
  apexmovement.tech, Titanfall tech-test thread, bugnet grapple physics.
- Playtest protocol: watch for pauses, repeats and ignored elements; ask "what were you trying
  to do when you died", "what moments felt like work", "too short / too long / just right",
  fun 1–10 and play-again 1–10 first; never "did you like it". Sources: PlaytestCloud,
  indieop, Game Developer survey piece.
- Streamability: PEAK won Stream Game of the Year because failure is the content; a clip must
  read with the sound off on a phone, follow tension → trigger → clean resolution, and feel
  earned by a choice. Sources: DualShockers TwitchCon Europe 2026, Nerdbot 10-second clips.
- Full round load test: 12 clients, 360 s, 0 tick overruns, 72/72 segments sheared.
- **Decisions:** Line range 28 m, pull 34 m/s² capped at 15 m/s, momentum conserved on release,
  landing clears the anchor; next: 90° break angle and a short (3 s) cooldown so the Line is
  frequent but not a hover; the death cam frames the segment that killed you; the playtest
  form uses the questions above.

## 2026-10-07 — Assets, HUD, instancing (loop iteration 2, close)

- Kenney Modular Space Kit: 40 models, one shared material and texture, colour variants, some
  animated, glTF included; exact file names only inside the zip. Load each GLB once, clone,
  measure a tile's Box3 for the cell size.
- Extraction HUD: Arc Raiders' minimal, diegetic feedback (compass filtered to what matters,
  required-resource tracking during looting, persistent control hints) is the 2026 reference;
  Tarkov's deliberate friction is the counter-model. Juice must echo the core verbs; design the
  "inventory full / reject" state too. Sources: iabdi.com, uxingames.com, PC Gamer.
- Instancing: InstancedMesh has no per-instance visibility; hide with a zero-scale matrix or
  the count-swap trick; BatchedMesh has setVisibleAt but a WebGPU shadow-culling bug (#34822).
  Sources: three.js #30403, forum threads, Anime.js adapter docs.
- **Decisions:** three InstancedMesh groups (slabs, ramps, columns) with zero-scale hiding and
  setColorAt for cracks and haunts, replacing ~440 meshes; HUD stays minimal with one primary
  value (bag) and control hints; loot pickups get a rarity-scaled ticking reveal.

## 2026-10-07 — Death cam, betrayal cues, state views (loop iteration 3)

- Death cams: killer-POV replays teach (CoD, Overwatch GDC talk) but leak live positions in
  squad modes, so Apex ships only a damage recap and LoL does recap + ally spectate. Shearline's
  dead are the hazard and see everything by design, so the leak is the feature; the cam shows
  the thing that killed you for 2 s, then flips to the Shear view.
- Betrayal: Kane & Lynch's Fragile Alliance surfaced temptation as private audio ("traitors
  don't split"); visible reputation poisoned lobbies; Split-or-Steal data: 53 % cooperate, the
  most common outcome is one split one steal. Project Winter's tells are physical and deniable.
  Sources: antiherostudios.com, Cornell Networks blog, mechanicsofmagic.com, Koster's Trust Spectrum.
- Colyseus views: `@view()` / StateView hides fields per client; `.patchOnly()` for one-frame
  impulses; `.fullStateOnly()` for static data; one StateView may be shared by clients with
  identical visibility. Sources: docs.colyseus.io/state/view, 0.18 announcement, FAQ.
- **Decisions:** the Hatch prompt is a private whisper to each seat-mate, no reputation system;
  bag and safe values move behind a per-client view so only you (and your dead partner) see your
  worth; the roof segment ids and container layout go `.fullStateOnly()`; hit flashes `.patchOnly()`.

## 2026-10-07 — Readability, onboarding, pari-mutuel (loop iteration 5)

- Vertical readability: landmarks distinct by shape, height or colour and visible from most
  angles; light-coded routes in dim interiors (a lit ladder, a painted ledge); strong floor vs
  wall contrast; multiplayer maps need signposting so players can call positions.
- Onboarding: Apex's orientation matches (bot squads, graduate on a win, several top-5s or
  enough games), Fortnite's invisible bot-fill for the first 5–15 matches, Marvel Rivals'
  covert consolation bot lobbies that players resented. Transparency wins.
- Pari-mutuel settlement: pool minus refunds, winners pro-rata, floor the unit price, refund
  everything when nobody backed the winner, never divide by zero, handle ties by splitting the
  pool across outcomes first. Sources: Maryland/Nevada/Canada regs, TIF breakage report.
- Bot round (looting bots, late climb): 10 of 12 dead, 0 extracted → climb at T-90, reserve 20.
- **Decisions:** `settleMarket` in shared with refund-on-no-winner and residue to the biggest
  winner (6 tests); the first three matches are labelled orientation rounds with 11 bots and a
  visible badge, graduation on an extraction or three rounds; each floor gets a colour band and
  a lit ramp so routes read from across the shaft.

## 2026-10-07 — Bot survival, pulse synth, dead-player power (loop iteration 6)

- Bots on destructible maps: mark dirty regions, never rebuild everything; validate the next N
  waypoints each tick and replan from the last valid one; stop or retarget when the goal is
  gone; flow fields survive terrain changes because agents hold no path; a global reachability
  check tells the AI when to switch objective. Sources: Recast/Detour notes, Game AI Pro ch. 23,
  D* Lite (Koenig & Likhachev), L4D nav flow.
- Pulse synth: lookahead scheduler (25 ms timer, ~100 ms ahead on AudioContext.currentTime);
  kick = sine 150 → 48 Hz over 50 ms plus a band-passed noise click; snare = two detuned
  triangles + noise; tempo ramps apply per scheduled note. Sources: dev.to sample-free drums,
  webaudio.studio kick, Chris Wilson's timing pattern.
- Dead-player power: Blood on the Clocktower lets the dead keep speaking and one vote, so "the
  game is usually decided by the votes and opinions of the dead"; eliminations that accelerate
  the endgame shorten waiting; hidden catch-up beats overt handicaps for self-esteem; aim the
  power role slightly above 50 %. Sources: jackalope elimination essay, Harris & Hancock, DBD.
- Instrumented round: all 12 dead before the auction (bids empty, bots carried 73–435 in safe
  pockets); causes under investigation with the new death log.
- **Decisions:** Shears keep one vote per tick (Clocktower's limit); bots validate the next
  waypoint against the collapse state every think and replan from the ring; the Hatch is live
  (pod assignment, P pulls the lever in the last 8 s, private whispers on boarding); floors
  wear colour bands.

## 2026-10-07 — Exfil pacing and lighting (loop iteration 7)

- Exfil pacing: Hunt's extract is "the loudest thing you will ever do" (30 s hold, frozen by an
  enemy in the zone, diegetic horn/horses warn nearby teams); Tarkov's hold is 7–8 s and the
  cost is the 3–7 minute walk; players self-impose a buffer; three raid phases where caution
  gets dearer. Nothing published on vertical traversal cost. Sources: fpsing.com, Hunt guide,
  Tarkov forum threads, ryanwoodsdesigns analysis.
- Lighting on a budget: HemisphereLight is near free; a few shadowless PointLights with
  distance/decay pool light at emissive strips; emissive above 1 with a bloom threshold above
  1 glows without layers; fog to the backdrop colour. Sources: dev.to lighting reference,
  three.js forum neon threads, discoverthreejs.
- Death log: every death was "collapse" at the bottom between 77 and 93 s; bots and wanderers
  sank floor by floor through the ramp-shaft voids because the ring router treated voids as
  passable. Fixed: voids and gone segments block the ring; bots route the other way or drop
  the goal.
- **Decisions:** climbing eight floors on foot takes ~80 s so the Line is the fast climb and the
  auction-to-launch window stays 45 s (Hunt-scale pressure); ramps carry amber point lights
  (the routes up are the brightest things in the tower); bloom on the pulse later.

## 2026-10-07 — Telegraph timing (loop iteration 8)

- Practitioner numbers: 0.25–0.3 s is the reaction floor for a focused player already looking
  at the threat; anticipation = reaction + ability time + difficulty buffer; off-screen or
  cluttered environmental hazards need far more, up to 3 s for unfamiliar players; Monster
  Hunter leads a dive with a growl 20+ frames before the animation. Sources: GDKeys anatomy
  of an attack, note.com telegraphing article, nextgamenavigator.
- Void-aware round: bots lived to 139–278 s (from 77–93), then five died together at 167.4 s
  on one ramp: all picked the first standing ramp and 1.5 s cannot clear a 12 m ramp at 6 m/s.
- **Decisions:** crack warning 2.4 s (clears a ramp, inside the 3 s ceiling); the audio cue
  leads the visual crack like the Nergigante growl; bots pick the nearest safe ramp, start
  climbing two floors ahead of the front, and a quarter of them camp the roof.

## 2026-10-07 — Market wiring (loop iteration 9)

- Tuned round: fake clients died in the shaft by 68 s, five bots together at 135.3 s with no
  goal, Drifter 8 reached the auction and bid 13 against a reserve of 20, then took the chute
  and died with the roof. First bid ever recorded.
- **Decisions:** a 10-second bot trace (floor, target, segment, goal, position, bag) precedes
  any further bot change; bots bid at least the reserve when the bag covers it; fake clients
  hold the roof after ten seconds; Shears receive a 20-Wrath stipend on death; the Shear
  Market is wired end to end (bet message, hidden pool until the auction closes, settlement at
  launch, dead bots vote and bet); M stakes 10 Wrath on the living player in view.

## 2026-10-07 — Fill bots, deployment path, time-to-fun (loop iteration 10)

Sources: modl.ai × Riot fill-bot study (30% of bot clips read as human) · arXiv 2501.00078 human-like
tactical-shooter bots (believability = behaviour-distribution + heatmap + questionnaire) · Guerrilla
Killzone 2 MP bot paper (bots never idle, run flat out when unthreatened, same weapons/HP as humans,
average-player aim) · arXiv 1806.05554 (perfect aim and lock-on are the bot tells) · GDC "Drop-Out Bots"
(fill bots must not frustrate more than a human partner would) · Cloudflare Tunnel 2026 (WebSockets on
by default on the free plan, unmetered, point cloudflared at http://127.0.0.1:2567, client uses wss://,
real IP in CF-Connecting-IP; the Oct-5-2026 API change breaks scripted tunnel setup) · Colyseus Cloud
has no free tier ($15/mo) so self-host + tunnel is the zero-cost route · Flurry "7 years of .io games"
(5 s startup, 60 s to learn the mechanic, guest play, ephemeral leaderboards) · deltaDNA 5,000-game
dataset (median first session < 20 min; first session longer than 9 min → 31% D1, shorter → 20%).

Binding decisions:
- Bots never stand still (Killzone rule). A bot with no reachable goal walks into the nearer void and
  climbs back up the other side rather than idling (shipped this iteration, `steer` fallback).
- Bots fight with average-player aim: a yaw error drawn per burst, never a lock-on, same weapons and HP
  as humans. Bots that never shoot read as furniture; bots that never miss read as cheats.
- Deploy target: self-hosted Colyseus on a local RTX machine behind a free Cloudflare Tunnel; client on Pages. The
  server trusts CF-Connecting-IP for rate limits, never the socket address.
- Time-to-fun budget: name → tower in under 5 s (already true: no account), Line and Saw taught by the
  orientation round inside 60 s, first shear witnessed by 90 s (collapse starts at 45 s — fits).

## 2026-10-07 — Pulse synth, voice, bloom (loop iteration 11)

Sources: MDN "Advanced techniques: creating and sequencing audio" (look-ahead scheduler: queue notes
against `currentTime`, recompute seconds-per-beat every step so a tempo ramp is exact) · Web Audio 1.1
WD 2026-09-22 · velocaption procedural-audio (never schedule rhythm from setTimeout/rAF; Safari needs
`resume()` in the gesture's own tick; clamp cached times after a tab suspend) · music-runtime engine
(speed/streak/boost/duck/drop hooks as the model for game-state → music) · LiveKit self-hosting docs
(Apache-2.0 SFU, no per-minute fee self-hosted; cloud is $0.0004–0.0005/min) · forasoft SFU comparison ·
MoonBase #1590 and deckxi #127 (6-player mesh voice: ~32 kbps per peer, TURN is mandatory, signalling
rides the game socket, ICE bursts overflow slow links) · AzerothCore proximity PoC (server filters
positions; client attenuates per peer) · three.js `webgpu_postprocessing_bloom` /
`_bloom_emissive` (r180: `THREE.PostProcessing`, `pass(scene,camera)`, `bloom(color, strength,
radius, threshold)` from `three/addons/tsl/display/BloomNode.js`; selective bloom via `setMRT({output,
emissive})`; `outputColorTransform=false` + `renderOutput()` when a pass must follow tone mapping).

Binding decisions:
- Pulse = a main-thread look-ahead scheduler (100 ms lookahead, 25 ms tick) fed by the shared
  `beatGrid`, so the client plays the same beat the server quantises collapse to. Kick on every beat,
  a rising-fifth hat on the half-beat once the front is within two floors, a sub drop on each shear.
  The synth is oscillators + gain envelopes only: no samples, no download, no licence.
- Proximity voice: pods (2) and squads (2) are a 2-peer mesh over WebRTC with signalling on the
  Colyseus room; open proximity across 12 players is deferred to a self-hosted LiveKit SFU behind the
  same tunnel. TURN: Cloudflare Calls' free TURN allowance first; coturn on the same machine if it runs out.
- Bloom: emissive-only (MRT), strength 0.6, so the amber ramp lamps and the crack glow bloom and the
  concrete never does. Off on the WebGL2 fallback.

## 2026-10-07 — Onboarding and the betrayal payoff (loop iteration 12)

Sources: ARC Raiders coverage (Mobalytics review: "League to Tarkov's DOTA"; three ammo classes;
tutorial completed inside the first raid; progress every raid whether or not you extract; free
loadouts with no safe pocket as the learning kit; Forbes: 91% retained; Söderlund: aggression-based
matchmaking so trigger-happy players meet each other; solo queue protection) · The Traitors endgame
analyses (USC Annenberg: the "end or banish again" vote is undermined once allied pairs can plan the
final cuts; Opinionated Gamers: cap the endgame depth; Falmouth: betrayal lands because the game
sanctions it; fan wiki: the prisoner's-dilemma finale and the share/steal "traitors' dilemma").

Binding decisions:
- Every round pays Depth Rating whether or not you extract (ARC rule); the first three rounds use a
  free kit with no safe pocket so a new player loses nothing they value while learning.
- Aggression tag per player (shots fired per round, rolling); lobbies seat hunters with hunters once
  there are enough humans to sort. Until then, bots fill with the mix the humans show.
- The Hatch stays one purge per pod, inside the last 8 s, no reversal: the Traitors lesson is that
  an endgame with repeated cuts turns into a planned trudge. The purge is announced to all twelve at
  launch with both names, the show's reveal moment.

## 2026-10-07 — Reach and trust before deploy (loop iteration 13)

Sources: caniuse WebGPU (Sept 2026: 87.8% global; Chrome/Edge/Android Chrome/iOS 26 full; macOS
Safari partial; Firefox off by default at ~3% share; older iPhones fall to WebGL2) · OWASP WebSocket
cheat sheet, websocket.org security guide, Cinevva 2026 multiplayer guide (server authority, schema +
clamp every message, per-message rate limits inside the socket handler because HTTP middleware only
sees the upgrade, token bucket ~10 msg/s with drop-not-disconnect then close after repeated abuse,
origin check on upgrade, bufferedAmount backpressure, behavioural outlier flags for aim).

Binding decisions:
- WebGL2 fallback stays a first-class path (12% of players, every pre-iOS-26 iPhone), bloom off there.
- Inputs are already schema-typed and simulated server-side; add the gaps: NaN/∞ yaw and pitch are
  discarded, pitch clamped to ±90°, names trimmed to 16 printable characters, non-input messages
  through a per-client token bucket (burst 10, 5/s refill) that drops and then kicks after 30 drops.
- Origin allow-list and CF-Connecting-IP limits land with the tunnel hostname at deploy time.

## 2026-10-07 — Leaderboards and juice (loop iteration 15)

Sources: Sun et al. 2015 / Butler 2013 (rank position barely moves fun; low ranks replay more) ·
Internet Research 2023 (high ranks breed complacency, no persistence difference) · JMIR Serious Games
2021 via Octalysis (macro boards accumulate failure for the bottom; seasonal partial resets re-engage)
· Quantum Moves arXiv 1707.03704 (high-powered null result across board types) · Game Developer
(friends boards move behaviour far more than global ones) · neo-city threejs-gameplay-systems
(trauma shake: decay 1.4/s, squared, max offset 0.55, per-axis noise; hitstop 60–90 ms on the
gameplay clock only) · valdemird "game feel on the web" (the freeze is the whole effect) · Hackread /
Egmatic juice guides (multi-sensory, scale to event weight, stop fast, respect reduced-motion).

Binding decisions:
- Two boards, never one: "Deepest this week" (ephemeral, resets Monday) beside lifetime Depth Rating
  with a seasonal 50% soft reset every 8 weeks; the lobby shows the five around you, not the top.
- Juice recipe: trauma shake (squared, decay 1.4/s) fed by damage taken, nearby shears (scaled by
  distance) and your own kills; 80 ms hitstop on the local prediction clock for your kills only; a
  one-frame white flash on damage; everything zero under prefers-reduced-motion.

## 2026-10-07 — Assets pipeline (loop iteration 17)

Sources: Cinevva 2026 free-asset guides · Quaternius Universal Base Characters (CC0, humanoid rig,
universal animation library, material colours, no textures) · Kenney (CC0, 60k assets, GLB; colormap
texture ships separately) · KayKit · Gobkit (79 CC0 rigged GLBs, plain glTF, no Draco) · lenhosseini
#7 and openzigs #430 (headless Blender for reproducible asset builds; gltf-transform for
meshopt/KTX2; style coherence: never mix scans with flat-shaded kits).

Binding decisions:
- Art direction is flat-shaded low-poly with per-floor tints, which keeps every procedural piece
  (concrete, sky) and any CC0 kit in one style. No scans, no PBR textures beyond the concrete.
- Assets are built by headless Blender scripts checked into `assets/blender/*.py` and exported to
  `packages/client/public/models/*.glb` by one command, so the pipeline is reproducible and nothing
  binary is hand-made. CC0 kits may be dropped in later under the same loader.
- Load with three's GLTFLoader, plain glTF (no Draco) until a model exceeds 300 kB.

## 2026-10-07 — Touch and lobbies (loop iteration 18)

Sources: nipplejs README (dynamic/semi modes, multitouch, zone needs a positioned container) ·
Game Developer "Everything I learned about dual-stick controls" and "Doing thumbstick dead zones
right" (scaled radial dead zone 5–10%, no snap at the edge) · Adroit "mobile shooting controls"
(magnetised crosshair at close range, separate sensitivities, right-thumb cluster near rest) · Cursa
touch patterns (one gesture = one intent, no multi-finger core actions) · XDA on ARC Raiders solo
lobbies with an opt-in fill · ARC matchmaking update (behaviour tracked per squad size) · Marathon
duo-vs-trio complaints · Apex 30→60 s window before loosening · BF6 16-player lobbies stuck at 12
(fill with bots until humans arrive, start then backfill) · Delta Force bot backfill keeps queues
under 2 min and solos see the most bots.

Binding decisions:
- Touch: floating left stick (move), right half drag (look), right-thumb cluster FIRE (hold) · JUMP ·
  LINE (hold) · SAW · LOOT; 8% scaled radial dead zone; crosshair magnetism within 12 m on touch only.
- Lobbies: the match starts on a timer and bots fill, then humans backfill bot seats live until the
  drop ends (BF6 lesson: never wait on a count). Solo-only rooms when the queue can sort; squads of
  two keep the Hatch duo tension; no trios.

## 2026-10-07 — Tower Lifetime cadence and clips (loop iteration 19)

Sources: Rust wipe guides (progression is front-loaded, the first 3–4 days are the game; monthly
force wipe ties the reset to the patch; blueprints persist across map wipes as the retained layer;
"wipe the world on schedule, wipe the community never") · The Finals (state strictly per match,
even reset at half-time; meta progression is the only persistent layer; retention fell from 120k to
~10–18k monthly averages but profitable by late 2025) · Game Developer "The Reset Problem" ·
battle-arena-3d PR #12 (ring buffer of game state during play, re-render only the replay, record
with canvas.captureStream + audio captureStream through MediaRecorder, MP4 if supported else WebM,
navigator.share with a file) · tagpro-highlights (event scoring from replay data) · Mozilla bug
1557980 (bitmaprenderer canvases do not record).

Binding decisions:
- Tower Lifetime: one tower persists across rooms until 60% of its segments are gone, then a new
  seed rises; a weekly force-rise on Monday ties the reset to the Deepest-this-week board. Accounts,
  Depth Rating and the safe pocket are the retained layer and never wipe.
- Clips: a 12 s ring buffer of player poses and events; on your death or extraction the client
  re-renders the window from a cinematic camera, records it at 1280 px with the Pulse mixed in, and
  offers Share (file share sheet) or Save. Encoding only during playback.

## 2026-10-07 — Play with a friend (loop iteration 20)

Sources: 2026 browser-game roundups (the convention is one shareable URL, name-only entry, no
account gate, the link lands in the host's lobby: Gartic Phone, skribbl.io, Krunker custom rooms,
duowfriends "PLAY WITH FRIENDS" copies the lobby URL) · Branch.io (contextual deep links doubled
one-week retention for Vango; a link that loses its context loses the player) · Meta Quest
multiplayer reference (create-or-join idempotence, rejoin, slot reservation) · ethereal PR #200
(join-flow edge cases: damaged link, host offline, "join as" asked once).

Binding decisions:
- INVITE A FRIEND is on screen from the first second: it copies `?room=<id>&squad=<code>`; the
  invitee lands in the same lobby as a duo (shared bids, bags visible to each other, one pod). A
  third on the code drops in solo. A room locks when the drop ends, so a late link falls through
  to the next tower with a line saying so.
- Full-match human test passes (6.2 min): loot → bid → board attempt → results with Depth Rating;
  the human's round is in the store.

## 2026-10-07 — Settings and comfort (loop iteration 21)

Sources: Game Developer "Create better game settings options (handy checklist)" (master + per-channel
audio, settings reachable from pause, mouse-driven menus) · itch.io jam threads (a sensitivity
slider is non-negotiable and the range must reach very low; a minimised browser window loses the
cursor) · Xbox Accessibility Guideline 117 via Gloobia (camera shake, head bob, motion blur and
weapon sway each need a toggle) · IGDA GA-SIG top ten · colour-blind guidance (never colour alone:
icons and shapes beside it; test against protan/deutan/tritan before art is locked).

Binding decisions:
- Esc opens a settings panel in the HUD: master, Pulse and SFX volume; mouse sensitivity (0.2×–3×)
  and invert Y; a screen-shake toggle that mirrors prefers-reduced-motion; HUD scale. Saved in
  localStorage, applied live, previewed by a kick on release of the audio sliders.
- Colour is never the only signal: cracking segments already pulse, and the crack tick, the hat
  and the coach line say it in sound and words; the Shear votes use numbers beside the colour.

## 2026-10-07 — Between rounds (loop iteration 22)

Sources: Game Developer "What I've learned about designing multiplayer games" (rounds shorter than
the matchmaking window keep waiters around; 1990s lobbies die empty) · game-ace Roblox loop
(short timers, clear win, automatic rematch) · PlayFab lobby reference (ready check with a timeout,
backfill non-responders) · Heroic Labs (parties regroup and requeue as one) · pvp-game issue #13
(rematch through login → lobby → loadout → ready is a churn bug; straight to the countdown) ·
space-man PR #64 (rematch vote with a short cancellable countdown; rejoin last room) · Nammes-Hub
PR #52 (countdowns anchored to a server timestamp).

Binding decisions:
- The results screen is the lobby: DROP AGAIN drops you into the next tower with your name, your
  account and your duo code intact, and a 15 s countdown does it for you unless you stop it.
  Nothing in between: no form, no menu, no mode wall.
- The duo stays a duo across rounds (same squad code), so a pair regroups without a new link.

## 2026-10-07 — Duo voice is affordable (loop iteration 23)

Sources: Cloudflare Realtime TURN docs and pricing (first 1,000 GB/month of TURN+SFU egress free,
no card; stun.cloudflare.com free and unlimited; TURN on 3478/udp, 80/tcp, 443/tls; short-lived
credentials from the keys API, never a static key in the client) · Metered Open Relay (20 GB with a
card) · Xirsys (500 MB, testing only) · Twilio (no free TURN) · coturn (self-host fallback) ·
webrtc.ventures (consumer NATs mostly connect direct; corporate ones relay ~85%) · Opus voice at
32–48 kbps means thousands of relayed hours fit in the free terabyte.

Binding decisions:
- Duo voice ships as a 2-peer WebRTC mesh signalled over the Colyseus room (`rtc` relay to the
  squad-mate only). ICE list: Cloudflare STUN + Google STUN first, then Cloudflare TURN credentials
  minted by the server when `CF_TURN_KEY_ID`/`CF_TURN_API_TOKEN` are set; without them STUN-only.
- Open mic between duo partners, V toggles mute, a HUD dot shows the mate speaking; the mic
  permission is asked only once a duo exists. Pod whispers stay text until the SFU lane is built.

## 2026-10-07 — Verified: duo voice and clips (loop iteration 24)

Sources: dev.to kenimo49 (two Playwright contexts with --use-fake-device-for-media-stream and
--use-fake-ui-for-media-stream are the smallest WebRTC e2e; grant the microphone permission per
context) · Playwright issue #5444 (Chromium only).

Receipts: the two-browser test now proves "Duo voice is live" on both sides over STUN (14 s);
the clip probe records a 250 kB MP4 of a six-second replay headless on WebGL2 (6.5 s wall).
Decision kept: encoding only during the replay; share sheet first, download as the fallback.

## 2026-10-07 — CrazyGames bar (loop iteration 25)

Sources: docs.crazygames.com requirements (intro, technical, ads, quality, multiplayer, FAQ) ·
portalready and Cinevva guides (verified Sept 2026). Basic Launch needs no SDK; Full Launch needs
the SDK with a gameplayStart event. Initial download ≤ 50 MB (≤ 20 MB for the mobile homepage),
≤ 1,500 files, time to gameplay ≤ 20 s. Chrome and Edge must work; touch if mobile is declared;
fonts readable on a 4 GB Chromebook. PEGI 12. Only SDK ads, and the game must run with an ad
blocker. Multiplayer: own servers over WSS, invite link, instant multiplayer flow, rooms kept across
rounds, usernames shown, lobby sizes declared, a DisableChat preference; multiplayer games may skip
Basic Launch.

Where SHEARLINE stands: 1.15 MB of JS + 37 kB of GLBs, 12 files; gameplay in ~5 s; Chrome/Edge;
touch layout; PEGI 12 (blocky figures, no gore); invite link; duo code survives rounds; no ads.
Gaps for Full Launch: the SDK's gameplayStart/loading events, a DisableChat switch for voice and
the Hatch whispers, lobby size declared as 12, Safari verified. Checklist added to docs/DEPLOY.md.

## 2026-10-07 — Safari and the WebGL2 path (loop iteration 26)

Sources: utsubo WebGPU migration checklist (fallback triggers: no navigator.gpu, insecure context,
null adapter; check isWebGPUBackend; test both backends on real Apple hardware) · WebKit 26.1 notes
(WebGPU video-texture fixes for three.js) · three.js #30047 / #30767 / forum (WebGL2 contexts leak
on iPhone, context lost under memory pressure, M3/M4 precision-format crash) · testmuai WebGL2
guide (register webglcontextlost/restored) · WebKit bugs 181663 / Safari 17 notes (WebGL canvas
captureStream works on iOS since 15.4; 2D canvas lagged) · Apple forums (MediaRecorder onstop
sometimes never fires on iOS; Safari 14.1–18.3 MP4/H.264 only, WebM from 18.4).

Binding decisions:
- A lost GL context is not patched in place: the page says "graphics reset" and drops back in with
  name, account and duo intact (the rematch URL). Feature-detect everything; never version-sniff.
- Clip recording asks for MP4 first (Safari's only container before 18.4), requests the data and
  gives up on `onstop` after 2 s, using the chunks that arrived.
- The Safari pass on real hardware stays an open checklist item until the operator has a device
  in hand; headless Chromium cannot stand in for WebKit.

## 2026-10-07 — Colyseus in production (loop iteration 27)

Sources: docs.colyseus.io (scalability: one room per process, Redis presence + driver and a public
address per process once there is more than one; deployment: compile TypeScript and run plain node,
NODE_ENV=production, PM2 fork mode never cluster, SIGTERM drains rooms with close code 4001;
reconnection: onDrop/onReconnect since 0.17, automatic SDK reconnection with minUptime, queued
sends while disconnected) · GitHub #436 (use the client returned by allowReconnection).

Binding decisions:
- One process is enough for the first thousands of players (a room is 12 players at 30 Hz with
  zero overruns in the 3-room test); Redis presence/driver only when a second process is needed.
- A dropped connection holds the player's spot for 30 s: the body stands where it was, the view
  reattaches on return. A consented leave removes them at once.
- Production runs compiled JS under node with NODE_ENV=production; the serve script builds first.

## 2026-10-07 — Camera (loop iteration 29)

Sources: Nesky "50 Game Camera Mistakes" (GDC 2014: never let the camera enter an obstacle, never
let forces compete, no walk-cycle bounce, no rapid FOV shifts, scale shake) · Game AI Pro ch. 47
(over-the-shoulder: blend azimuth back behind the character while moving; OTS cameras pull in on
collision; the offset widens the gap between camera facing and aim) · UE5 spring-arm guide (lag
only where aiming is coarse; FOV for speed, distance for framing, change one at a time) · Unity
Cinemachine thread (screen X 0.35 instead of 0.5 gives the shoulder look and survives collision) ·
Game Developer 2026 survey (constant shake nauseates).

Binding decisions:
- Over-the-shoulder: the camera sits 0.8 m right of the spine so the crosshair reads against the
  world, with no rotation lag (hitscan aiming) and a short positional lerp.
- The camera never enters a slab: it is clamped under the ceiling of the current floor and pulled
  in when the floor above would cover it. Nothing bounces with the walk cycle.
- FOV widens from 70° to 82° while the Line is pulling and eases back on release; nothing else
  touches FOV.

## 2026-10-07 — The first minute (loop iteration 30)

Sources: Yu-kai Chou "Onboarding's aha moment" (the quick win is engineered: feels hard, guaranteed
to succeed; a glimpse of the future; a commitment hook) · Recognizing Patterns FTUE (an early loss
builds trust only when it is fair and framed) · Nasty Rodent AAA FTUE playbook (a legible first
win: the player must be able to tell their action succeeded) · Playio (core play inside 60 s,
"fun" by 90 s; session 1 → 2 conversion is the leading metric) · near-miss literature (Skinner;
+33% persistence in the near-miss condition; skill games lack data) · dev.to near-miss (a close
call never defuses a live threat).

Binding decisions:
- The first crate of a first drop always holds a safe-pocket find, and the coach names it on the
  spot: "that comes home even if you die". The win is engineered and legible, the loss later is
  fair and framed (the front warns 2.4 s ahead and the coach says why).
- No rigged near-misses: the shear schedule is honest; close calls come from the Line and the
  warning, never from a crack that was never going to drop.

## 2026-10-07 — Betrayal frequency (loop iteration 32)

Sources: arXiv 2606.27689 (perceived deception breaches the player's psychological contract; what
matters is perceived, not designed, intensity) · DM Lair / D&D forums ("you get to betray the party
once"; routine betrayal teaches blanket distrust) · ACM "Meaningful distrust" patterns (betrayal =
the letdown of an explicit or implicit agreement; stakes scale with permadeath) · WOLF / AmongAgents
(LLM deceivers lie in 31–40% of turns and humans find them suspicious) · EnvCommons/TheTraitors
(persistent suspicion and trust tracking per NPC).

Binding decisions:
- Bots pull the lever rarely: 15% per boarded bot, only when the pod-mate's bag beats the bot's own
  safe pocket, decided once in the last eight seconds. The reveal goes to all twelve. Humans get
  the same lever; the coach says so when they board.
- Receipt: live backfill proven (a second client at t=7 took a bot's seat in the same room, 12
  players, both humans listed); the full-match human run passed again after the context-loss fix.

## 2026-10-07 — Mix discipline (loop iteration 33)

Sources: Sony ASWG-R001 (−24 LUFS ±2 for games) · EBU R128 (−23 broadcast, −16 online, −1 dBTP) ·
Airwiggles game-audio thread (mobile ~−18 LUFS; per-asset tiers: loudest −13, focus −23 to −18,
quiet −28) · MCV "ear fatigue" (Ryse mixed to dynamic range; nobody complained it was too soft) ·
Egmatic 2025 game-audio guide (SFX loudest tier because it carries feedback; music under it;
duck the music under what matters; separate sliders are accessibility) · Designing Sound (sidechain
with a low threshold, gentle ratio, long release).

Binding decisions:
- A soft limiter sits on the master (−12 dB threshold, 8:1, 3 ms attack) so a shear, a shot and
  the kick cannot clip together; the whole mix aims at about −18 LUFS for browser play.
- The beat ducks by hand under what carries feedback: 65% under a shear, 50% under damage, 30%
  under your own shot, back in 300 ms. Effects never duck; the Pulse never masks a warning.
- Receipt: two simultaneous rounds, 3 extractions each, 0 overruns; no lever pull yet (15% per
  pod pair is rare by design).

## 2026-10-07 — Retention instrumentation (loop iteration 34)

Sources: YuriyDub/game-analytics (a ~2 kB collector + SQLite is enough for sessions, playtime and
custom events; no third party) · Plausible CE (cookieless, no consent banner; weak on cohorts) ·
Rawbbit / GamePulse (open-source game analytics with retention and funnels, heavier than needed) ·
Playio (session 1 → 2 conversion is the leading metric for D1).

Binding decisions:
- Events live in the same SQLite store as accounts: name, time, account token, a small JSON blob.
  No IPs, no names, nothing leaves the machine. `node tools/stats.mjs` prints the first-session
  funnel (join → loot → bid → board → extract → results) and D1 return for the last 7 days.
- The funnel is what the loop optimises next: every design change is judged on first-drop loot
  rate, bid rate and D1, measured here rather than guessed.

## 2026-10-07 — Mobile GPU budget (loop iteration 35)

Sources: Don McCurdy's budget via Utsubo (≤100 draw calls, ≤100k vertices on mobile; the cost is
CPU submission, fill rate and lights, not triangles) · Hon Tran / Discover three.js (one
directional shadow light, 512–1024 map on phones, tight frustum, cap pixel ratio at ~2, MSAA over
post-process AA, Lambert/Standard over Physical) · Coder Legion (thermal throttling is invisible;
test on real devices) · three.js forum (PointLight shadows are six renders each; never on mobile).

Binding decisions:
- Two quality tiers chosen at start, never version-sniffed: low = coarse pointer or ≤ 4 cores.
  Low gets a 1.5 pixel-ratio cap, a 1024 shadow map and ramp lamps on even floors only (9 lights
  instead of 18); bloom is already WebGPU-only. Draw calls sit at 77–95 on both tiers.
- Pending a real phone: thermal behaviour over a six-minute round is the open measurement.

## 2026-10-07 — Matchmaking receipt (loop iteration 36)

Finding: three "rooms" of a load test reported identical kills and extractions. Colyseus
`joinOrCreate` ignores join options unless the handler filters by them, so every concurrent client
landed in one room; once rooms stopped locking at the drop, the earlier "3 rooms × 12" test had in
fact been one 36-player room with zero overruns (a stronger result than claimed, but not the one
claimed). Fix: the match handler filters by `seed`; seeded test rooms are now distinct and unseeded
lifetime joins only match each other. Receipt follows in the next three-room run.

## 2026-10-07 — LOD skill (operator ask, loop iteration 37)

Built `.claude/skills/lod/SKILL.md` and the pipeline it describes: `assets/blender/lod.py` (planar
dissolve then collapse decimate per level, materials and slots preserved), `build.ps1` emits
`_lod1`/`_lod2` for every model, `render/lod.ts` loads levels into `THREE.LOD` with 10%
hysteresis, the Tenant switches at 18 m and 40 m, only level 0 casts shadows. Levels: tenant
420→210→84 triangles, pod 144→72→28, crate 144→72→28. Probe on the roof at 12 s: 52 draw calls,
32.9k triangles, no page errors. Switch distances come from angular size (≈30 px at 1080p).

## 2026-10-07 — Instanced LOD and the silent lever (loop iteration 38)

Sources: three.js BatchedMesh docs (`setGeometryIdAt`, `reservedIndexCount`), `webgl_batch_lod_bvh`
(10 geometries × 5 LODs × 500k instances with BVH culling), @three.ez/batched-mesh-extensions
(`addGeometryLOD`; levels must share a vertex array), Bandinopla grass/debris write-up
(meshoptimizer simplification at load, radix sort). Folded into the LOD skill's instanced section.

Receipt: three seeded rooms at once now produce three different results (8/6/4 extractions,
6/8/14 kills, 0 overruns each), so the seed filter works.

Finding: no bot has pulled the lever in ~8 rounds. The condition compares the mate's bag with the
bot's own safe pocket; after the auction burn the mate's bag is usually small and vault finds make
safe pockets large, so the gate almost never opens. A `[lever]` line now logs both numbers at every
decision; the rate gets tuned from that data, not by feel.

## 2026-10-07 — Contracts (loop iteration 39)

Sources: ARC Raiders (daily Feats for currency, 5 weekly Trials drawn from buckets, points only on
extraction, best single raid counts) · Tarkov operational tasks (no penalty on failure; login-relative
timers drift and annoy) · THE FINALS (5 flat dailies, weeklies chain off dailies) · solodevstack
"retention hooks without dark patterns" (draw from different system buckets; nothing happens if you
skip) · rolearn first-week guide (3–5 slots, a 5-minute one and a 15-minute one; end every session
with unfinished business).

Binding decisions:
- Three daily contracts per account, drawn from three buckets (depth, loot, people), fixed 00:00 UTC
  reset, no streaks, no penalty. Each pays +5 Depth Rating and only counts on the results screen
  of a finished round. Shown on join and on results; the results line names the one you have left,
  which is the unfinished business that brings session 2.
- Weeklies wait until the daily funnel shows players returning for them.

## 2026-10-07 — three.js r186, learned and applied (operator ask, loop iteration 40)

Sources: Context7 `/mrdoob/three.js` (TSL instancing: `instancedBufferAttribute`, `range`,
`instance`; node material slots `colorNode/emissiveNode/positionNode`; `RenderPipeline` replacing
PostProcessing in r183, `pass().getTextureNode("output")`, `renderOutput` ordering, `mrt({output,
emissive})` for selective bloom; BatchedMesh `addGeometry/addInstance/setGeometryIdAt/setVisibleAt`),
the local `node_modules/three` inventory (682 TSL exports, 40+ display passes under
`addons/tsl/display`, Inspector addon), and the renderer sources for how both backends step an
`InstancedBufferAttribute` per instance (`WebGPUAttributeUtils` step mode, WebGL `vertexAttribDivisor`).

Written: `.claude/skills/threejs/SKILL.md` — renderer, post-processing, TSL, instancing, LOD and
loaders, procedural assets, the pitfalls this repo hit, and the proof commands.

Applied:
- Tower slabs, ramps and columns share one `MeshStandardNodeMaterial` whose emissive reads a
  per-instance `heat` attribute (0 standing, 1 cracking, 2 haunted) and pulses in the shader.
  The per-frame CPU tint loop and its instance-colour re-upload are gone; the bloom pass on WebGPU
  now picks the doomed slabs out on its own.
- Every shear throws twelve chunks from a 240-slot `BatchedMesh` (three shapes, one draw call),
  integrated with gravity for three seconds and recycled.
- `tools/e2e/probe-late.mjs` (PROBE_WAIT, PROBE_FORCE=1) captures a frame with glowing and
  sheared roof slabs for proof; `__shearline.tower()` exposes the view for it.

Receipts: `tsc` 0, lint 0, baseline probe 40 draw calls / 32.5k triangles (was 52 / 32.6k before
the lever round changed the lobby), forced-crack probe 63 draw calls with debris in flight, match
e2e 1 passed (11.8 s). Lesson: `BatchedMesh` refuses to mix indexed and non-indexed geometries
(`TetrahedronGeometry` is non-indexed) and the throw emptied the whole scene — the probe's draw-call
count caught it.

Lever data from the two boarding rounds: six decisions logged, one pull (mate bag 21 vs own safe 0),
one skipped on the 15% roll with mate bag 254 vs own safe 92. The gate works; the roll is the brake.

## 2026-10-07 — Skills and enhancements from research and from our own prior games (loop iteration 41)

Operator asks: "research more skills and enhancements for game development" and "find all of our
games that we've already created (Kong, Halo, Rocket League…) and learn or take resources from
them".

Prior games found: Halo Blood Gulch, Banana Shipment — the Kong arena shooter — and Banana Rocket car
soccer. All were earlier prototypes in the author's other workspace repo (not included here).

Web research: Colyseus 0.18 release notes and Prediction Playground (fixed 30 Hz step, shared
`applyInput`, `defineInput` sanitise, `allowRewindState`), MDN and the HdM Stuttgart Web Audio
performance notes (PannerNode HRTF cost, equalpower + lowpass on mobile, AudioParam listener),
Khronos glTF-Blender-IO issues #2519 and Blender 4.5 action naming (Actions vs NLA tracks), the
Makio64 TSL/WebGPU guide, threejsroadmap compute tutorials and `webgpu_compute_particles`
(`instancedArray`, `Fn().compute()`, `toAttribute()`), the JUICE PACK checklist and Valdemird's
web game-feel demo (hitstop 40–80 ms, squash 10–20 % anchored at the feet, ±10 % pitch),
AccelByte / Roblox server-authority posts (validate inputs, not outcomes; what authority cannot
catch).

Skills written: `netcode`, `game-audio`, `game-feel`, `blender-pipeline`, `gpu-particles`
(alongside `threejs` and `lod`).

Lifted from Banana Shipment and applied:
- Gamepad input (`packages/client/src/gamepad.ts`): radial deadzone, look as a rate × dt,
  squared curve, trigger hysteresis, face-button edges mapped onto the keyboard codes; Start
  opens settings; a pad counts as captured input. Haptic jolts on hurt, kill and nearby shears
  with the lease rule (one effect, never per frame).
- Positional audio: the listener rides the camera; crack, shear and other players' saw cuts come
  from where they happen through a PannerNode plus a distance lowpass. Footsteps every 0.8 m and
  landings from more than 1.2 m, remote ones on the flat footstep law (ref 8 m, rolloff 0.3).
- Landing squash on every figure (15 %, 25 % after a long drop), anchored at the feet.

Receipts: tsc 0, lint 0, probe 57 draw calls with no page errors, match e2e 1 passed (11.4 s).
Not copied: the 246 audio clips and the 2 MB rigged ape (no source masters on disk).

Next from the same sources: rig the tenant in Blender (Idle/Walk actions, SkeletonUtils.clone,
mixer crossfade by speed) per the blender-pipeline skill; the Halo Fresnel shield flare for
haunted slabs; Banana Rocket's buffer diagnostics on the interpolation path.

## 2026-10-07 — The operator played it on a pad and called it garbage (loop iteration 42)

Verdict from the operator's own screen (Opera GX, WebGPU, 2560×1440, Xbox One pad): LEGO figures
on a flat slab in a purple void, developer text boxes for a HUD, "the noises are terrible",
"my controller only allows me to move so far", "directional looking is shit".

Root causes found and fixed:
- **Stick movement was quantised.** `MoveInput.moveX/moveZ` were `int8`, so every stick value
  below full deflection became 0 and diagonals snapped or died. Now `float32`. The touch stick
  had the same bug.
- **Pad look was slow.** 3.1 rad/s with a squared curve gave 45°/s at half stick. Now 4.4 rad/s
  (≈250°/s), curve 1.6, pitch at 0.7× yaw, and turn acceleration to 1.7× after 0.2 s pinned.
- **Sounds were oscillator beeps.** Square-wave crack ticks, bandpassed hiss for shots, a loud
  kick every beat. Every one-shot is now built on a filtered-noise sweep (the gunshot body,
  landing grit, slab groan, a long rumble under the shear, a tremolo grind for the saw); the beat
  is quieter and lower by default (pulse 0.35), the hat only above 0.6 intensity, footsteps
  quieter and audible only within 26 m.
- **The look.** A brutalist city ring at dusk with sparse lit windows, a cloud deck below lit by
  the ember glow, stars and a moon, ash rising through the shaft (`render/world.ts`, five draw
  calls); a low warm key light with a cold rim and ACES tone mapping; darker, stained concrete;
  GTAO + bloom + vignette + grain on WebGPU; a HUD with Rajdhani/Barlow type, angled panels, a
  big timer and a floor ladder that burns at the collapse front.

Receipts: tsc 0 across packages, lint 0, shared 56 passed, server 6 passed, match e2e passed,
probe 80 draw calls with no page errors; the operator's tab reloaded onto the new server.

Still wrong, next: the figure itself (box proportions). A redesigned tenant in Blender follows.

## 2026-10-07 — Six reviews, the legibility batch, and the pivot (loop iteration 43)

Six agent reviews landed (two Opus 5.5, three Sonnet 5.5, one Gemini; the review files are not
included in this repo). Shipped from them in `04c3072`, `c8439c2` and this commit: the shoulder shot-origin
bug (shots missed the crosshair line by a capsule radius), hit confirmation, pad retune, aim
assist, the second audio pass, colour reservations, calmer skyline, three-source lighting,
auto-bid of the whole bag with a live SEAT PRICE, the uniform clock (first floor at 1:00, one
every 30 s), haunts cut, lever and market hidden until five matches, an intro card, an objective
line under a timer that counts to the next event, device-aware hints, `leave`/`seated` events.

Web research on fun (zone design, extraction loops, The Finals' cashout, dominant strategies):
the shrinking zone exists to stop hiding; encounter rate is the metric to protect; a camping
spot with no weakness is a dominant strategy; objective convergence (cashout steals, extraction
sirens) makes the last minute; "extract now or push deeper" is the only question that matters.

The operator's verdict after playing on a pad: "I hate the concept in general, make something
different." The dominant strategy in SHEARLINE was to stay on the roof; nobody met anybody.
Decision: pivot to SKYHOOK (`docs/SKYHOOK.md`), a first-person rooftop grapple arena with
recharging shields, four-second respawns and a moving Hot Roof. SHEARLINE's rules stay in
history; its engine, world, audio, HUD, pad and tooling carry over. The six-minute walkthrough
e2e is retired (`test.skip`).

Receipts: shared 56 passed, server 6 passed, lint 0, tsc 0, match e2e passed, probe 84 draw calls.

## 2026-10-07 — SKYHOOK built, then fixed from three playtests (loop iterations 44–46)

Pivot delivered: `packages/shared/src/arena.ts` (rooftops, props, rope, movement), `ArenaRoom`,
`arena.html` + `src/arena/main.ts` (first person). Operator verdicts and what they measured:
"concept is good, mechanics are shit" → pointer never locked, five bot deaths, two street deaths,
zero kills (server log); "mouse and joysticks go the wrong way" → every look input subtracted
and the strafe basis was mirrored since the first commit (fixed at the root: forward is
(−sin yaw, cos yaw), right is (−cos yaw, −sin yaw)); "visually bland, characters look like ass,
physics ass, roofs all the same" → five surface styles, neon parapets per roof hue, painted roof
numbers, lamps, KayKit props with collision, KayKit Adventurers (CC0) as the raiders, ground
acceleration and braking, snappier gravity.

Rope lessons (each one a measured fall pattern in `[fall]` traces): the hook snaps onto a roof
(or a prop's top); wall contact must not cut the rope; the 90° pendulum break does not belong on a
pull rope; landing on your own roof mid-pull must not re-ground you when the hook is above; the
rope must brake on arrival or you fly across the roof and off the far side; bots must hold the
rope whatever they see; release only over standing room. Bot street deaths: 60+ → 13 per 80 s.

Assets: KayKit Adventurers, City Builder Bits and Space Base Bits are CC0 (licence files read
from the repos); characters prepared by `assets/blender/kaykit_prep.py` (15 meshes → 1, 76 clips
→ 11, 3.6 MB → 0.8 MB).
