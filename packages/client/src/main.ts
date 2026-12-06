import * as THREE from "three/webgpu";
import { registerRenderer } from "./render/loaders.js";
import { createRenderer } from "./render/backend.js";
import { Client, Predict, getStateCallbacks, type Room } from "@colyseus/sdk";
import {
  generateTower,
  stepBody,
  createBody,
  type Body,
  type Tower,
  FLOOR_HEIGHT,
  ROOF,
  SEGMENTS_PER_FLOOR,
  segmentAt,
  segmentCenter,
  aimVector,
  dirVector,
  AUCTION_CLOSE_SECONDS,
  activeFloors,
} from "@shearline/shared";
import { pass, mrt, output, normalView, screenUV, float, vec3 } from "three/tsl";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
import { ao } from "three/addons/tsl/display/GTAONode.js";
import { film } from "three/addons/tsl/display/FilmNode.js";
import { World } from "./render/world.js";
import { TowerView } from "./render/tower.js";
import { CrateView } from "./render/crates.js";
import { Pulse } from "./audio/pulse.js";
import { Feel } from "./feel.js";
import { SettingsPanel } from "./settings.js";
import { DuoVoice, type Signal } from "./voice.js";
import { Clips, ClipBuffer, type Pose } from "./clips.js";
import { Portal } from "./portal.js";
import { PlayerView, placePods } from "./render/players.js";
import { InputState } from "./input.js";
import { jolt, padConnected } from "./gamepad.js";
import { Hud } from "./hud.js";

interface PlayerS {
  id: string; name: string; bot: boolean; x: number; y: number; z: number; yaw: number; vx: number; vy: number; vz: number; grounded: boolean; anchored: boolean; anchorX: number; anchorY: number; anchorZ: number; lineCooldown: number;
  floor: number; hp: number; alive: boolean; shear: boolean; bagValue: number; bagCount: number; safeValue: number;
  kills: number; wrath: number; squad: string; seat: number; pod: number;
}
interface SegmentS { id: number; status: number; columns: number }
interface ContainerS { id: number; seg: number; x: number; z: number; vault: boolean; opened: boolean }
interface StateS {
  seed: string; phase: number; t: number; players: Map<string, PlayerS>; segments: SegmentS[]; containers: ContainerS[];
  pressure: number; clearingPrice: number; votes: Map<string, number>;
}
interface MoveI { moveX: number; moveZ: number; jump: boolean; yaw: number; pitch: number; fire: boolean; saw: boolean; line: boolean }

const SERVER = (import.meta.env.VITE_SERVER_URL as string | undefined) ?? `ws://${location.hostname}:2567`;

async function main() {
  const form = document.getElementById("startForm") as HTMLFormElement;
  const nameInput = document.getElementById("name") as HTMLInputElement;
  const params = new URLSearchParams(location.search);
  // Portal SDK (CrazyGames) only on their origin; a no-op everywhere else.
  const portal = new Portal();
  await portal.init();
  nameInput.value = params.get("name") ?? portal.username ?? "";
  const name = await new Promise<string>((resolve) => {
    if (params.get("auto") === "1") resolve(nameInput.value || `Tenant ${Math.floor(Math.random() * 900 + 100)}`);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      resolve(nameInput.value.trim() || `Tenant ${Math.floor(Math.random() * 900 + 100)}`);
    });
  });
  document.getElementById("start")!.remove();

  const hud = new Hud();
  // The Pulse starts with the form's gesture; headless/auto runs resume it on the first key.
  const pulse = new Pulse();
  const feel = new Feel();
  const prefersStill = feel.reduced;
  const settings = new SettingsPanel();
  pulse.resume();
  window.addEventListener("keydown", () => pulse.resume());
  window.addEventListener("pointerdown", () => pulse.resume());
  // preserveDrawingBuffer only for headless capture (probe/e2e); it costs a copy per frame.
  const rendererParams = { antialias: true, preserveDrawingBuffer: params.get("capture") === "1" } as ConstructorParameters<typeof THREE.WebGPURenderer>[0];
  const lowTier = (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches) || (navigator.hardwareConcurrency ?? 8) <= 4;
  // ?renderer=webgl2 forces WebGL2; software WebGPU adapters and WebGPU device loss fall back to it.
  const { renderer, backend, reason: backendReason } = await createRenderer(rendererParams, (r) => {
    // Quality tier: phones and small laptops get a 1.5 pixel-ratio cap, a 1024 shadow map and
    // fewer lamps (draw calls stay under ~100 either way; fill rate and lights are the mobile cost).
    r.setPixelRatio(Math.min(window.devicePixelRatio, lowTier ? 1.5 : 2));
    r.setSize(window.innerWidth, window.innerHeight);
    r.shadowMap.enabled = true;
    document.body.prepend(r.domElement);
    // A lost GL context (mobile Safari under memory pressure, GPU resets) cannot be rebuilt in
    // place: say so and drop back in with name, account and duo intact.
    // Only when the context does not come back within 4 s: Chromium usually restores it itself,
    // and a reload on every blip threw a headless run back to the lobby mid-match.
    let contextLostTimer: ReturnType<typeof setTimeout> | null = null;
    r.domElement.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      console.warn("[gl] context lost");
      if (contextLostTimer) return;
      contextLostTimer = setTimeout(() => {
        const next = new URL(location.href);
        next.searchParams.set("auto", "1");
        next.searchParams.delete("room");
        document.getElementById("center")!.style.display = "block";
        document.getElementById("center")!.innerHTML = "<h2>GRAPHICS RESET</h2><p>The browser dropped the GPU. Dropping you back in…</p>";
        setTimeout(() => location.assign(next.toString()), 1500);
      }, 4000);
    });
    r.domElement.addEventListener("webglcontextrestored", () => {
      console.warn("[gl] context restored");
      if (contextLostTimer) clearTimeout(contextLostTimer);
      contextLostTimer = null;
    });
  });
  registerRenderer(renderer);
  // ?inspect=1: the three.js Inspector panel (passes, draw calls, node graphs) for render work.
  // Dev builds only: production bundles never contain the Inspector (import.meta.env.DEV is
  // statically false there, so the dynamic import is dropped).
  if (import.meta.env.DEV && params.get("inspect") === "1") {
    const { Inspector } = await import("three/addons/inspector/Inspector.js");
    renderer.inspector = new Inspector();
  }
  const debug: Record<string, unknown> = { backend, backendReason, renderer, canvas: renderer.domElement };
  (window as unknown as { __shearline: Record<string, unknown> }).__shearline = debug;

  const scene = new THREE.Scene();
  const earDir = new THREE.Vector3();
  const segPos = (id: number): [number, number, number] | undefined => {
    const s = tower?.segments[id];
    if (!s) return undefined;
    const c = segmentCenter(s);
    return [c.x, s.floor * FLOOR_HEIGHT, c.z];
  };
  scene.background = new THREE.Color(0x0a0c14);
  // Haze that lets the city ring (150–240 m) read as a silhouette instead of vanishing.
  scene.fog = new THREE.Fog(0x16101c, 70, 320);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  const world = new World(lowTier);
  scene.add(world.group);
  // Sky: a dusk gradient on an inverted dome (vertex colours, so it works on both backends), and a
  // faint ember glow far below the tower where the shorn floors go.
  {
    const dome = new THREE.SphereGeometry(380, 32, 16);
    const pos = dome.getAttribute("position") as THREE.BufferAttribute;
    const colours = new Float32Array(pos.count * 3);
    const top = new THREE.Color(0x04050b);
    const horizon = new THREE.Color(0x5a2a3c);
    const below = new THREE.Color(0x2a0c06);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const h = pos.getY(i) / 380; // -1..1
      // A thin warm band at the horizon (the last of the sun), then quickly to night.
      if (h >= 0) c.lerpColors(horizon, top, Math.pow(h, 0.45));
      else c.lerpColors(horizon, below, Math.pow(-h, 1.2));
      if (h > -0.02 && h < 0.08) c.lerp(new THREE.Color(0xd9663a), 0.35 * (1 - Math.abs(h - 0.03) / 0.05));
      colours[i * 3] = c.r;
      colours[i * 3 + 1] = c.g;
      colours[i * 3 + 2] = c.b;
    }
    dome.setAttribute("color", new THREE.BufferAttribute(colours, 3));
    const sky = new THREE.Mesh(dome, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    sky.name = "sky-dome";
    sky.renderOrder = -1;
    scene.add(sky);
    const ember = new THREE.PointLight(0xff5a1f, 60, 90, 1.6);
    ember.position.set(0, -30, 0);
    scene.add(ember);
  }
  const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 460);
  // Dusk: a low warm key from the horizon so columns throw long shadows across the slabs, a
  // cool sky fill, and a faint cold rim from the opposite side so figures separate from concrete.
  const sun = new THREE.DirectionalLight(0xffc48a, 3.0);
  sun.position.set(-60, 18, 40);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  sun.castShadow = true;
  sun.shadow.mapSize.set(lowTier ? 1024 : 2048, lowTier ? 1024 : 2048);
  sun.shadow.camera.left = -45; sun.shadow.camera.right = 45; sun.shadow.camera.top = 60; sun.shadow.camera.bottom = -40;
  const rim = new THREE.DirectionalLight(0x7fa8ff, 1.4);
  rim.position.set(50, 20, -60);
  scene.add(sun, rim, new THREE.HemisphereLight(0x3a4a6a, 0x1a1210, 0.35));
  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  const client = new Client(SERVER);
  hud.setPlayer("connecting…");
  // The SDK's Room generic wants the schema class; the state is read through the StateS cast below.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type AnyRoom = Room<any, any>;
  // Account = a token this browser made up once. No sign-up; Depth Rating accrues to it every round.
  let token: string | undefined;
  try {
    token = localStorage.getItem("shearline.token") ?? undefined;
    if (!token) {
      token = crypto.randomUUID();
      localStorage.setItem("shearline.token", token);
    }
  } catch {
    token = undefined;
  }
  // Play with a friend: an invite link carries the room and a squad code. The inviter's own squad
  // code is minted up front so the link exists the moment they are in.
  const squad = (params.get("squad") ?? crypto.randomUUID().slice(0, 8)).replace(/[^\w-]/g, "").slice(0, 32);
  const inviteRoom = params.get("room");
  let room: AnyRoom;
  if (inviteRoom) {
    try {
      room = (await client.joinById(inviteRoom, { name, token, squad })) as AnyRoom;
    } catch {
      room = (await client.joinOrCreate("match", { name, seed: params.get("seed") ?? undefined, token, squad })) as AnyRoom;
      hud.log("That tower already dropped. You are in the next one.", "warn");
    }
  } else {
    room = (await client.joinOrCreate("match", { name, seed: params.get("seed") ?? undefined, token, squad })) as AnyRoom;
  }
  const inviteUrl = `${location.origin}${location.pathname}?room=${encodeURIComponent(room.roomId)}&squad=${encodeURIComponent(squad)}`;
  debug.inviteUrl = inviteUrl;
  hud.setInvite(inviteUrl, () => hud.log("Invite link copied. Your duo shares bids, bags on the HUD, and a pod.", "warn"));
  room.onMessage("board", (b: { lifetime: { name: string; depth: number; extractions: number }[]; weekly: { name: string; deepest: number; rating: number }[] }) => {
    // Two boards, never one: this week's deepest descent beside lifetime Depth Rating.
    if (b.weekly.length > 0) hud.log(`This week: ${b.weekly.map((r) => `${r.name} ${r.deepest} deep`).join(" · ")}`);
    if (b.lifetime.length > 0) hud.log(`All time: ${b.lifetime.map((r) => `${r.name} ${r.depth}`).join(" · ")}`);
  });
  // The coach: one line at a time for your first three drops (ARC Raiders rule: the tutorial is
  // the first raid). Veterans get the hatch and shear prompts only.
  const coach = { matches: 0, known: false, usedLine: false, looted: false, safeAt: -1 };
  room.onMessage("contracts", (list: { id: string; text: string; done: boolean }[]) => {
    const open = list.filter((c) => !c.done);
    if (open.length > 0) hud.log(`Today's contracts (+5 each): ${open.map((c) => c.text).join(" · ")}`, "warn");
  });
  room.onMessage("account", (m: { depth: number; matches: number; extractions: number }) => {
    coach.matches = m.matches;
    coach.known = true;
    hud.log(m.matches === 0 ? "First drop. Every round pays Depth Rating, extracted or not." : `Depth Rating ${m.depth} · ${m.matches} drops · ${m.extractions} extractions`);
  });
  const $ = getStateCallbacks(room);
  const st = () => room.state as StateS;
  const input = new InputState(renderer.domElement);
  /** A key for the hint copy: keyboard code or pad button, whichever the player is using. */
  const key = (kb: string, pad: string) => (input.pad ? `<kbd>${pad}</kbd>` : `<kbd>${kb}</kbd>`);
  // The intro card: the goal in three beats, on every join, until the player moves or 8 s pass.
  let introUntil = performance.now() + 8000;
  const intro = () =>
    `<div class="intro"><h2>GET OUT RICH.</h2>
    <p>The tower is falling from the bottom up. The best loot is at the bottom.</p>
    <div class="step"><b>1</b><span><b>DIVE</b> — open crates on the low floors. ${key("E", "B")}</span></div>
    <div class="step"><b>2</b><span><b>CARRY MORE THAN THE SEAT PRICE</b> — the eight richest bags board when seats lock at 5:00.</span></div>
    <div class="step"><b>3</b><span><b>GET OUT</b> — reach a pod on the roof before 5:45. ${key("G", "RB")}</span></div>
    <p class="fine">Die and you keep only your safe pocket. Then you vote what falls next.</p></div>`;
  hud.showCenter(intro());
  settings.onChange((s) => {
    pulse.setVolumes(s.master, s.pulse, s.sfx);
    input.sensitivity = s.sensitivity;
    input.invertY = s.invertY;
    feel.reduced = prefersStill || !s.shake;
    document.documentElement.style.setProperty("--hud-scale", String(s.hudScale));
  });

  let tower: Tower | undefined;
  let towerView: TowerView | undefined;
  let crates: CrateView | undefined;
  const views = new Map<string, PlayerView>();
  /** Per-player footstep accumulator and fall height, for the step and landing sounds. */
  const gait = new Map<string, { x: number; y: number; z: number; acc: number; grounded: boolean; fallFrom: number }>();
  const gone = new Set<number>();
  const predict = Predict.get(room);
  const move = room.input<MoveI>({ mode: "reliable" });
  let me: ReturnType<typeof predict.reconciler> | undefined;
  let myBody: Body | undefined;
  let voteRing = 0;

  const ensureTower = () => {
    if (tower || !st().seed) return;
    portal.loadingStart();
    const pregone = st().segments.filter((s) => s.status === 2).map((s) => s.id);
    tower = generateTower(st().seed, new Set(pregone.filter((id) => Math.floor(id / SEGMENTS_PER_FLOOR) < ROOF)));
    towerView = new TowerView(tower);
    scene.add(towerView.group);
    // Lit ramps: the routes up are the brightest things in the tower (shadowless point lights).
    for (const seg of tower.segments) {
      if (seg.kind !== "ramp" || !seg.rampDir) continue;
      const c = segmentCenter(seg);
      const [dx, dz] = dirVector(seg.rampDir);
      // Low tier: every point light is per-fragment cost on a phone GPU; keep lamps on even floors.
      if (lowTier && seg.floor % 2 === 1) continue;
      const lamp = new THREE.PointLight(0xffb060, 30, 20, 2);
      lamp.position.set(c.x + dx * 4, seg.floor * FLOOR_HEIGHT + FLOOR_HEIGHT - 0.6, c.z + dz * 4);
      scene.add(lamp);
    }
    for (const s of st().segments) {
      towerView.setStatus(s.id, s.status, s.columns);
      if (s.status === 2) gone.add(s.id);
    }
    hud.log(`Tower ${st().seed} rendered`);
    portal.loadingStop();
    // Crates: one instance per container, placed on its segment's floor.
    crates = new CrateView(Math.max(1, st().containers.length));
    scene.add(crates.group);
    for (const c of st().containers) {
      const seg = tower.segments[c.seg];
      if (seg) crates.set(c.id, c.x, seg.floor * FLOOR_HEIGHT, c.z, c.vault, c.opened);
    }
    // Four pods on the roof: the corner slots that are standing, pushed toward the outer edge.
    const corners = tower.segments.filter((s) => s.floor === ROOF && s.ring % 2 === 0 && s.kind !== "void" && !s.pregone).slice(0, 4);
    const spots = corners.map((s) => {
      const c = segmentCenter(s);
      // Into the outer corner of the slot, clear of the spawn jitter around the slot centre.
      return { x: c.x + Math.sign(c.x) * 4.5, z: c.z + Math.sign(c.z) * 4.5 };
    });
    void placePods(scene, spots, ROOF * FLOOR_HEIGHT).catch(() => undefined);
  };

  room.onStateChange.once(() => {
  $(room.state).listen("seed", () => ensureTower());
  $(room.state).containers!.onAdd((c) => {
    const place = () => {
      const seg = tower?.segments[c.seg];
      if (crates && seg) crates.set(c.id, c.x, seg.floor * FLOOR_HEIGHT, c.z, c.vault, c.opened);
    };
    place();
    $(c).onChange(place);
  });
  $(room.state).segments!.onAdd((seg) => {
    let last = seg.status;
    $(seg).onChange(() => {
      if (seg.status === 2) gone.add(seg.id);
      else gone.delete(seg.id);
      towerView?.setStatus(seg.id, seg.status, seg.columns);
      if (seg.status !== last) {
        if (seg.status === 1) pulse.crack(segPos(seg.id));
        else if (seg.status === 2) {
          pulse.shear(segPos(seg.id));
          // The nearer the shear, the harder the camera is thrown (zero beyond 30 m).
          const me = st().players.get(room.sessionId);
          const s = tower?.segments[seg.id];
          if (me && s) {
            const c = segmentCenter(s);
            const d = Math.hypot(c.x - me.x, s.floor * FLOOR_HEIGHT - me.y, c.z - me.z);
            feel.add(0.7 * Math.max(0, 1 - d / 30));
            jolt(0.8 * Math.max(0, 1 - d / 30), 220);
          }
        }
        last = seg.status;
      }
    });
  });
  $(room.state).players!.onAdd((p, id) => {
    const self = id === room.sessionId;
    const view = new PlayerView(p.name, self);
    if (self) view.markSelf();
    views.set(id, view);
    scene.add(view.group);
    if (self) {
      myBody = createBody(p.x, p.z, p.floor);
      me = predict.reconciler<PlayerS, MoveI>(p as PlayerS, {
        input: move,
        fields: ["x", "y", "z", "vx", "vy", "vz", "grounded", "floor", "anchored", "anchorX", "anchorY", "anchorZ", "lineCooldown"],
        step: (ctx, s, cmd) => {
          if (!tower) return;
          const b = myBody!;
          b.x = s.x; b.y = s.y; b.z = s.z; b.vx = s.vx ?? 0; b.vy = s.vy ?? 0; b.vz = s.vz ?? 0;
          b.grounded = s.grounded ?? true; b.floor = s.floor ?? ROOF;
          b.anchored = s.anchored ?? false; b.anchorX = s.anchorX ?? 0; b.anchorY = s.anchorY ?? 0; b.anchorZ = s.anchorZ ?? 0; b.lineCooldown = s.lineCooldown ?? 0;
          stepBody(tower, b, { moveX: cmd.moveX, moveZ: cmd.moveZ, jump: cmd.jump, yaw: cmd.yaw, pitch: cmd.pitch, line: cmd.line }, ctx.dt, gone);
          s.x = b.x; s.y = b.y; s.z = b.z; s.vx = b.vx; s.vy = b.vy; s.vz = b.vz; s.grounded = b.grounded; s.floor = b.floor;
          s.anchored = b.anchored; s.anchorX = b.anchorX; s.anchorY = b.anchorY; s.anchorZ = b.anchorZ; s.lineCooldown = b.lineCooldown;
        },
      });
      void me;
      $(p).listen("alive", (alive) => {
        if (!alive) hud.log("You are a Shear now. 1–8 vote the next segment on the lowest active floor, H haunts it.", "dead");
      });
    }
  });
  $(room.state).players!.onRemove((_p, id) => {
    const v = views.get(id);
    if (v) scene.remove(v.group);
    views.delete(id);
  });
  ensureTower();
  });
  predict.attachAll("players", { mode: "lerp", delay: 100, fields: ["x", "y", "z", "yaw"] });

  room.onMessage("loot", (items: { name: string; rarity: string; value: number }[]) => {
    for (const it of items) hud.log(`${it.rarity.toUpperCase()} ${it.name} +${it.value}`, it.value >= 70 ? "warn" : "");
    pulse.chime(Math.max(...items.map((it) => it.value), 0));
  });
  room.onMessage("kill", (m: { victim: string; by: string }) => {
    const v = st().players.get(m.victim)?.name ?? m.victim;
    const k = st().players.get(m.by)?.name ?? m.by;
    if (m.by === room.sessionId) {
      feel.hitstop(80);
      feel.add(0.3);
      jolt(0.35, 90);
      pulse.kill();
    }
    if (m.victim === room.sessionId) pulse.death();
    // Death cam: three and a half seconds on whoever did it, then the slow orbit.
    if (m.victim === room.sessionId && m.by !== room.sessionId && st().players.has(m.by)) deathCam = { by: m.by, until: performance.now() + 3500 };
    // Your death: replay the last six seconds from an orbiting camera and record the clip.
    if (m.victim === room.sessionId) {
      void clips.replay(clipBuffer.tail(6), room.sessionId).then((blob) => {
        if (blob) hud.log(`Clip ready (${Math.round(blob.size / 1024)} kB). <kbd>C</kbd> shares or saves it.`, "warn");
      });
    }
    hud.log(`${k} → ${v}`, m.victim === room.sessionId ? "dead" : "");
  });
  // Your hit landed: a marker on the crosshair, a tick, a damage number that drifts up, a nudge
  // in the pad. Nothing confirmed a hit before this; "I can't aim" was partly "I can't tell".
  const crosshair = document.getElementById("crosshair")!;
  let markerTimer: ReturnType<typeof setTimeout> | null = null;
  room.onMessage("hit", (m: { victim: string; amount: number; head: boolean; hp: number }) => {
    pulse.hit();
    jolt(0.18, 60);
    crosshair.classList.remove("hit", "head");
    void crosshair.offsetWidth; // restart the animation
    crosshair.classList.add(m.head ? "head" : "hit");
    if (markerTimer) clearTimeout(markerTimer);
    markerTimer = setTimeout(() => crosshair.classList.remove("hit", "head"), 220);
    const n = document.createElement("div");
    n.className = "dmg" + (m.head ? " head" : "");
    n.textContent = String(Math.round(m.amount));
    n.style.left = `calc(50% + ${(Math.random() - 0.5) * 60}px)`;
    document.getElementById("hud")!.appendChild(n);
    setTimeout(() => n.remove(), 700);
  });
  room.onMessage("cut", (m: { seg: number; by: string }) => {
    pulse.saw(m.by === room.sessionId ? undefined : segPos(m.seg));
    if (m.by !== room.sessionId) hud.log(`${st().players.get(m.by)?.name ?? "someone"} cut a column on segment ${m.seg}`, "warn");
  });
  room.onMessage("auction", (m: { price: number; winners: string[] }) => {
    pulse.auction();
    hud.log(`Auction closed. Seats cost ${m.price}. ${m.winners.includes(room.sessionId) ? "YOU HAVE A SEAT. Climb to the roof and press G." : "No seat. Take the chute with your safe pocket."}`, "warn");
  });
  room.onMessage("launch", (m: { extracted: string[] }) => {
    pulse.pod();
    hud.log(`Pods launched. ${m.extracted.length} extracted.`, "warn");
  });
  room.onMessage("whisper", (m: { text: string }) => {
    if (settings.value.chat) hud.log(m.text, "dead");
  });

  // Duo voice: one peer connection to the squad-mate, signalled through the room.
  let ice: RTCIceServer[] = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }];
  const voice = new DuoVoice(
    room.sessionId,
    () => ice,
    (s) => room.send("rtc", s),
    (s) => {
      if (s === "live") hud.log("Duo voice is live. V mutes.", "warn");
      else if (s === "failed") hud.log("Duo voice could not connect (mic denied or no route).", "warn");
    },
  );
  room.onMessage("ice", (servers: RTCIceServer[]) => {
    ice = servers;
  });
  room.onMessage("rtc", (s: Signal) => void voice.receive(s));
  let mateId: string | null = null;
  // Chat & voice preference (settings, or the portal's DisableChat).
  if (portal.disableChat) settings.force("chat", false);
  settings.onChange((s) => {
    voice.chatDisabled = !s.chat;
  });
  room.onMessage("bet", (m: { on: string; stake: number; pool: number | null }) => {
    hud.log(`Staked ${m.stake} Wrath on ${st().players.get(m.on)?.name ?? "someone"}${m.pool !== null ? ` · pool ${m.pool}` : ""}`, "dead");
  });
  room.onMessage("market", (m: { pool: number; refunded: boolean; payouts: [string, number][] }) => {
    const mine = m.payouts.find(([id]) => id === room.sessionId)?.[1];
    hud.log(m.refunded ? `Shear Market refunded (nobody backed an extracted player).` : `Shear Market settled: pool ${m.pool}${mine !== undefined ? `, you receive ${mine} Wrath` : ""}.`, "dead");
  });
  room.onMessage("purge", (m: { by: string; victim: string; pod: number }) => {
    const by = st().players.get(m.by)?.name ?? "someone";
    const victim = st().players.get(m.victim)?.name ?? "someone";
    hud.log(`${by} pulled the lever on ${victim} in pod ${m.pod}.`, m.victim === room.sessionId ? "dead" : "warn");
  });
  room.onMessage("results", (m: { results: { id: string; name: string; extracted: boolean; bagValue: number; safeValue: number; kills: number; wrath: number; deepest: number; rating: number; depth: number; contractsDone: string[]; contracts: { id: string; text: string; done: boolean }[] }[]; tower: { seed: string; shorn: number; rose: boolean } | null }) => {
    const rows = m.results
      .sort((a, b) => b.bagValue + b.safeValue - (a.bagValue + a.safeValue))
      .map((r) => `<div>${r.extracted ? "✔" : "✘"} ${r.name} — ${r.bagValue + r.safeValue} · ${r.kills} kills · ${r.wrath} wrath · ${r.deepest} deep</div>`)
      .join("");
    const me = m.results.find((r) => r.id === room.sessionId);
    const rating = me && me.rating > 0 ? `<p>+${me.rating} Depth Rating → ${me.depth}</p>` : "";
    // Contracts: name what was done and the one still open (the unfinished business for tomorrow).
    const doneTexts = (me?.contracts ?? []).filter((c) => me?.contractsDone.includes(c.id)).map((c) => c.text);
    const openTexts = (me?.contracts ?? []).filter((c) => !c.done).map((c) => c.text);
    const contracts = me && me.contracts.length > 0 ? `<p>${doneTexts.length > 0 ? `Contract done: ${doneTexts.join(" · ")} (+${doneTexts.length * 5}). ` : ""}${openTexts.length > 0 ? `Still open today: ${openTexts.join(" · ")}.` : "All three contracts done today."}</p>` : "";
    const tower = m.tower ? (m.tower.rose ? "<p>The tower is a skeleton. A new one rises.</p>" : `<p>Tower ${Math.round(m.tower.shorn * 100)}% shorn. It stands until 60%.</p>`) : "";
    // The results screen is the lobby: DROP AGAIN keeps name, account and duo; the countdown does
    // it for you unless you stop it. No form, no menu in between.
    const clipBtn = clips.lastClip ? ` <button id="shareClip" class="ghost">share clip</button>` : "";
    hud.showCenter(`<h2>RESULTS</h2>${rows}${rating}${contracts}${tower}<p><button id="again" class="cta">DROP AGAIN</button> <span id="againIn">in 15 s</span> <button id="stay" class="ghost">stay</button>${clipBtn}</p>`);
    document.getElementById("shareClip")?.addEventListener("click", () => void clips.share());
    const next = new URL(location.href);
    next.searchParams.set("name", name);
    next.searchParams.set("squad", squad);
    next.searchParams.set("auto", "1");
    next.searchParams.delete("room");
    next.searchParams.delete("seed");
    let left = 15;
    const tick = setInterval(() => {
      left--;
      const el = document.getElementById("againIn");
      if (el) el.textContent = left > 0 ? `in ${left} s` : "";
      if (left <= 0) {
        clearInterval(tick);
        location.assign(next.toString());
      }
    }, 1000);
    document.getElementById("again")?.addEventListener("click", () => {
      clearInterval(tick);
      location.assign(next.toString());
    });
    document.getElementById("stay")?.addEventListener("click", () => {
      clearInterval(tick);
      const el = document.getElementById("againIn");
      if (el) el.textContent = "";
    });
  });
  room.onLeave(() => hud.log("Disconnected", "warn"));

  // Per-step input staging.
  const stage = () => {
    const mv = input.move();
    const d = move.data;
    d.moveX = mv.x;
    d.moveZ = mv.z;
    d.jump = input.keys.has("Space");
    d.yaw = input.yaw;
    d.pitch = input.pitch;
    d.fire = input.firing;
    d.saw = input.keys.has("KeyF");
    d.line = input.lining || input.keys.has("KeyQ");
    // Local SFX on the input edge: the server still decides whether the shot or cut lands.
    const nowMs = performance.now();
    if (d.fire && nowMs - sfx.shotAt > 110) {
      sfx.shotAt = nowMs;
      pulse.shot();
    }
    move.send();
  };
  const sfx = { shotAt: 0, anchored: false };

  const nearestContainer = (): ContainerS | undefined => {
    const p = st().players.get(room.sessionId);
    if (!p) return undefined;
    let best: ContainerS | undefined;
    let bestD = 2.2;
    for (const c of st().containers) {
      if (c.opened) continue;
      const seg = tower?.segments[c.seg];
      if (!seg || seg.floor !== p.floor) continue;
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  };

  const lowestActiveFloor = (): number | undefined => {
    if (!tower) return undefined;
    const t = st().t;
    for (let f = 0; f < tower.windows.length; f++) {
      const [a, b] = tower.windows[f]!;
      if (t >= a && t < b) return f;
    }
    return undefined;
  };

  const timer = new THREE.Timer();
  const camTarget = new THREE.Vector3();
  const camPos = new THREE.Vector3();
  const camBase = new THREE.Vector3();
  let lastHp = 100;
  let deathCam: { by: string; until: number } | null = null;
  let lastPhase = -1;
  // Bloom on the bright things only (ramp lamps, visors, crack glow): threshold 0.85 so the
  // concrete never blooms. WebGPU only; the WebGL2 fallback renders straight.
  let post: THREE.RenderPipeline | null = null;
  if (backend === "webgpu" && params.get("bloom") !== "0") {
    post = new THREE.RenderPipeline(renderer);
    const scenePass = pass(scene, camera);
    scenePass.setMRT(mrt({ output, normal: normalView }));
    const colour = scenePass.getTextureNode("output");
    // Ground-truth AO from the same pass's depth and normals: contact shadow under every figure
    // and crate, darkness where columns meet slabs. Half resolution on the low tier.
    const aoPass = ao(scenePass.getTextureNode("depth"), scenePass.getTextureNode("normal"), camera);
    aoPass.radius.value = 1.2;
    aoPass.scale.value = 1.4;
    aoPass.resolutionScale = lowTier ? 0.5 : 0.75;
    const aoR = aoPass.getTextureNode().sample(screenUV).r;
    const occluded = colour.mul(float(0.35).mix(float(1), aoR));
    const lit = occluded.add(bloom(occluded, 0.6, 0.3, 1.0));
    // Vignette and a touch of grain: the frame stops looking like a viewport.
    const d = screenUV.sub(0.5).length();
    const vignette = d.mul(1.25).pow(2.2).oneMinus().clamp(0.25, 1);
    post.outputNode = film(lit.mul(vec3(vignette)), float(0.08));
  }
  const render = () => (post ? post.render() : renderer.render(scene, camera));
  debug.render = render;
  debug.tower = () => ({ view: towerView, tower });
  debug.pad = () => ({ connected: padConnected(), active: input.pad, yaw: input.yaw, pitch: input.pitch, move: input.move() });
  // Clips: twelve seconds of poses in a ring; your death replays the last six and records them.
  const clipBuffer = new ClipBuffer(12, 10);
  const clips = new Clips({ canvas: renderer.domElement, camera, views, render, audio: pulse.captureStream() });
  debug.clip = () => clips.replay(clipBuffer.tail(6), room.sessionId).then((b) => b?.size ?? 0);
  debug.camera = camera;
  debug.input = input;
  // Nearest unopened crate on my floor at any distance, for tests and the coach.
  debug.crate = () => {
    const p = st().players.get(room.sessionId);
    if (!p) return null;
    let best: { x: number; z: number; d: number } | null = null;
    for (const c of st().containers) {
      if (c.opened || tower?.segments[c.seg]?.floor !== p.floor) continue;
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (!best || d < best.d) best = { x: c.x, z: c.z, d };
    }
    return best;
  };
  debug.sample = () => {
    const p = st().players.get(room.sessionId);
    return p
      ? { raw: { x: p.x, y: p.y, z: p.z, floor: p.floor, anchored: p.anchored, grounded: p.grounded, hp: p.hp }, predicted: { x: predict.value(p as unknown as object, "x" as never), y: predict.value(p as unknown as object, "y" as never), z: predict.value(p as unknown as object, "z" as never) }, cam: camera.position.toArray(), views: views.size, children: scene.children.length, drawCalls: (renderer.info as unknown as { render?: { drawCalls?: number } }).render?.drawCalls ?? null }
      : null;
  };
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    timer.update();
    const dt = timer.getDelta();
    // Pad aim assist, friction only: the view slows while the crosshair sits near a living
    // enemy (a 4° cone within 12 m, narrowing to 2° at 40 m). It never moves a still crosshair
    // and the mouse gets none.
    input.assist = 1;
    if (input.pad) {
      const me = st().players.get(room.sessionId);
      if (me?.alive) {
        const fwd = aimVector(input.yaw, input.pitch);
        let best = 1;
        for (const [id, q] of st().players) {
          if (id === room.sessionId || !q.alive) continue;
          const dx = q.x - me.x;
          const dy = q.y + 1.2 - (me.y + 1.5);
          const dz = q.z - me.z;
          const d = Math.hypot(dx, dy, dz);
          if (d < 1 || d > 40) continue;
          const cos = (dx * fwd.x + dy * fwd.y + dz * fwd.z) / d;
          const ang = Math.acos(Math.max(-1, Math.min(1, cos)));
          const cone = ((d <= 12 ? 4 : 4 - 2 * Math.min(1, (d - 12) / 28)) * Math.PI) / 180;
          if (ang < cone) best = Math.min(best, 0.55 + 0.15 * (ang / cone));
        }
        input.assist = best;
      }
    }
    input.poll(dt);
    if (introUntil) {
      const mv = input.move();
      if (performance.now() > introUntil || mv.x !== 0 || mv.z !== 0 || input.keys.has("Space")) {
        introUntil = 0;
        hud.showCenter(null);
      }
    }
    if (!st().players) {
      render();
      return;
    }
    // Hitstop: the picture freezes for a few frames; prediction catches up afterwards.
    if (feel.stopped) {
      render();
      return;
    }
    // A clip replay owns the views and the camera until it resolves.
    if (clips.replaying) return;
    ensureTower();
    const p = st().players.get(room.sessionId);
    if (p) {
      if (p.hp < lastHp) {
        feel.flash();
        feel.add(Math.min(0.6, (lastHp - p.hp) / 40));
        pulse.hurt();
        jolt(Math.min(1, (lastHp - p.hp) / 30), 140);
      }
      lastHp = p.hp;
      if (p.anchored && !sfx.anchored) pulse.whip();
      sfx.anchored = !!p.anchored;
    }

    // The Pulse follows the server clock; the hat comes in as the front closes on your floor.
    let front = -1;
    if (tower) {
      front = Math.max(-1, ...activeFloors(tower, st().t ?? 0));
      const myFloor = p?.floor ?? ROOF;
      pulse.intensity = Math.max(0, Math.min(1, 1 - (myFloor - front - 1) / 3));
    }

    // Coaching line.
    if (p) {
      const t = st().t ?? 0;
      const phase = st().phase;
      const rookie = !coach.known || coach.matches < 3;
      if (p.anchored) coach.usedLine = true;
      if (p.bagCount > 0 || p.safeValue > 0) coach.looted = true;
      if (p.safeValue > 0 && coach.safeAt < 0) coach.safeAt = t;
      let hint = "";
      const veteran = coach.known && coach.matches >= 5;
      const c = nearestContainer();
      if (!p.alive) hint = p.shear ? `You are a <b>Shear</b>. <kbd>1–8</kbd> vote which segment falls next.${veteran ? " <kbd>M</kbd> stakes Wrath on who gets out." : ""}` : "";
      else if (phase === 0) hint = rookie ? (input.pad ? "Filling the tower. Left stick moves · right stick looks · <kbd>A</kbd> jumps · <kbd>LT</kbd> throws the Line." : "Filling the tower. <kbd>WASD</kbd> move · mouse look · <kbd>Space</kbd> jump · right mouse throws the Line.") : "";
      else if (phase === 4) hint = p.seat === 3 ? "You are out. Watch the roof go." : "The pods are gone. The roof shears at 6:00.";
      else if (phase === 3) hint = p.seat >= 1 && p.seat <= 2 ? (p.seat === 2 ? (veteran ? "Aboard. <kbd>P</kbd> in the last eight seconds takes your pod-mate's bag and costs your safe pocket." : "Aboard. Hold on until 5:45.") : `<b>You have a seat.</b> Reach the roof and press ${key("G", "RB")} to board.`) : "No seat. Your safe pocket survives anyway. The roof is the last place standing.";
      else if (p.floor <= front + 1) hint = "<b>The front is at your floor.</b> Climb a ramp or throw the Line up.";
      else if (rookie && !coach.looted && p.floor >= ROOF && t < 60) hint = "The roof is picked clean. <b>The loot is below</b> — take a ramp down ▼";
      else if (rookie && !coach.looted && c) hint = `${key("E", "B")} opens it. Your best item goes in your <b>safe pocket</b> — that one comes home even if you die.`;
      else if (rookie && p.safeValue > 0 && t < coach.safeAt + 12) hint = `<b>Safe pocket: ${p.safeValue}.</b> That comes home even if you die. Everything else needs a seat.`;
      else if (rookie && !coach.looted && t < 120) hint = `${key("E", "B")} by a crate opens it. Deeper floors pay more. Floor 1 falls at 1:00, then one floor every 30 s.`;
      else if (rookie && !coach.usedLine && t > 25 && t < 150) hint = input.pad ? "Hold <kbd>LT</kbd> aiming at any slab in view: the Line pulls you there, momentum kept." : "Hold <b>right mouse</b> (or <kbd>Q</kbd>) aiming at any slab in view: the Line pulls you there, momentum kept.";
      else if (rookie && t > AUCTION_CLOSE_SECONDS - 60 && p.seat === 0 && t < AUCTION_CLOSE_SECONDS) hint = p.bagValue >= st().clearingPrice ? `<b>You are above the seat price.</b> Keep the bag and climb; seats lock at 5:00.` : `<b>Below the seat price.</b> Seat ${st().clearingPrice}, you carry ${p.bagValue}. Loot deeper or take someone's bag.`;
      else if (t >= AUCTION_CLOSE_SECONDS - 90 && p.floor < ROOF - 2 && p.seat === 0 && t < AUCTION_CLOSE_SECONDS) hint = "Start climbing. The pods leave the roof at 5:45.";
      hud.hint(hint);
    }
    pulse.sync(st().t ?? 0, st().phase >= 1 && st().phase <= 4);
    pulse.setAmbience(pulse.intensity, Math.max(0, Math.min(1, (st().players.get(room.sessionId)?.y ?? 0) / 32)));

    if (p && p.alive && st().phase >= 1 && st().phase <= 4) {
      const steps = predict.tick(now);
      for (let i = 0; i < steps; i++) stage();
    } else {
      predict.tick(now);
    }

    // One-shot actions.
    if (input.once("KeyE")) {
      const c = nearestContainer();
      if (c) room.send("loot", c.id);
    }
    if (input.once("KeyG")) room.send("board");
    if (input.once("KeyV")) hud.log(voice.toggleMute() ? "Mic muted." : "Mic open.", "warn");
    if (input.once("KeyC") && clips.lastClip) void clips.share().then((r) => hud.log(r === "shared" ? "Clip shared." : r === "saved" ? "Clip saved." : "No clip yet.", "warn"));
    if (input.once("KeyP")) room.send("purge");
    if (input.once("KeyM") && p?.shear) {
      // Stake 10 Wrath on the living player nearest the camera's view direction.
      const alive = [...st().players.values()].filter((q) => q.alive);
      if (alive.length > 0) {
        const fwd = aimVector(input.yaw, input.pitch);
        let best = alive[0]!;
        let bestDot = -Infinity;
        for (const q of alive) {
          const dx = q.x - camera.position.x, dy = q.y - camera.position.y, dz = q.z - camera.position.z;
          const len = Math.hypot(dx, dy, dz) || 1;
          const dot = (dx * fwd.x + dy * fwd.y + dz * fwd.z) / len;
          if (dot > bestDot) {
            bestDot = dot;
            best = q;
          }
        }
        room.send("bet", { on: best.id, stake: 10 });
      }
    }
    for (let k = 1; k <= 8; k++) {
      if (input.once(`Digit${k}`) && p && p.shear) {
        const f = lowestActiveFloor();
        if (f !== undefined) {
          voteRing = k - 1;
          room.send("vote", f * SEGMENTS_PER_FLOOR + voteRing);
          hud.log(`Vote: floor ${f + 1} segment ${k}`, "dead");
        }
      }
    }

    // Views.
    for (const [id, view] of views) {
      const s = st().players.get(id);
      if (!s) continue;
      const x = predict.value(s as unknown as object, "x" as never);
      const y = predict.value(s as unknown as object, "y" as never);
      const z = predict.value(s as unknown as object, "z" as never);
      const yaw = id === room.sessionId ? input.yaw : predict.value(s as unknown as object, "yaw" as never);
      view.set(x, y, z, yaw, s.alive, s.shear, !!s.grounded, dt);
      view.setLine(scene, s.alive && s.anchored, s.anchorX, s.anchorY, s.anchorZ);
      // Footsteps every 0.8 m on the ground, a thud on landing from more than a metre up. Yours
      // sit on the bus; everyone else's come from where they are, on the flat footstep law.
      const g = gait.get(id) ?? { x, y, z, acc: 0, grounded: true, fallFrom: y };
      const pos: [number, number, number] | undefined = id === room.sessionId ? undefined : [x, y, z];
      if (s.alive) {
        if (s.grounded) {
          g.acc += Math.hypot(x - g.x, z - g.z);
          if (!g.grounded && g.fallFrom - y > 1.2) pulse.land(pos, g.fallFrom - y > 6);
          if (g.acc > 0.8) {
            g.acc = 0;
            pulse.step(pos);
          }
        } else if (g.grounded) g.fallFrom = y;
        else g.fallFrom = Math.max(g.fallFrom, y);
      }
      g.x = x;
      g.y = y;
      g.z = z;
      g.grounded = !!s.grounded;
      gait.set(id, g);
    }
    for (const id of gait.keys()) if (!views.has(id)) gait.delete(id);
    towerView?.update(now / 1000);
    world.update(dt, now / 1000);

    // Ring buffer for clips: every player's pose at 10 Hz.
    if (st().phase >= 1 && st().phase <= 4) {
      const poses = new Map<string, Pose>();
      for (const [id, q] of st().players) poses.set(id, { x: q.x, y: q.y, z: q.z, yaw: q.yaw, alive: q.alive, shear: q.shear });
      clipBuffer.push(now, poses);
    }

    // Camera: third person behind the player, or a slow orbit of the tower when dead / waiting.
    if (p && p.alive) {
      const x = predict.value(p as unknown as object, "x" as never);
      const y = predict.value(p as unknown as object, "y" as never);
      const z = predict.value(p as unknown as object, "z" as never);
      // Over the shoulder: 0.8 m to the right of the spine, so the crosshair reads against the
      // world. The target shifts with the camera so aim and look stay parallel.
      const rx = Math.cos(input.yaw) * 0.8;
      const rz = Math.sin(input.yaw) * 0.8;
      camTarget.set(x + rx, y + 1.5, z + rz);
      const dist = 5.5;
      const cy = Math.cos(input.pitch);
      camPos.set(x + rx + Math.sin(input.yaw) * dist * cy, y + 1.5 - Math.sin(input.pitch) * dist, z + rz - Math.cos(input.yaw) * dist * cy);
      // Never inside a slab: stay under the ceiling of this floor when the slab above is standing.
      if (tower && p.floor < ROOF) {
        const above = segmentAt(tower, camPos.x, camPos.z, p.floor + 1);
        if (above && above.kind !== "void" && !above.pregone && !gone.has(above.id)) camPos.y = Math.min(camPos.y, (p.floor + 1) * FLOOR_HEIGHT - 0.4);
      }
      camBase.lerp(camPos, Math.min(1, dt * 18));
      camera.position.copy(camBase);
      camera.lookAt(camTarget);
      camera.getWorldDirection(earDir);
      pulse.listen(camera.position.x, camera.position.y, camera.position.z, earDir.x, earDir.y, earDir.z);
      // FOV widens while the Line pulls (speed you can feel), eases back on release.
      const wantFov = p.anchored ? 82 : 70;
      if (Math.abs(camera.fov - wantFov) > 0.05) {
        camera.fov += (wantFov - camera.fov) * Math.min(1, dt * 6);
        camera.updateProjectionMatrix();
      }
      const shake = feel.offset(dt, now);
      camera.position.x += shake.x;
      camera.position.y += shake.y;
      camera.position.z += shake.z;
    } else if (deathCam && now < deathCam.until && st().players.get(deathCam.by)) {
      const k = st().players.get(deathCam.by)!;
      camTarget.set(k.x, k.y + 1.4, k.z);
      const a = now / 1800;
      camPos.set(k.x + Math.cos(a) * 4.5, k.y + 2.6, k.z + Math.sin(a) * 4.5);
      camBase.lerp(camPos, Math.min(1, dt * 6));
      camera.position.copy(camBase);
      camera.lookAt(camTarget);
    } else {
      deathCam = null;
      const a = now / 9000;
      camera.position.set(Math.cos(a) * 55, ROOF * FLOOR_HEIGHT + 20, Math.sin(a) * 55);
      camera.lookAt(0, (ROOF * FLOOR_HEIGHT) / 2, 0);
    }

    // Portal gameplay events on phase edges (drop begins → gameplayStart; results → gameplayStop).
    if (st().phase !== lastPhase) {
      if (st().phase === 1) portal.gameplayStart();
      else if (st().phase === 5) portal.gameplayStop();
      lastPhase = st().phase;
    }

    // HUD.
    {
      const t = st().t ?? 0;
      const phase = st().phase;
      const me = st().players.get(room.sessionId);
      const price = st().clearingPrice;
      const bag = me?.bagValue ?? 0;
      let to = 360;
      let line: string;
      let danger = false;
      if (phase === 0) {
        line = "FILLING THE TOWER";
      } else if (me && !me.alive) {
        to = 360;
        line = "YOU ARE A SHEAR · <kbd>1–8</kbd> VOTE WHAT FALLS";
      } else if (phase === 4) {
        line = me?.seat === 3 ? "YOU ARE OUT" : "THE ROOF GOES AT 6:00";
      } else if (phase === 3) {
        to = me && me.seat >= 1 ? 345 : 360;
        line = me && me.seat >= 1 ? `YOU HAVE A SEAT · REACH THE ROOF · ${key("G", "RB")}` : `NO SEAT · SURVIVE · SAFE POCKET KEEPS ${me?.safeValue ?? 0}`;
        danger = !(me && me.seat >= 1);
      } else if (t < 60) {
        to = 60;
        line = "DIVE FOR LOOT · FLOOR 1 FALLS";
      } else if (t < 240) {
        const k = Math.floor((t - 60) / 30);
        to = 90 + 30 * k;
        line = `FLOOR ${Math.min(8, k + 1)} IS FALLING · SEAT ${price} · YOU ${bag}`;
        danger = bag < price;
      } else {
        to = 300;
        line = `SEATS LOCK · SEAT ${price} · YOU ${bag}`;
        danger = bag < price;
      }
      hud.setClock(t, to, line, danger);
    }
    if (p) {
      const seg = tower ? segmentAt(tower, p.x, p.z, p.floor) : undefined;
      const c = nearestContainer();
      const mate = [...st().players.values()].find((q) => q.id !== p.id && q.squad && q.squad === p.squad);
      const nextMate = mate && !mate.bot ? mate.id : null;
      if (nextMate !== mateId) {
        mateId = nextMate;
        void voice.setMate(nextMate);
      }
      voice.update();
      const mic = voice.state === "live" ? ` <span style="color:${voice.level > 0.08 ? "#6fd08c" : "#888"}">●</span>${voice.muted ? " muted" : ""}` : voice.state === "connecting" ? " ○" : "";
      hud.setPlayer(
        `<div><b>${p.name}</b> ${p.alive ? "" : '<span class="dead">SHEAR</span>'}${mate ? ` · duo with <b>${mate.name}</b>${mate.alive ? "" : " (dead)"}${mic}` : ""}</div>` +
          `<div>HP ${Math.max(0, p.hp)}<div class="bar hp"><i style="width:${Math.max(0, p.hp)}%"></i></div></div>` +
          `<div>Floor ${p.floor + 1}/9 · ${seg ? seg.kind : "shaft"}${seg && st().segments[seg.id]?.status === 1 ? ' <span class="warn">CRACKING</span>' : ""}</div>` +
          `<div>Bag ${p.bagValue} (${p.bagCount}) · Safe ${p.safeValue} · Kills ${p.kills}${p.shear ? ` · Wrath ${p.wrath}` : ""}</div>` +
          `<div>${p.seat === 1 ? '<span class="warn">SEAT WON — climb, press G at the roof</span>' : p.seat === 2 ? `BOARDED pod ${p.pod} — <kbd>P</kbd> pulls the lever in the last 8 s` : p.seat === 3 ? "EXTRACTED" : p.seat === 4 ? "CHUTE" : p.seat === 5 ? '<span class="dead">PURGED</span>' : ""}</div>` +
          (c ? `<div class="warn"><kbd>E</kbd> open ${c.vault ? "VAULT" : "container"}</div>` : "") +
          (!input.locked && p.alive ? "<div>click to capture the mouse</div>" : ""),
      );
      const f = lowestActiveFloor();
      hud.setLadder(f, p.floor, st().t < 45);
      const votes = [...st().votes.entries()].map(([k, v]) => `seg ${Number(k) % SEGMENTS_PER_FLOOR + 1}: ${v}`).join(" · ");
      hud.setSide(
        `<div>Players ${st().players.size} · alive ${[...st().players.values()].filter((q) => q.alive).length}</div>` +
          `<div>Collapse front: ${f === undefined ? (st().t < 45 ? "holding" : "roof") : `floor ${f + 1}`}</div>` +
          `<div class="${p.alive && p.seat === 0 && p.bagValue < st().clearingPrice ? "warn" : ""}">SEAT PRICE ${st().clearingPrice} · YOU ${p.bagValue}${st().t >= AUCTION_CLOSE_SECONDS ? " · seats locked" : ` · locks at 5:00`}</div>` +
          `<div>Seats taken<div class="bar"><i style="width:${Math.round(st().pressure * 100)}%"></i></div></div>` +
          (votes ? `<div class="dead">Shear votes — ${votes}</div>` : ""),
      );
    }
    render();
  });
}

main().catch((err) => {
  console.error(err);
  document.body.insertAdjacentHTML("beforeend", `<pre style="position:fixed;left:12px;top:12px;color:#f66">${String(err)}</pre>`);
});
