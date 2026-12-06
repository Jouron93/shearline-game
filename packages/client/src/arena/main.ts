import * as THREE from "three/webgpu";
import { createRenderer } from "../render/backend.js";
import {
  pass, mrt, output, emissive, normalView, normalWorld, positionWorld, screenUV, float, vec2, vec3, texture, instanceColor,
  instanceIndex, step, mix, hash, uniform, saturation, mx_noise_float, rangeFogFactor, exponentialHeightFogFactor, normalMap, cameraPosition,
  color as tslColor, fog as tslFog, max as tslMax, abs, sign, min as tslMin,
} from "three/tsl";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
import { ao } from "three/addons/tsl/display/GTAONode.js";
import { film } from "three/addons/tsl/display/FilmNode.js";
import { Client, Predict, getStateCallbacks, type Room } from "@colyseus/sdk";
import {
  generateArena,
  stepArenaBody,
  createArenaBody,
  rayRoof,
  grappleTarget,
  aimVector,
  EYE_HEIGHT,
  ROUND_SECONDS,
  SHIELD_MAX,
  HEALTH_MAX,
  WIN_SCORE,
  STREET_Y,
  type Arena,
  type Body,
} from "@shearline/shared";
import { World } from "../render/world.js";
import { concreteTexture } from "../render/tower.js";
import { RaiderView } from "../render/raiders.js";
import { Rooftops } from "../render/rooftops.js";
import { PROP_SHADOW_LAYER } from "../render/prop-instances.js";
import { gltfLoader, registerRenderer, ktx2Loader } from "../render/loaders.js";
import { Pulse } from "../audio/pulse.js";
import { Feel } from "../feel.js";
import { SettingsPanel } from "../settings.js";
import { InputState } from "../input.js";
import { jolt, padConnected } from "../gamepad.js";
import { Diag } from "../diag.js";

/**
 * SKYHOOK client: first-person, the camera on the eyes with no smoothing, a viewmodel with
 * sway, bob and kick, the city world and post stack from SHEARLINE, and the same prediction
 * path (the shared `stepArenaBody` runs here and on the server). docs/SKYHOOK.md.
 */
interface PlayerS {
  id: string; name: string; bot: boolean; x: number; y: number; z: number; yaw: number; pitch: number; vx: number; vy: number; vz: number;
  grounded: boolean; anchored: boolean; anchorX: number; anchorY: number; anchorZ: number; lineCooldown: number;
  hp: number; shield: number; alive: boolean; score: number; kills: number; deaths: number; streak: number; respawnIn: number; shielded: boolean; roof: number;
}
interface StateS { seed: string; phase: number; t: number; players: Map<string, PlayerS>; hot: number; hotUntil: number; nextHot: number; leader: string; holder: string }
interface MoveI { moveX: number; moveZ: number; jump: boolean; yaw: number; pitch: number; fire: boolean; saw: boolean; line: boolean }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRoom = Room<any, any>;

const SERVER = (import.meta.env.VITE_SERVER_URL as string | undefined) ?? `ws://${location.hostname}:2567`;

async function main() {
  const form = document.getElementById("startForm") as HTMLFormElement;
  const nameInput = document.getElementById("name") as HTMLInputElement;
  const params = new URLSearchParams(location.search);
  nameInput.value = params.get("name") ?? "";
  const name = await new Promise<string>((resolve) => {
    if (params.get("auto") === "1") resolve(nameInput.value || `Raider ${Math.floor(Math.random() * 900 + 100)}`);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      resolve(nameInput.value.trim() || "Raider");
    });
  });
  document.getElementById("start")!.remove();

  const pulse = new Pulse();
  const feel = new Feel();
  const prefersStill = feel.reduced;
  const settings = new SettingsPanel("<kbd>Esc</kbd> closes · <kbd>WASD</kbd> move · <kbd>Space</kbd> jump · click fire · right mouse / <kbd>Q</kbd> hook · <kbd>Tab</kbd> scoreboard");
  pulse.resume();
  window.addEventListener("keydown", () => pulse.resume());
  window.addEventListener("pointerdown", () => pulse.resume());

  const captureMode = params.get("capture") === "1"; // review frames: no lock prompt, no intro
  const lowTier = (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches) || (navigator.hardwareConcurrency ?? 8) <= 4;
  // ?renderer=webgl2 forces WebGL2; software WebGPU adapters and WebGPU device loss fall back to it.
  const { renderer, backend, reason: backendReason } = await createRenderer({ antialias: true, preserveDrawingBuffer: captureMode } as ConstructorParameters<typeof THREE.WebGPURenderer>[0], (r) => {
    r.setPixelRatio(Math.min(window.devicePixelRatio, lowTier ? 1.5 : 2));
    r.setSize(window.innerWidth, window.innerHeight);
    r.shadowMap.enabled = true;
    document.body.prepend(r.domElement);
  });
  registerRenderer(renderer);
  const debug: Record<string, unknown> = { backend, backendReason, renderer, canvas: renderer.domElement };
  // Exposed for review captures (CAP_EVAL in tools/e2e/capture-gpu.mjs).
  const expose = (k: string, v: unknown) => (debug[k] = v);
  // The emissive MRT channel exists only under the WebGPU post stack; a material-level mrtNode
  // without it leaves the WebGL2 draw buffers with missing shader outputs.
  const usePost = backend === "webgpu" && params.get("bloom") !== "0";
  (window as unknown as { __skyhook: Record<string, unknown> }).__skyhook = debug;
  // AgX keeps neon hues (ACES pushes saturated blue to purple and cannot show saturated cyan)
  // and rolls hot colours to a white core instead of clipping.
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.3;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0a0c14);
  // Layered fog: range fog gives the far ring three silhouette layers, height fog dissolves the
  // street into lit haze (99% at -20 m, 12% at roof height). Assigned directly, never inside Fn.
  {
    const fogCol = mix(tslColor(0x3a2418), tslColor(0x14203a), positionWorld.y.add(4).div(40).saturate());
    scene.fogNode = tslFog(fogCol, tslMax(rangeFogFactor(60, 340), (exponentialHeightFogFactor(uniform(0.0025), uniform(2)) as unknown as ReturnType<typeof float>)));
  }
  const world = new World(lowTier);
  world.group.position.y = -30; // the skyline sits below the rooftops; the street is far down
  scene.add(world.group);
  {
    const dome = new THREE.SphereGeometry(380, 32, 16);
    const pos = dome.getAttribute("position") as THREE.BufferAttribute;
    const colours = new Float32Array(pos.count * 3);
    const top = new THREE.Color(0x03040c);
    const horizon = new THREE.Color(0x14203a); // navy; must equal the upper fog colour
    const below = new THREE.Color(0x0c1020);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const h = pos.getY(i) / 380;
      if (h >= 0) c.lerpColors(horizon, top, Math.pow(h, 0.45));
      else c.lerpColors(horizon, below, Math.pow(-h, 1.2));
      if (h > -0.02 && h < 0.08) c.lerp(new THREE.Color(0x5a3a24), 0.45 * (1 - Math.abs(h - 0.03) / 0.05)); // sodium light pollution, not sunset
      colours[i * 3] = c.r;
      colours[i * 3 + 1] = c.g;
      colours[i * 3 + 2] = c.b;
    }
    dome.setAttribute("color", new THREE.BufferAttribute(colours, 3));
    const sky = new THREE.Mesh(dome, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    sky.name = "sky-dome";
    sky.renderOrder = -1;
    scene.add(sky);
  }
  const camera = new THREE.PerspectiveCamera(settings.value.fov, window.innerWidth / window.innerHeight, 0.05, 460);
  // Night rig: a cool moon key aligned with the moon sprite, a cyan rim, and sodium uplight from
  // the street in the hemisphere ground. Practicals (lamps, neon) carry the warmth and colour.
  const sun = new THREE.DirectionalLight(0x8fa8ff, 2.2);
  sun.position.set(-50, 70, -80);
  sun.castShadow = true;
  sun.shadow.mapSize.set(lowTier ? 1024 : 2048, lowTier ? 1024 : 2048);
  sun.shadow.camera.left = -45; sun.shadow.camera.right = 45; sun.shadow.camera.top = 45; sun.shadow.camera.bottom = -45; // follows the player (see the frame loop)
  sun.shadow.camera.far = 300;
  sun.shadow.camera.updateProjectionMatrix(); // without this the box stays at the default ±5 m and nothing casts
  sun.shadow.camera.layers.enable(PROP_SHADOW_LAYER); // the rooftop props cast from their own shadow-only copies (render/prop-instances.ts)
  sun.shadow.bias = -0.0001;
  sun.shadow.normalBias = 0.25; // a 4 cm texel at a 35° moon needs this much, or every roof top self-shadows
  sun.shadow.radius = 4;

  const rim = new THREE.DirectionalLight(0x3fd8ff, 0.6);
  rim.position.set(50, 30, -60);
  scene.add(sun, sun.target, rim, new THREE.HemisphereLight(0x1b2340, 0xff9933, 0.35));
  expose("sun", sun);
  expose("scene", scene);
  expose("THREE", THREE);
  // A tiny neon-city environment baked once: puddles, metal trim and the rifle reflect the palette.
  {
    const env = new THREE.Scene();
    env.add(new THREE.Mesh(new THREE.SphereGeometry(60, 16, 8), new THREE.MeshBasicMaterial({ color: 0x14203a, side: THREE.BackSide })));
    const ring: [number, number, number][] = [[0x00f0ff, 0, 1], [0xff9933, 60, 0.6], [0xff2bd6, 120, 1], [0x00f0ff, 180, 1], [0xff9933, 240, 0.6], [0xff2bd6, 300, 1]];
    for (const [hex, deg, k] of ring) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(8, 1.4, 0.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(4 * k) }));
      const a = (deg * Math.PI) / 180;
      m.position.set(Math.cos(a) * 30, 1.5, Math.sin(a) * 30);
      m.lookAt(0, 1.5, 0);
      env.add(m);
    }
    const moonEnv = new THREE.Mesh(new THREE.SphereGeometry(3, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x8fa8ff).multiplyScalar(6) }));
    moonEnv.position.set(-30, 25, -45);
    env.add(moonEnv);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(env, 0.04).texture;
    scene.environmentIntensity = 0.35;
    pmrem.dispose();
  }
  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // ---- the rooftops ---------------------------------------------------------------------
  let arena: Arena | undefined;
  let roofs: THREE.InstancedMesh | undefined;
  let rooftops: Rooftops | undefined;
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 120, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0xff6a2a, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  beacon.visible = false;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.95, 1, 64), new THREE.MeshBasicMaterial({ color: 0xff8a3a, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2;
  ring.visible = false;
  const nextRing = ring.clone();
  (nextRing.material as THREE.MeshBasicMaterial) = new THREE.MeshBasicMaterial({ color: 0xe8e6df, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  scene.add(beacon, ring, nextRing);
  const concrete = concreteTexture();
  const texLoader = new THREE.TextureLoader();
  // Colour and roughness ship as KTX2 (ETC1S); the normal map stays JPEG (see tools/assets).
  // KTX2Loader has no synchronous texture handle, so the three roof maps are awaited together.
  const roofTex = async (file: string, srgb: boolean): Promise<THREE.Texture> => {
    const url = `/textures/roof/${file}`;
    const t: THREE.Texture = file.endsWith(".ktx2") ? await ktx2Loader().loadAsync(url) : texLoader.load(url);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    return t;
  };
  const [gravelDiff, gravelNor, gravelRough] = await Promise.all([
    roofTex("tarred_gravel_diff_1k.ktx2", true),
    roofTex("tarred_gravel_nor_gl_1k.jpg", false),
    roofTex("tarred_gravel_rough_1k.ktx2", false),
  ]);
  // Triplanar concrete in world space: one instanced box per building, and the texture tiles at
  // 1 m on tops and walls alike instead of stretching one tile over a 50 m face.
  const roofMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0.08 });
  {
    const s = float(0.11);
    const n = normalWorld.abs();
    const w = n.div(n.x.add(n.y).add(n.z));
    const tx = texture(concrete, positionWorld.yz.mul(s));
    const ty = texture(concrete, positionWorld.xz.mul(s));
    const tz = texture(concrete, positionWorld.xy.mul(s));
    const concreteCol = tx.mul(w.x).add(ty.mul(w.y)).add(tz.mul(w.z));
    const top = step(0.9, normalWorld.y);
    const wall = step(n.y, 0.5);
    // Lit facades: a window grid on every wall (2.8 m bays, 3.4 m storeys), 22% of the cells lit
    // warm or cool per building, the rest dark glass. The walls are most of the frame.
    const sx = step(n.z, n.x); // the face runs along z when x is the dominant normal
    const along = positionWorld.z.mul(sx).add(positionWorld.x.mul(sx.oneMinus()));
    const g = vec2(along.div(2.8), positionWorld.y.div(3.4));
    const f = g.fract();
    const cell = g.floor().add(vec2(512, 64)); // keep the hash seed positive below the street
    const box = step(0.18, f.x).mul(step(f.x, 0.82)).mul(step(0.28, f.y)).mul(step(f.y, 0.78)).mul(wall);
    // The pane sits inside a frame: the frame is dark painted metal, the pane is glass or a lit room.
    const pane = step(0.23, f.x).mul(step(f.x, 0.77)).mul(step(0.33, f.y)).mul(step(f.y, 0.73)).mul(wall);
    const frame = box.sub(pane);
    const inst = instanceIndex.toFloat();
    const h = hash(cell.x.mul(73).add(cell.y.mul(157)).add(inst.mul(911)));
    const warm = step(0.82, hash(cell.y.add(inst)));
    const tint = mix(tslColor(0xffb067), tslColor(0x9cc8ff), warm);
    const density = hash(inst.mul(3.7).add(11)).mul(0.16).add(0.7); // some buildings are busier than others
    const lit = pane.mul(step(density, h));
    // Wet tops: puddles darken and go glossy so the lamps and neon streak across them.
    const puddle = mx_noise_float(positionWorld.xz.mul(0.9)).smoothstep(0.2, 0.42).mul(top); // 3-5 m puddles, not one lake per roof
    const topUv = positionWorld.xz.mul(0.3);
    const topCol = texture(gravelDiff, topUv).rgb.mul(instanceColor.mul(0.5).add(0.5)).mul(2.8);
    const topRough = texture(gravelRough, topUv).r.mul(0.7).add(0.3);
    const body = mix(concreteCol.mul(instanceColor).mul(0.55), topCol, top).mul(puddle.mul(0.25).oneMinus());
    roofMat.colorNode = mix(mix(body, tslColor(0x1a1c22), frame), tslColor(0x07090f), pane);
    roofMat.normalNode = mix(normalView, normalMap(texture(gravelNor, topUv), vec2(0.9, 0.9)) as unknown as ReturnType<typeof vec3>, top);
    {
      // View direction in the facade's frame: u along the wall, v up, w into the wall.
      const faceSign = sign(normalWorld.x.mul(sx).add(normalWorld.z.mul(sx.oneMinus())));
      // Camera -> surface in WORLD space, the same frame as the facade axes; the view-space
      // direction sheared every room as the camera yawed.
      const vd = positionWorld.sub(cameraPosition).normalize();
      const du = vd.z.mul(sx).add(vd.x.mul(sx.oneMinus()));
      const dv = vd.y;
      const dw = abs(vd.x.mul(sx).add(vd.z.mul(sx.oneMinus()))).max(0.15);
      // Room: 1 unit wide and high (the cell), 0.8 deep. Ray from the pane point into the room.
      const pu = f.x.sub(0.5).mul(2);
      const pv = f.y.sub(0.5).mul(2);
      const tBack = float(0.8).div(dw);
      const tU = (float(1).sub(pu.mul(sign(du)))).div(abs(du).max(0.02));
      const tV = (float(1).sub(pv.mul(sign(dv)))).div(abs(dv).max(0.02));
      const tHit = tslMin(tBack, tslMin(tU, tV));
      const hitBack = step(tHit, tBack.add(0.001)).mul(step(tBack.sub(0.001), tHit));
      const hitSide = step(tHit, tU.add(0.001)).mul(step(tU.sub(0.001), tHit)).mul(hitBack.oneMinus());
      const hitFloor = hitBack.oneMinus().mul(hitSide.oneMinus()).mul(step(dv, 0)); // looking down hits the floor
      const depthShade = float(1).sub(tHit.div(tBack).mul(0.35));
      const roomTint = tint.mul(0.9).add(0.1);
      const wallCol = roomTint.mul(0.55).mul(depthShade);
      const sideCol = roomTint.mul(0.35).mul(depthShade);
      const floorCol = roomTint.mul(0.22);
      const ceilCol = roomTint.mul(0.75);
      const roomCol = wallCol.mul(hitBack).add(sideCol.mul(hitSide)).add(mix(ceilCol, floorCol, hitFloor).mul(hitBack.oneMinus().mul(hitSide.oneMinus())));
      const litRoom = roomCol.mul(lit).mul(h.mul(0.5).add(0.6));
      const darkRoom = roomCol.mul(0.08).mul(pane).mul(lit.oneMinus());
      roofMat.emissiveNode = litRoom.add(darkRoom).mul(faceSign.abs().max(0.5));
    }
    roofMat.roughnessNode = mix(mix(mix(float(0.85), float(0.5), frame), float(0.15), pane), mix(topRough, float(0.06), puddle), top);
  }
  const colour = new THREE.Color();
  const m4 = new THREE.Matrix4();
  const buildArena = (seed: string) => {
    arena = generateArena(seed);
    if (roofs) scene.remove(roofs);
    if (rooftops) rooftops.dispose(scene);
    roofs = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), roofMat, arena.roofs.length);
    roofs.name = "roofs";
    roofs.castShadow = true;
    roofs.receiveShadow = true;
    for (const r of arena.roofs) {
      const bottom = STREET_Y - 24;
      m4.makeScale(r.hw * 2, r.h - bottom, r.hd * 2);
      m4.setPosition(r.x, (r.h + bottom) / 2, r.z);
      roofs.setMatrixAt(r.id, m4);
      roofs.setColorAt(r.id, Rooftops.tint(arena, r.id, colour));
    }
    roofs.instanceMatrix.needsUpdate = true;
    scene.add(roofs);
    rooftops = new Rooftops(arena, roofMat, lowTier, usePost);
    scene.add(rooftops.group);
    debug.arena = arena;
  };
  const tintHot = (hot: number, next: number) => {
    if (!arena || !roofs) return;
    for (const r of arena.roofs) roofs.setColorAt(r.id, Rooftops.tint(arena, r.id, colour));
    const h = arena.roofs[hot];
    if (h) {
      roofs.setColorAt(h.id, colour.setHex(0xc45a2a));
      beacon.position.set(h.x, h.h + 60, h.z);
      beacon.visible = true;
      ring.position.set(h.x, h.h + 0.05, h.z);
      ring.scale.setScalar(Math.min(h.hw, h.hd) * 0.9);
      ring.visible = true;
    } else {
      beacon.visible = false;
      ring.visible = false;
    }
    const n = arena.roofs[next];
    if (n) {
      nextRing.position.set(n.x, n.h + 0.05, n.z);
      nextRing.scale.setScalar(Math.min(n.hw, n.hd) * 0.9);
      nextRing.visible = true;
    } else nextRing.visible = false;
    if (roofs.instanceColor) roofs.instanceColor.needsUpdate = true;
  };

  // ---- the viewmodel ---------------------------------------------------------------------
  const vm = new THREE.Group();
  const vmSockets = { muzzle: new THREE.Vector3(0, 0.016, -0.94), hook: new THREE.Vector3(0, -0.062, -0.62) };
  const vmPlaceholder = new THREE.Group();
  vm.add(vmPlaceholder);
  gltfLoader().load("/models/viewmodel/rifle2.glb", (gltf) => {
    const rifle = gltf.scene;
    rifle.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = false;
        m.receiveShadow = false;
        m.frustumCulled = false;
        const mat = m.material as THREE.MeshStandardMaterial;
        if (mat.emissive && mat.emissiveIntensity > 1) mat.emissiveIntensity = 1.2; // bloom threshold keeps the glow at the strip
      }
    });
    const muzzle = rifle.getObjectByName("Muzzle");
    const hook = rifle.getObjectByName("HookSocket");
    if (muzzle) vmSockets.muzzle.copy(muzzle.position);
    if (hook) vmSockets.hook.copy(hook.position);
    vm.remove(vmPlaceholder);
    vm.add(rifle);
    vm.position.set(0.17, -0.19, -0.32);
    vm.scale.setScalar(1);
    vm.rotation.set(0, -0.03, 0);
    flash.position.copy(vmSockets.muzzle);
  }, undefined, (err) => console.warn("viewmodel", err));
  {
    const trim = new THREE.MeshStandardMaterial({ color: 0x14161c, roughness: 0.35, metalness: 0.75 });
    const suit = new THREE.MeshStandardMaterial({ color: 0x3fb0ff, roughness: 0.7, metalness: 0.1 });
    const glow = new THREE.MeshStandardMaterial({ color: 0xff9a3a, emissive: 0xff9a3a, emissiveIntensity: 0.7 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.14, 0.62), trim);
    body.position.set(0, 0, -0.1);
    const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.5), trim);
    barrel.position.set(0, 0.03, -0.62);
    const sight = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.05, 0.12), trim);
    sight.position.set(0, 0.1, -0.15);
    const cell = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.06, 0.16), glow);
    cell.position.set(0.05, 0.0, 0.02);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.18, 0.1), trim);
    grip.position.set(0, -0.14, 0.08);
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.12, 0.14), suit);
    hand.position.set(0, -0.14, 0.1);
    const fore = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.34), suit);
    fore.position.set(0.02, -0.22, 0.32);
    vmPlaceholder.add(body, barrel, sight, cell, grip, hand, fore);
    vm.position.set(0.3, -0.26, -0.5);
    vm.scale.setScalar(0.62);
    vm.rotation.set(0, -0.05, 0);
    vm.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = false;
    });
    camera.add(vm);
    scene.add(camera);
  }
  const flash = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xffd9a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
  flash.scale.setScalar(0.5);
  flash.position.set(0, 0.03, -0.95);
  vm.add(flash);
  let flashUntil = 0;
  const flashMuzzle = () => {
    flash.material.opacity = 1;
    flash.material.rotation = Math.random() * Math.PI;
    flashUntil = performance.now() + 45;
  };
  const vmBase = vm.position.clone();
  let kick = 0;
  let swayX = 0;
  let swayY = 0;
  let bobT = 0;
  let landDip = 0;
  const muzzle = new THREE.Vector3();

  // ---- tracers and the rope ----------------------------------------------------------------
  const glowLine = () => {
    const m = new THREE.LineBasicNodeMaterial({ transparent: true, opacity: 0.9 });
    m.colorNode = tslColor(0xffd36b).mul(3);
    if (usePost) m.mrtNode = mrt({ emissive: tslColor(0xffd36b).mul(3) });
    return m;
  };
  const tracerMat = glowLine();
  const tracers: { line: THREE.Line; until: number }[] = [];
  const tracer = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
    const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(ax, ay, az), new THREE.Vector3(bx, by, bz)]);
    const line = new THREE.Line(geo, tracerMat.clone());
    line.frustumCulled = false;
    scene.add(line);
    tracers.push({ line, until: performance.now() + 70 });
  };
  const rope = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), glowLine());
  rope.frustumCulled = false;
  rope.visible = false;
  scene.add(rope);
  // Other raiders' ropes, one line each, from the chest to the hook.
  const ropes = new Map<string, THREE.Line>();
  const ropeFor = (id: string, s: PlayerS, x: number, y: number, z: number) => {
    let line = ropes.get(id);
    if (!(s.alive && s.anchored)) {
      if (line) line.visible = false;
      return;
    }
    if (!line) {
      line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), glowLine());
      line.frustumCulled = false;
      scene.add(line);
      ropes.set(id, line);
    }
    const pos = line.geometry.getAttribute("position") as THREE.BufferAttribute;
    pos.setXYZ(0, x, y + 1.3, z);
    pos.setXYZ(1, s.anchorX, s.anchorY, s.anchorZ);
    pos.needsUpdate = true;
    line.visible = true;
  };

  // ---- post ------------------------------------------------------------------------------
  let post: THREE.RenderPipeline | null = null;
  if (usePost) {
    post = new THREE.RenderPipeline(renderer);
    const scenePass = pass(scene, camera);
    scenePass.setMRT(mrt({ output, emissive, normal: normalView }));
    const col = scenePass.getTextureNode("output");
    const em = scenePass.getTextureNode("emissive");
    const aoPass = ao(scenePass.getTextureNode("depth"), scenePass.getTextureNode("normal"), camera);
    aoPass.radius.value = 0.8;
    aoPass.scale.value = 1.4;
    aoPass.resolutionScale = lowTier ? 0.5 : 0.75;
    const aoR = aoPass.getTextureNode().sample(screenUV).r;
    // AO darkens lit surfaces only; neon, windows, tracers keep their light and feed the bloom.
    const base = col.sub(em).mul(float(0.6).mix(float(1), aoR)).add(em);
    const lit = base.add(bloom(em, 0.22, 0.1, 1.0)); // only the hot cores glow: neon strips, lamp heads, tracers
    // AgX is flat, so grade before output: more saturation, cool shadows.
    const graded = saturation(lit, 1.12).mul(vec3(0.96, 0.98, 1.04));
    const d = screenUV.sub(0.5).length();
    const vignette = d.pow(2.2).oneMinus().clamp(0.6, 1);
    post.outputNode = film(graded.mul(vec3(vignette)), float(0.04));
  }
  const render = () => (post ? post.render() : renderer.render(scene, camera));
  debug.render = render;

  // ---- HUD -----------------------------------------------------------------------------
  const $id = (id: string) => document.getElementById(id)!;
  const timerEl = $id("timer");
  const hotEl = $id("hot");
  const myScoreEl = $id("myScore");
  const leaderEl = $id("leader");
  const barsEl = $id("bars");
  const feedEl = $id("feed");
  const markerEl = $id("marker");
  const markerText = $id("markerText");
  const streakEl = $id("streak");
  const flashEl = $id("flash");
  const hintEl = $id("hint");
  const boardEl = $id("board");
  const centerEl = $id("center");
  const crosshair = $id("crosshair");
  const feedLines: string[] = [];
  const log = (html: string, cls = "") => {
    feedLines.push(`<div class="${cls}">${html}</div>`);
    if (feedLines.length > 7) feedLines.shift();
    feedEl.innerHTML = feedLines.join("");
  };
  const showCenter = (html: string | null) => {
    centerEl.style.display = html ? "block" : "none";
    if (html) centerEl.innerHTML = html;
  };
  let streakTimer: ReturnType<typeof setTimeout> | null = null;
  const banner = (text: string) => {
    streakEl.textContent = text;
    streakEl.classList.add("on");
    if (streakTimer) clearTimeout(streakTimer);
    streakTimer = setTimeout(() => streakEl.classList.remove("on"), 1800);
  };

  // ---- join ----------------------------------------------------------------------------
  const client = new Client(SERVER);
  let room: AnyRoom;
  try {
    room = (await client.joinOrCreate("arena", { name, seed: params.get("seed") ?? undefined })) as AnyRoom;
  } catch (err) {
    showCenter(`<h2>NO SERVER</h2><p>${(err as Error).message}</p>`);
    return;
  }
  debug.room = room;
  const $ = getStateCallbacks(room);
  const st = () => room.state as StateS;
  const gpuString = (): string => {
    try {
      const b = renderer.backend as { device?: { adapterInfo?: { description?: string; vendor?: string; architecture?: string } }; gl?: WebGL2RenderingContext };
      if (b.device?.adapterInfo) return [b.device.adapterInfo.vendor, b.device.adapterInfo.architecture, b.device.adapterInfo.description].filter(Boolean).join(" ");
      const gl = b.gl ?? (renderer.domElement.getContext("webgl2") as WebGL2RenderingContext | null);
      const ext = gl?.getExtension("WEBGL_debug_renderer_info");
      return ext && gl ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "unavailable";
    } catch {
      return "unavailable";
    }
  };
  const diag = new Diag(() => ({ backend, seed: st().seed, players: st().players?.size ?? 0, viewport: [innerWidth, innerHeight], pixelRatio: renderer.getPixelRatio(), gpu: gpuString(), userAgent: navigator.userAgent }), params.get("diag") === "1");
  debug.diag = diag;
  room.onMessage("pong", (t: number) => diag.rttMs.add(performance.now() - t));
  setInterval(() => room.send("ping", performance.now()), 1000);
  room.onStateChange(() => diag.snapshot(performance.now()));
  const lowhpEl = $id("lowhp");
  const hurtEl = $id("hurt");
  let hurtFrom: { x: number; z: number; until: number } | null = null;
  room.onMessage("hurt", (m: { by: string; amount: number; x: number; z: number }) => {
    hurtFrom = { x: m.x, z: m.z, until: performance.now() + 1500 };
  });
  // Swallow browser shortcuts while playing: Ctrl+W must not end a match (fullscreen only).
  const keyLock = () => {
    const kb = (navigator as unknown as { keyboard?: { lock?: (keys: string[]) => Promise<void> } }).keyboard;
    void kb?.lock?.(["KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE", "KeyF", "KeyR", "Tab", "Space"]).catch(() => {});
  };
  window.addEventListener("beforeunload", (e) => {
    if (st().phase === 1 && input.locked) e.preventDefault();
  });
  const input = new InputState(renderer.domElement);
  const key = (kb: string, pad: string) => (input.pad ? `<kbd>${pad}</kbd>` : `<kbd>${kb}</kbd>`);
  const lockEl = $id("lock");
  const hookEl = $id("hook");
  lockEl.addEventListener("click", () => {
    showCenter(null);
    introUntil = 0;
    if (settings.value.fullscreen && !document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.().then(keyLock).catch(() => {});
    }
    void renderer.domElement.requestPointerLock();
  });
  settings.onChange((s) => {
    pulse.setVolumes(s.master, s.pulse, s.sfx);
    input.sensitivity = s.sensitivity;
    input.invertY = s.invertY;
    camera.fov = s.fov;
    camera.updateProjectionMatrix();
    feel.reduced = prefersStill || !s.shake;
    document.documentElement.style.setProperty("--hud-scale", String(s.hudScale));
  });
  let introUntil = captureMode ? 0 : performance.now() + 9000;
  if (!input.touch) lockEl.hidden = captureMode;
  if (!captureMode) showCenter(`<div class="intro"><h2>HOOK. HOLD. HUNT.</h2>
    <div class="step"><b>1</b><span><b>HOOK</b> any building: press ${key("right mouse", "LT")} when the ring shows and the rope takes you to its roof. Jump or press again to let go.</span></div>
    <div class="step"><b>2</b><span><b>HOLD</b> the <span style="color:#ff6a2a">HOT ROOF</span> alone for a point a second. It moves every 45 s; the marker shows the next one.</span></div>
    <div class="step"><b>3</b><span><b>HUNT</b>: shields drop first, then health. A kill is 3 points, 5 on the hot roof. Death costs four seconds. First to ${WIN_SCORE}.</span></div>
    <p class="fine">Move to begin.</p></div>`);

  const predict = Predict.get(room);
  const move = room.input<MoveI>({ mode: "reliable" });
  const views = new Map<string, RaiderView>();
  expose("views", views); // probes read RaiderView.opaque
  let myBody: Body | undefined;
  let lastHp = HEALTH_MAX;
  let lastShield = SHIELD_MAX;
  let wasGrounded = true;
  let wasAlive = true;
  buildArena(st().seed ?? params.get("seed") ?? "sky");
  $(room.state).listen("seed", (seed) => {
    if (seed) buildArena(seed);
  });
  $(room.state).listen("hot", (hot) => tintHot(hot, st().nextHot ?? -1));
  $(room.state).listen("nextHot", (next) => tintHot(st().hot ?? 255, next));

  $(room.state).players!.onAdd((p, id) => {
    const self = id === room.sessionId;
    if (!self) {
      const view = new RaiderView(p.name);
      views.set(id, view);
      scene.add(view.group);
    } else {
      myBody = createArenaBody(p.x, p.y, p.z);
      predict.reconciler<PlayerS, MoveI>(p as PlayerS, {
        input: move,
        fields: ["x", "y", "z", "vx", "vy", "vz", "grounded", "roof", "anchored", "anchorX", "anchorY", "anchorZ", "lineCooldown"],
        step: (ctx, s, cmd) => {
          if (!arena || !myBody) return;
          const b = myBody;
          b.x = s.x; b.y = s.y; b.z = s.z; b.vx = s.vx ?? 0; b.vy = s.vy ?? 0; b.vz = s.vz ?? 0;
          b.grounded = s.grounded ?? true; b.floor = s.roof ?? 0;
          b.anchored = s.anchored ?? false; b.anchorX = s.anchorX ?? 0; b.anchorY = s.anchorY ?? 0; b.anchorZ = s.anchorZ ?? 0; b.lineCooldown = s.lineCooldown ?? 0;
          stepArenaBody(arena, b, { moveX: cmd.moveX, moveZ: cmd.moveZ, jump: cmd.jump, yaw: cmd.yaw, pitch: cmd.pitch, line: cmd.line }, ctx.dt);
          s.x = b.x; s.y = b.y; s.z = b.z; s.vx = b.vx; s.vy = b.vy; s.vz = b.vz; s.grounded = b.grounded; s.roof = b.grounded ? b.floor : 255;
          s.anchored = b.anchored; s.anchorX = b.anchorX; s.anchorY = b.anchorY; s.anchorZ = b.anchorZ; s.lineCooldown = b.lineCooldown;
        },
      });
    }
  });
  $(room.state).players!.onRemove((_p, id) => {
    const v = views.get(id);
    if (v) v.dispose(scene);
    views.delete(id);
    const line = ropes.get(id);
    if (line) scene.remove(line);
    ropes.delete(id);
  });
  predict.attachAll("players", { mode: "lerp", delay: 100, fields: ["x", "y", "z", "yaw"] });

  // ---- messages --------------------------------------------------------------------------
  let markerTimer: ReturnType<typeof setTimeout> | null = null;
  room.onMessage("hit", (m: { victim: string; amount: number; head: boolean; hp: number; shield: number }) => {
    pulse.hit();
    if (m.shield > 0) {
      views.get(m.victim)?.shieldHit();
      pulse.shieldHit();
    }
    jolt(0.18, 60);
    crosshair.classList.remove("hit", "head");
    void crosshair.offsetWidth;
    crosshair.classList.add(m.head ? "head" : "hit");
    if (markerTimer) clearTimeout(markerTimer);
    markerTimer = setTimeout(() => crosshair.classList.remove("hit", "head"), 220);
    const n = document.createElement("div");
    n.className = "dmg" + (m.head ? " head" : "");
    n.textContent = String(Math.round(m.amount));
    n.style.left = `calc(50% + ${(Math.random() - 0.5) * 60}px)`;
    $id("hud").appendChild(n);
    setTimeout(() => n.remove(), 700);
  });
  room.onMessage("kill", (m: { victim: string; by: string; hot: boolean; streak: number }) => {
    const v = st().players.get(m.victim)?.name ?? "someone";
    const k = m.by === "street" ? "the street" : (st().players.get(m.by)?.name ?? "someone");
    if (m.by === room.sessionId) {
      feel.hitstop(80);
      feel.add(0.25);
      jolt(0.5, 110);
      pulse.kill();
      banner(m.hot ? "+5 HOT ROOF KILL" : m.streak >= 3 ? `+3 · STREAK ${m.streak}` : "+3 KILL");
      if (m.streak === 3) log("<b>OVERSHIELD</b> — three without dying.", "me");
    }
    if (m.victim === room.sessionId) {
      pulse.death();
      deathCam = { by: m.by, at: performance.now(), x: 0, y: 0, z: 0 };
      const meP = st().players.get(room.sessionId);
      const trail = (trails.get(m.by) ?? []).filter((s) => s.t > performance.now() - KILLCAM_BACK_MS);
      killCam = m.by !== "street" && meP && trail.length > 2 ? { by: m.by, start: performance.now(), trail, vx: meP.x, vy: meP.y, vz: meP.z } : null;
    }
    log(`${k} → ${v}${m.hot ? ' <span class="hot">on the hot roof</span>' : ""}`, m.victim === room.sessionId ? "dead" : m.by === room.sessionId ? "me" : "");
  });
  room.onMessage("shot", (m: { by: string; x: number; y: number; z: number; dx: number; dy: number; dz: number; d: number }) => {
    tracer(m.x, m.y - 0.15, m.z, m.x + m.dx * m.d, m.y - 0.15 + m.dy * m.d, m.z + m.dz * m.d);
    pulse.shot([m.x, m.y, m.z]);
  });
  room.onMessage("shieldbreak", () => {
    pulse.hurt();
    feel.flash();
  });
  room.onMessage("hot", (m: { roof: number }) => {
    pulse.auction();
    log(`<span class="hot">HOT ROOF</span> moved to ${m.roof + 1}.`, "hot");
  });
  room.onMessage("respawn", () => {
    pulse.chime(100);
    showCenter(null);
  });
  room.onMessage("start", () => log("The skyline is live. First to 150.", "hot"));
  room.onMessage("results", (m: { board: { id: string; name: string; score: number; kills: number; deaths: number; bot: boolean }[] }) => {
    const rows = m.board.map((b, i) => `<tr class="${b.id === room.sessionId ? "me" : ""}"><td>${i + 1}</td><td>${b.name}</td><td>${b.score}</td><td>${b.kills}/${b.deaths}</td></tr>`).join("");
    const winner = m.board[0];
    showCenter(`<h2>${winner?.id === room.sessionId ? "YOU WIN" : (winner?.name ?? "") + " WINS"}</h2><table><tr><th></th><th>raider</th><th>score</th><th>k/d</th></tr>${rows}</table><p>Next skyline in 15 s.</p>`);
  });
  room.onMessage("arena", () => {
    showCenter(null);
    feedLines.length = 0;
    feedEl.innerHTML = "";
  });
  room.onLeave(() => showCenter("<h2>DISCONNECTED</h2><p>Reload to drop back in.</p>"));

  // ---- per-step input --------------------------------------------------------------------
  const sfx = { shotAt: 0, anchored: false };
  /** Dead: the camera lifts out of the body and orbits it, watching the killer while they live. */
  let deathCam: { by: string; at: number; x: number; y: number; z: number } | null = null;
  /** The last four seconds of every other player's eyes, for the kill cam replay. */
  interface TrailSample { t: number; x: number; y: number; z: number; yaw: number }
  const trails = new Map<string, TrailSample[]>();
  /** Dead: the first 2.5 s replay the killer's last three seconds from their eyes, looking at us. */
  let killCam: { by: string; start: number; trail: TrailSample[]; vx: number; vy: number; vz: number } | null = null;
  const KILLCAM_MS = 2500;
  const KILLCAM_BACK_MS = 3000;
  // The rope is a toggle: one press fires it and it holds until you arrive; a second press or a
  // jump lets go. Holding also works. No one should fall because a finger slipped.
  let ropeHeld = false;
  let ropeWasDown = false;
  /** A press fires the rope for a third of a second; after that only a live rope keeps `line` on. */
  let ropeFireUntil = 0;
  let recoil = 0;
  let kickReturn = 0;
  const stage = () => {
    const mv = input.move();
    const d = move.data;
    d.moveX = mv.x;
    d.moveZ = mv.z;
    d.jump = input.keys.has("Space");
    d.yaw = input.yaw;
    d.pitch = input.pitch;
    d.fire = input.firing;
    d.saw = false;
    const ropeDown = input.lining || input.keys.has("KeyQ");
    const meNow = st().players?.get(room.sessionId);
    const nowS = performance.now() / 1000;
    if (ropeDown && !ropeWasDown) {
      if (meNow?.anchored) ropeHeld = false; // a press on a live rope lets go
      else ropeFireUntil = nowS + 0.3; // otherwise it is a throw, not a standing order
    }
    if (meNow?.anchored && nowS < ropeFireUntil + 0.5) ropeHeld = true; // the throw bit: ride it
    if (!meNow?.anchored && nowS > ropeFireUntil) ropeHeld = false; // nothing bit, or we arrived
    if (d.jump && meNow?.anchored) ropeHeld = false;
    ropeWasDown = ropeDown;
    d.line = ropeDown || nowS < ropeFireUntil || (ropeHeld && !!meNow?.anchored);
    const nowMs = performance.now();
    if (d.fire && nowMs - sfx.shotAt >= 300 && st().players.get(room.sessionId)?.alive) {
      sfx.shotAt = nowMs;
      pulse.shot();
      kick = 1;
      recoil = 1;
      input.pitch += 0.02;
      kickReturn += 0.016; // 80% of the kick comes back over 0.18 s
      feel.add(0.06);
      flashMuzzle();
      // Local tracer along the aim to the first wall, so the shot reads before the server answers.
      if (arena && myBody) {
        const a = aimVector(input.yaw, input.pitch);
        const wall = rayRoof(arena, myBody.x, myBody.y + EYE_HEIGHT, myBody.z, a.x, a.y, a.z, 45);
        const dist = wall ? wall.distance : 45;
        vm.localToWorld(muzzle.set(0, 0.03, -0.9));
        tracer(muzzle.x, muzzle.y, muzzle.z, myBody.x + a.x * dist, myBody.y + EYE_HEIGHT + a.y * dist, myBody.z + a.z * dist);
      }
    }
    move.send();
  };

  const timer = new THREE.Timer();
  const earDir = new THREE.Vector3();
  const eye = new THREE.Vector3();
  const look = new THREE.Vector3();
  const proj = new THREE.Vector3();
  let lastYaw = input.yaw;
  let lastPitch = input.pitch;
  let scoreboard = false;
  window.addEventListener("keydown", (e) => {
    if (e.code === "Tab") {
      e.preventDefault();
      scoreboard = true;
    }
  });
  window.addEventListener("keyup", (e) => {
    if (e.code === "Tab") scoreboard = false;
  });

  const lastEye = new THREE.Vector3();
  let lastEyeValid = false;
  renderer.setAnimationLoop(() => {
    timer.update();
    const now = performance.now();
    const dt = timer.getDelta();
    diag.frameMs.add(dt * 1000);
    input.poll(dt);
    if (introUntil) {
      const mv = input.move();
      if (now > introUntil || mv.x !== 0 || mv.z !== 0 || input.keys.has("Space")) {
        introUntil = 0;
        showCenter(null);
      }
    }
    const p = st().players?.get(room.sessionId);
    const alive = !!p?.alive;
    if (alive && st().phase <= 1) {
      const steps = predict.tick(now);
      for (let i = 0; i < steps; i++) stage();
    } else predict.tick(now);

    // Others.
    for (const [id, view] of views) {
      const s = st().players.get(id);
      if (!s) continue;
      const x = predict.value(s as unknown as object, "x" as never);
      const y = predict.value(s as unknown as object, "y" as never);
      const z = predict.value(s as unknown as object, "z" as never);
      const yaw = predict.value(s as unknown as object, "yaw" as never);
      view.set(x, y, z, yaw, s.alive, !!s.grounded, !!s.anchored, s.shield ?? 0, dt);
      ropeFor(id, s, x, y, z);
      let trail = trails.get(id);
      if (!trail) trails.set(id, (trail = []));
      trail.push({ t: now, x, y, z, yaw });
      while (trail.length && trail[0]!.t < now - 4000) trail.shift();
    }

    // Me: the camera on the eyes, no smoothing; bob from speed, dip on landing, kick on fire.
    if (p) {
      const x = predict.value(p as unknown as object, "x" as never);
      const y = predict.value(p as unknown as object, "y" as never);
      const z = predict.value(p as unknown as object, "z" as never);
      const speed = Math.hypot(p.vx ?? 0, p.vz ?? 0);
      if (p.grounded && speed > 1) bobT += dt * speed * 1.6;
      if (p.grounded && !wasGrounded) {
        landDip = 1;
        pulse.land(undefined, false);
      }
      wasGrounded = !!p.grounded;
      landDip = Math.max(0, landDip - dt * 5);
      const shake = feel.offset(dt, now);
      eye.set(x + shake.x, y + EYE_HEIGHT - landDip * 0.06 + shake.y, z + shake.z);
      if (alive && lastEyeValid) diag.correctionM.add(Math.hypot(x - (lastEye.x + (p.vx ?? 0) * dt), y - (lastEye.y + (p.vy ?? 0) * dt), z - (lastEye.z + (p.vz ?? 0) * dt)));
      lastEye.set(x, y, z);
      lastEyeValid = alive;
      if (!alive && killCam && now - killCam.start < KILLCAM_MS) {
        // Kill cam: ride the killer's eyes through the last three seconds before the shot.
        const rt = killCam.start - KILLCAM_BACK_MS + (now - killCam.start);
        const tr = killCam.trail;
        let i = 1;
        while (i < tr.length - 1 && tr[i]!.t < rt) i++;
        const a = tr[i - 1]!;
        const b = tr[i]!;
        const k = b.t > a.t ? Math.max(0, Math.min(1, (rt - a.t) / (b.t - a.t))) : 1;
        eye.set(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k + EYE_HEIGHT, a.z + (b.z - a.z) * k);
      } else if (!alive && deathCam) {
        // Rise over the body in the first second, then orbit it slowly; the dark gap between
        // buildings is not where anyone wants to spend four seconds.
        if (deathCam.x === 0 && deathCam.y === 0 && deathCam.z === 0) deathCam = { ...deathCam, x, y: Math.max(y, 2), z };
        const age = (now - deathCam.at) / 1000;
        const rise = Math.min(1, age / 0.9);
        const ang = age * 0.35 + 1.2;
        const radius = 2 + rise * 5;
        eye.set(deathCam.x + Math.cos(ang) * radius, deathCam.y + 1.6 + rise * 7, deathCam.z + Math.sin(ang) * radius);
      }
      camera.position.copy(eye);
      sun.position.set(x - 50, y + 70, z - 80);
      sun.target.position.set(x, y, z);
      recoil = Math.max(0, recoil - dt * 8);
      if (kickReturn > 0) {
        const r = Math.min(kickReturn, (dt / 0.18) * 0.016);
        input.pitch -= r;
        kickReturn -= r;
      }
      const a = aimVector(input.yaw, input.pitch);
      look.set(eye.x + a.x, eye.y + a.y, eye.z + a.z);
      if (!alive && killCam && now - killCam.start < KILLCAM_MS) {
        look.set(killCam.vx, killCam.vy + 1.0, killCam.vz);
      } else if (!alive && deathCam) {
        const killer = st().players?.get(deathCam.by);
        if (killer && killer.alive && deathCam.by !== "street") look.set(killer.x, killer.y + 1.2, killer.z);
        else look.set(deathCam.x, deathCam.y + 0.8, deathCam.z);
      } else {
        deathCam = null;
        killCam = null;
      }
      if (performance.now() > flashUntil) flash.material.opacity = 0;
      camera.lookAt(look);
      camera.getWorldDirection(earDir);
      pulse.listen(eye.x, eye.y, eye.z, earDir.x, earDir.y, earDir.z);
      // Viewmodel: sway against look delta, bob with the step, kick back on fire.
      const dyaw = input.yaw - lastYaw;
      const dpitch = input.pitch - lastPitch;
      lastYaw = input.yaw;
      lastPitch = input.pitch;
      swayX += (-dyaw * 0.6 - swayX) * Math.min(1, dt * 10);
      swayY += (dpitch * 0.6 - swayY) * Math.min(1, dt * 10);
      kick = Math.max(0, kick - dt * 9);
      vm.position.set(vmBase.x + swayX * 0.12 + Math.sin(bobT) * 0.006, vmBase.y + swayY * 0.12 + Math.abs(Math.cos(bobT)) * 0.008 - landDip * 0.03, vmBase.z + kick * 0.09);
      vm.rotation.set(-kick * 0.18 + swayY * 0.2, -0.05 + swayX * 0.25, swayX * 0.1);
      vm.visible = alive;
      // The rope from the viewmodel to the hook.
      if (p.alive && p.anchored) {
        vm.localToWorld(muzzle.copy(vmSockets.hook));
        const pos = rope.geometry.getAttribute("position") as THREE.BufferAttribute;
        pos.setXYZ(0, muzzle.x, muzzle.y, muzzle.z);
        pos.setXYZ(1, p.anchorX, p.anchorY, p.anchorZ);
        pos.needsUpdate = true;
        rope.visible = true;
        if (!sfx.anchored) pulse.whip();
      } else rope.visible = false;
      sfx.anchored = !!(p.alive && p.anchored);
      // Damage feedback.
      if (p.hp < lastHp || p.shield < lastShield) {
        feel.add(Math.min(0.5, (lastHp - p.hp + (lastShield - p.shield) * 0.5) / 60));
        pulse.hurt();
        jolt(0.4, 120);
        flashEl.style.opacity = "1";
        setTimeout(() => (flashEl.style.opacity = "0"), 120);
      }
      lastHp = p.hp;
      lastShield = p.shield;
      // Low health: a breathing red edge. Hurt: a chevron on a ring pointing at the shooter.
      lowhpEl.style.opacity = alive && p.hp < 35 ? String(0.35 + 0.25 * Math.sin(now / 150)) : "0";
      if (hurtFrom && now < hurtFrom.until && alive) {
        const rel = Math.atan2(-(hurtFrom.x - x), hurtFrom.z - z) - input.yaw;
        hurtEl.style.opacity = String(Math.min(1, (hurtFrom.until - now) / 600));
        hurtEl.style.transform = `translate(-50%, -50%) rotate(${(rel * 180) / Math.PI}deg)`;
      } else hurtEl.style.opacity = "0";
      if (!alive && wasAlive) {
        const killerName = deathCam && deathCam.by !== "street" ? st().players.get(deathCam.by)?.name : undefined;
        showCenter(`<h2>${killerName ? "KILLED BY " + killerName.toUpperCase() : "DOWN"}</h2><p>Back in <b id="respawnIn">4</b> s</p>`);
        feel.add(0.4);
      }
      if (alive && !wasAlive) showCenter(null);
      wasAlive = alive;
      if (!alive) {
        const el = document.getElementById("respawnIn");
        if (el) el.textContent = Math.ceil(p.respawnIn ?? 0).toString();
      }
    }

    // The hook reticle says whether a rope would bite where you look.
    if (p && alive && arena && myBody) {
      const target = p.anchored ? null : grappleTarget(arena, myBody, input.yaw, input.pitch);
      hookEl.className = p.anchored ? "roped" : target ? (p.lineCooldown > 0 ? "cool" : "ready") : "";
    } else hookEl.className = "";
    if (!input.touch) lockEl.hidden = captureMode || input.locked || !!introUntil;
    // Tracers fade.
    for (let i = tracers.length - 1; i >= 0; i--) {
      const tr = tracers[i]!;
      if (now > tr.until) {
        scene.remove(tr.line);
        tracers.splice(i, 1);
      }
    }
    // The hot roof breathes.
    ring.material.opacity = 0.55 + 0.35 * Math.abs(Math.sin(now / 350));
    beacon.material.opacity = 0.22 + 0.16 * Math.abs(Math.sin(now / 350));
    world.update(dt, now / 1000);
    rooftops?.update(now);

    // HUD.
    const t = st().t ?? 0;
    const phase = st().phase ?? 0;
    const remaining = Math.max(0, ROUND_SECONDS - t);
    timerEl.textContent = phase === 1 ? `${Math.floor(remaining / 60)}:${Math.floor(remaining % 60).toString().padStart(2, "0")}` : phase === 0 ? "LOBBY" : "END";
    const hot = st().hot ?? 255;
    const hotIn = Math.max(0, (st().hotUntil ?? 0) - t);
    const holder = st().holder ?? "";
    const onHot = !!p && p.alive && p.roof === hot && hot !== 255;
    hotEl.textContent = phase !== 1 ? "FILLING THE SKYLINE" : onHot ? (holder === room.sessionId ? `HOLDING · +1/s · ${Math.ceil(hotIn)}s` : "CONTESTED · CLEAR IT") : `HOT ROOF ${hot + 1} · ${Math.ceil(hotIn)}s`;
    hotEl.classList.toggle("on", onHot);
    pulse.intensity = onHot ? 1 : 0.35;
    pulse.sync(t, phase === 1);
    pulse.setAmbience(pulse.intensity, 0.8);
    myScoreEl.textContent = String(p?.score ?? 0);
    leaderEl.textContent = st().leader ? `leader ${st().leader}` : "";
    if (p) {
      const over = p.shield > SHIELD_MAX;
      barsEl.innerHTML = `<div><b>${p.name}</b> · ${p.kills}/${p.deaths}${p.streak >= 3 ? ' · <span style="color:#ffb347">STREAK ' + p.streak + "</span>" : ""}</div>` +
        `<div>Shield ${Math.max(0, Math.round(p.shield))}<div class="bar shield${over ? " over" : ""}"><i style="width:${Math.min(100, (p.shield / SHIELD_MAX) * 100)}%"></i></div></div>` +
        `<div>Health ${Math.max(0, p.hp)}<div class="bar hp"><i style="width:${Math.max(0, (p.hp / HEALTH_MAX) * 100)}%"></i></div></div>` +
        (!input.locked && alive ? "<div>click to capture the mouse</div>" : "");
    }
    // The hot roof marker: project the beacon base to the screen with its distance.
    if (arena && hot !== 255 && p) {
      const r = arena.roofs[hot]!;
      proj.set(r.x, r.h + 2, r.z).project(camera);
      const behind = proj.z > 1;
      const sx = ((behind ? -proj.x : proj.x) * 0.5 + 0.5) * window.innerWidth;
      const sy = (-(behind ? -proj.y : proj.y) * 0.5 + 0.5) * window.innerHeight;
      markerEl.hidden = onHot;
      markerEl.style.left = `${Math.max(40, Math.min(window.innerWidth - 40, sx))}px`;
      markerEl.style.top = `${Math.max(60, Math.min(window.innerHeight - 40, sy))}px`;
      markerEl.classList.toggle("next", false);
      markerText.textContent = `HOT ROOF · ${Math.round(Math.hypot(r.x - p.x, r.h - p.y, r.z - p.z))} m`;
    } else markerEl.hidden = true;
    // Hints.
    if (p && alive && phase === 1) {
      if (p.anchored) hintEl.innerHTML = "";
      else if (!onHot && p.lineCooldown === 0 && t < 40) hintEl.innerHTML = `Aim at any building and press ${key("right mouse", "LT")} when the ring shows. The rope takes you to its roof.`;
      else if (onHot && holder !== room.sessionId) hintEl.innerHTML = "Someone else is on this roof. Clear it to score.";
      else hintEl.innerHTML = "";
    } else hintEl.innerHTML = "";
    // Scoreboard.
    if (scoreboard || phase === 2) {
      const rows = [...st().players.values()].sort((a, b) => b.score - a.score).map((q, i) => `<tr class="${q.id === room.sessionId ? "me" : ""}"><td>${i + 1}. ${q.name}</td><td>${q.score}</td><td>${q.kills}</td><td>${q.deaths}</td></tr>`).join("");
      boardEl.innerHTML = `<table><tr><th>raider</th><th>score</th><th>k</th><th>d</th></tr>${rows}</table>`;
      boardEl.style.display = "block";
    } else boardEl.style.display = "none";
    const drawStart = performance.now();
    render();
    diag.drawMs.add(performance.now() - drawStart);
    if (!diag.firstFrameAt) diag.firstFrameAt = performance.now();
    diag.tick(now);
  });

  debug.sample = () => {
    const q = st().players.get(room.sessionId);
    return q ? { x: q.x, y: q.y, z: q.z, hp: q.hp, shield: q.shield, alive: q.alive, score: q.score, roof: q.roof, hot: st().hot, phase: st().phase, t: st().t, drawCalls: (renderer.info as unknown as { render?: { drawCalls?: number } }).render?.drawCalls ?? null } : null;
  };
  debug.pad = () => ({ connected: padConnected(), active: input.pad });
  debug.input = input;
  debug.grapple = () => (arena && myBody ? grappleTarget(arena, myBody, input.yaw, input.pitch) : null);
}

main().catch((err) => {
  console.error(err);
  document.getElementById("center")!.style.display = "block";
  document.getElementById("center")!.innerHTML = `<h2>FAILED</h2><p>${(err as Error).message}</p>`;
});
