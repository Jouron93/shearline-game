import * as THREE from "three/webgpu";
import { gltfLoader } from "./loaders.js";
import { clone as skeletonClone } from "three/addons/utils/SkeletonUtils.js";
import { color as tslColor, normalView, positionViewDirection } from "three/tsl";
import { mergeSkinnedParts } from "./merge-skinned.js";

/**
 * Other players in SKYHOOK: Quaternius soldiers (CC0) in public/models/raiders. The Soldier has
 * a full shooter clip set (gun idle, run in four directions, run-and-shoot, hit, death); the
 * Soldier/BlueSoldier Male/Female have the simpler set. A figure is a SkeletonUtils clone with
 * its own mixer; clips are chosen by role from the model's map so the two rigs share one view.
 */
interface ClipMap { idle: string; run: string; runL?: string; runR?: string; runB?: string; air: string; death: string; hit: string; shoot?: string }
interface ModelSpec { file: string; scale: number; clips: ClipMap; faceOffset: number }
const SIMPLE: ClipMap = { idle: "Idle", run: "Run", air: "Jump", death: "Death", hit: "RecieveHit", shoot: "Shoot_OneHanded" };
const MODELS = {
  Soldier: { file: "Soldier", scale: 0.64, faceOffset: 0, clips: { idle: "Idle_Gun", run: "Run", runL: "Run_Left", runR: "Run_Right", runB: "Run_Back", air: "Idle_Gun_Pointing", death: "Death", hit: "HitRecieve", shoot: "Gun_Shoot" } },
  Soldier_Male: { file: "Soldier_Male", scale: 0.64, faceOffset: 0, clips: SIMPLE },
  Soldier_Female: { file: "Soldier_Female", scale: 0.64, faceOffset: 0, clips: SIMPLE },
  BlueSoldier_Male: { file: "BlueSoldier_Male", scale: 0.64, faceOffset: 0, clips: SIMPLE },
  BlueSoldier_Female: { file: "BlueSoldier_Female", scale: 0.64, faceOffset: 0, clips: SIMPLE },
} satisfies Record<string, ModelSpec>;
type Character = keyof typeof MODELS;
/** Spawn weights: the full-clip Soldier twice as often. */
const CHARACTERS: Character[] = ["Soldier", "Soldier", "Soldier_Male", "Soldier_Female", "BlueSoldier_Male", "BlueSoldier_Female"];
const loader = gltfLoader();
const cache = new Map<Character, Promise<{ scene: THREE.Group; clips: THREE.AnimationClip[] }>>();

function load(name: Character) {
  let p = cache.get(name);
  if (!p) {
    p = loader.loadAsync(`/models/raiders/${MODELS[name].file}.glb`).then((g) => {
      // One skinned mesh per figure instead of 6–11 (see merge-skinned.ts).
      const r = mergeSkinnedParts(g.scene);
      console.info(`[raiders] ${name}: ${r.merged ? `merged ${r.parts} parts into one draw` : `kept ${r.parts} parts (${r.reason})`}`);
      return { scene: g.scene, clips: g.animations };
    });
    cache.set(name, p);
  }
  return p;
}

export function characterFor(name: string): Character {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return CHARACTERS[h % CHARACTERS.length]!;
}

function makeLabel(text: string): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.font = "600 30px 'Rajdhani', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(0,0,0,0.9)";
  ctx.shadowBlur = 6;
  ctx.fillStyle = "#fff";
  ctx.fillText(text, 128, 32);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: true, depthWrite: false }));
  sprite.scale.set(2.4, 0.6, 1);
  return sprite;
}

export class RaiderView {
  readonly group = new THREE.Group();
  private model: THREE.Object3D | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  private current = "";
  private label: THREE.Sprite;
  private last = new THREE.Vector3();
  private speed = 0;
  private shield: THREE.Mesh;
  private wasAlive = true;
  private diedAt = 0;
  private materials: THREE.MeshStandardNodeMaterial[] = [];
  private spec: ModelSpec;
  private vel = new THREE.Vector3();

  constructor(name: string) {
    this.spec = MODELS[characterFor(name)];
    this.label = makeLabel(name);
    this.label.position.y = 2.2;
    this.group.add(this.label);
    // A capsule placeholder until the model arrives.
    const ph = new THREE.Mesh(new THREE.CapsuleGeometry(0.4, 1.0, 4, 8), new THREE.MeshStandardMaterial({ color: 0x8890a0 }));
    ph.position.y = 0.95;
    this.model = ph;
    this.group.add(ph);
    // The shield shimmer: a translucent shell that shows while shields are up and flashes on hit.
    this.shield = new THREE.Mesh(new THREE.CapsuleGeometry(0.55, 1.1, 4, 12), new THREE.MeshBasicMaterial({ color: 0x2ee6ff, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.shield.position.y = 1.05;
    this.group.add(this.shield);
    void load(characterFor(name)).then(({ scene, clips }) => {
      const model = skeletonClone(scene) as THREE.Group;
      model.scale.setScalar(this.spec.scale);
      model.rotation.y = this.spec.faceOffset;
      model.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.castShadow = true;
          // A merged figure carries a padded bounding sphere and is culled like any mesh (main
          // and shadow pass); an unmerged part's sphere does not follow the bones, so it is not.
          m.frustumCulled = m.name === "merged-figure";
          // Own material per figure so a dead one can fade out without fading the others.
          // A node material so a fresnel rim keeps the figure readable against dark walls at 40 m.
          // Opaque while alive (opaque pass, depth-sorted front to back, no blending and no
          // self-overlap artefacts); setFade makes it transparent only for the death fade.
          const src = m.material as THREE.MeshStandardMaterial;
          const mat = new THREE.MeshStandardNodeMaterial({ map: src.map, color: src.color, vertexColors: src.vertexColors, roughness: src.roughness, metalness: src.metalness, transparent: false });
          mat.emissiveNode = tslColor(0xff3b5c).mul(normalView.dot(positionViewDirection).abs().oneMinus().pow(3)).mul(0.7);
          m.material = mat;
          this.materials.push(mat);
        }
      });
      if (this.model) this.group.remove(this.model);
      this.model = model;
      this.group.add(model);
      this.mixer = new THREE.AnimationMixer(model);
      for (const clip of clips) this.actions.set(clip.name, this.mixer.clipAction(clip));
      this.play(this.spec.clips.idle);
      this.mixer.setTime(Math.random() * 2);
    }).catch(() => undefined);
  }

  private play(name: string, fade = 0.15) {
    if (this.current === name || !this.mixer) return;
    const next = this.actions.get(name);
    if (!next) return;
    const prev = this.actions.get(this.current);
    next.reset();
    next.setLoop(name.startsWith("Death") ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    next.clampWhenFinished = name.startsWith("Death");
    next.enabled = true;
    next.setEffectiveWeight(1);
    next.play();
    if (prev) prev.crossFadeTo(next, fade, false);
    this.current = name;
  }

  set(x: number, y: number, z: number, yaw: number, alive: boolean, grounded: boolean, anchored: boolean, shield: number, dt: number) {
    this.group.position.set(x, y, z);
    // KayKit faces +Z at yaw 0; the sim's forward is (-sin yaw, cos yaw), which is a rotation of yaw about Y.
    this.group.rotation.y = yaw;
    if (dt > 0) {
      this.vel.set((x - this.last.x) / dt, 0, (z - this.last.z) / dt);
      const v = Math.hypot(this.vel.x, this.vel.z);
      this.speed += (Math.min(v, 14) - this.speed) * Math.min(1, dt * 12);
    }
    this.last.set(x, y, z);
    const c = this.spec.clips;
    // Which way the body moves relative to where it faces: forward (-sin yaw, cos yaw), right (-cos yaw, -sin yaw).
    const fwd = -Math.sin(yaw) * this.vel.x + Math.cos(yaw) * this.vel.z;
    const right = -Math.cos(yaw) * this.vel.x - Math.sin(yaw) * this.vel.z;
    let runClip = c.run;
    if (Math.abs(right) > Math.abs(fwd) * 1.2) runClip = right > 0 ? (c.runR ?? c.run) : (c.runL ?? c.run);
    else if (fwd < -0.5) runClip = c.runB ?? c.run;
    if (!alive) this.play(c.death, 0.1);
    else if (!grounded || anchored) this.play(c.air, 0.12);
    else if (this.speed > 1.2) this.play(runClip);
    else this.play(c.idle);
    if (!alive && this.wasAlive) this.diedAt = performance.now();
    if (alive && !this.wasAlive && this.mixer) this.play(c.idle, 0.05);
    this.wasAlive = alive;
    // Dead: the shell is gone at once, the body fades out over the second after the fall and is
    // hidden until the respawn; alive: fully there.
    const since = alive ? 0 : (performance.now() - this.diedAt) / 1000;
    const bodyAlpha = alive ? 1 : Math.max(0, 1 - Math.max(0, since - 1.2) / 0.8);
    this.setFade(bodyAlpha);
    if (this.model) this.model.visible = bodyAlpha > 0.02;
    if (!alive) (this.shield.material as THREE.MeshBasicMaterial).opacity = 0;
    for (const name of [c.run, c.runL, c.runR, c.runB]) {
      const run = name ? this.actions.get(name) : undefined;
      if (run) run.timeScale = Math.max(0.7, Math.min(1.6, this.speed / 6));
    }
    this.mixer?.update(dt);
    const mat = this.shield.material as THREE.MeshBasicMaterial;
    // Faint enough that a figure at 60 m is still a figure, not a cyan capsule; the hit flash carries the information.
    const want = alive && shield > 0 ? 0.025 + (shield > 70 ? 0.05 : 0) : 0;
    if (alive) mat.opacity += (want - mat.opacity) * Math.min(1, dt * 8);
    // A shell at zero opacity still costs a transparent draw per figure; skip it when it is gone.
    this.shield.visible = mat.opacity > 0.002;
    this.label.visible = alive;
  }

  /** Body opacity: 1 is the opaque material; below 1 (the death fade only) it blends. */
  private setFade(alpha: number) {
    const fading = alpha < 1;
    for (const mat of this.materials) {
      if (mat.transparent !== fading) {
        mat.transparent = fading;
        mat.needsUpdate = true; // a different pipeline (blend state, render list)
      }
      mat.opacity = alpha;
    }
  }

  /** True while every body material is opaque (for probes and tests). */
  get opaque(): boolean {
    return this.materials.every((m) => !m.transparent && m.opacity === 1);
  }

  /** A hit on the shield: flash the shell. */
  shieldHit() {
    (this.shield.material as THREE.MeshBasicMaterial).opacity = 0.45;
  }

  dispose(scene: THREE.Scene) {
    scene.remove(this.group);
  }
}
