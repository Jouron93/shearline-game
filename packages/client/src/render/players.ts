import * as THREE from "three/webgpu";
import { gltfLoader } from "./loaders.js";
import { PLAYER_HEIGHT, PLAYER_RADIUS } from "@shearline/shared";
import { baseName, loadLod, makeLod, type LodSource } from "./lod.js";

const SELF = 0x3fb0ff;
const OTHER = 0xd8d2c4;
const SHEAR = 0xb07cff;

/** The Tenant figure (assets/blender/tenant.py) with its LOD levels: full to 18 m, lod1 to 40 m, lod2 beyond. */
function loadTenant(): Promise<LodSource> {
  return loadLod({ base: "/models/tenant", distances: [18, 40] });
}

export class PlayerView {
  readonly group = new THREE.Group();
  private body: THREE.Object3D;
  private label: THREE.Sprite;
  /** The suit material: tinted blue for you, bone for others, violet and translucent when dead. */
  private material: THREE.MeshStandardMaterial;
  private self = false;
  /** Rigged model: one mixer, Idle and Walk blended by ground speed. */
  private mixer: THREE.AnimationMixer | null = null;
  private idle: THREE.AnimationAction | null = null;
  private walk: THREE.AnimationAction | null = null;
  private last = new THREE.Vector3();
  private speed = 0;

  constructor(name: string, self: boolean) {
    this.self = self;
    // Capsule placeholder until the model arrives (one network round trip, then cached).
    this.material = new THREE.MeshStandardMaterial({ color: self ? SELF : OTHER, roughness: 0.6, metalness: 0.2 });
    const capsule = new THREE.Mesh(new THREE.CapsuleGeometry(PLAYER_RADIUS, PLAYER_HEIGHT - PLAYER_RADIUS * 2, 4, 10), this.material);
    capsule.position.y = PLAYER_HEIGHT / 2;
    capsule.castShadow = true;
    this.body = capsule;
    this.label = makeLabel(name);
    this.label.position.y = PLAYER_HEIGHT + 0.5;
    this.group.add(this.body, this.label);
    void loadTenant().then((src) => this.adopt(src)).catch(() => undefined);
  }

  private adopt(src: LodSource) {
    const previous = this.material;
    // One suit material per player, shared by every LOD level, so tint and death opacity apply
    // whichever level is on screen.
    let suit: THREE.MeshStandardMaterial | null = null;
    const model = makeLod(src, (mesh, level) => {
      mesh.castShadow = level === 0; // far figures shadow nothing anyone can see
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const swapped = mats.map((m) => {
        // lod2 exports it as "Suit.001": without baseName it kept the untinted, never-fading suit.
        if (baseName(m.name) !== "Suit") return m;
        if (!suit) {
          suit = (m as THREE.MeshStandardMaterial).clone();
          suit.color.setHex(previous.color.getHex());
          suit.transparent = previous.transparent;
          suit.opacity = previous.opacity;
        }
        return suit;
      });
      mesh.material = Array.isArray(mesh.material) ? swapped : swapped[0]!;
    });
    if (suit) this.material = suit;
    this.group.remove(this.body);
    this.body = model;
    this.group.add(model);
    const idleClip = THREE.AnimationClip.findByName(src.clips, "Idle");
    const walkClip = THREE.AnimationClip.findByName(src.clips, "Walk");
    if (idleClip && walkClip) {
      this.mixer = new THREE.AnimationMixer(model);
      this.idle = this.mixer.clipAction(idleClip);
      this.walk = this.mixer.clipAction(walkClip);
      this.idle.play();
      this.walk.play();
      this.walk.setEffectiveWeight(0);
      // Desynchronise the figures so twelve idles do not breathe in unison.
      this.mixer.setTime(Math.random() * 3);
    }
  }

  private squash = 0;
  private wasGrounded = true;
  private airFrom = 0;

  set(x: number, y: number, z: number, yaw: number, alive: boolean, shear: boolean, grounded = true, dt = 0) {
    this.group.position.set(x, y, z);
    this.group.rotation.y = yaw;
    this.group.visible = alive || shear;
    // Squash on landing, anchored at the feet (the group origin is the floor): 15 % for a short
    // drop, 25 % after a long one, recovering over ~150 ms. Stretch a little while airborne.
    if (grounded && !this.wasGrounded) this.squash = this.airFrom - y > 4 ? 0.25 : 0.15;
    if (!grounded && this.wasGrounded) this.airFrom = y;
    if (!grounded) this.airFrom = Math.max(this.airFrom, y);
    this.wasGrounded = grounded;
    this.squash = Math.max(0, this.squash - dt * 1.7);
    const s = grounded ? this.squash : -0.05;
    this.body.scale.set(1 + s, 1 - s, 1 + s);
    // Gait: ground speed from the rendered positions, smoothed, drives the Idle/Walk blend and
    // the stride rate so feet do not slide. Walk at 4 m/s is one cycle per second.
    if (dt > 0) {
      const v = Math.hypot(x - this.last.x, z - this.last.z) / dt;
      this.speed += (Math.min(v, 12) - this.speed) * Math.min(1, dt * 12);
    }
    this.last.set(x, y, z);
    if (this.mixer && this.idle && this.walk) {
      const w = alive && grounded ? Math.min(1, this.speed / 2.5) : 0;
      this.walk.setEffectiveWeight(w);
      this.idle.setEffectiveWeight(1 - w);
      this.walk.timeScale = Math.max(0.6, Math.min(1.8, this.speed / 4));
      this.mixer.update(dt);
    }
    this.material.transparent = !alive;
    this.material.opacity = alive ? 1 : 0.25;
    this.material.color.setHex(alive ? (this.self ? SELF : OTHER) : SHEAR);
  }

  /** The anchor Line, drawn in world space from the chest to the anchor point. */
  setLine(scene: THREE.Scene, anchored: boolean, ax: number, ay: number, az: number) {
    if (!anchored) {
      if (this.line) this.line.visible = false;
      return;
    }
    if (!this.line) {
      const geometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
      this.line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0xffd36b }));
      this.line.frustumCulled = false;
      scene.add(this.line);
    }
    const pos = this.line.geometry.getAttribute("position") as THREE.BufferAttribute;
    pos.setXYZ(0, this.group.position.x, this.group.position.y + PLAYER_HEIGHT * 0.8, this.group.position.z);
    pos.setXYZ(1, ax, ay + 0.3, az);
    pos.needsUpdate = true;
    this.line.visible = true;
  }

  private line?: THREE.Line;

  markSelf() {
    this.self = true;
  }
}

/** Four pods on the roof corners, hatches toward the shaft. Built by assets/blender/pod.py. */
export async function placePods(scene: THREE.Scene, spots: readonly { x: number; z: number }[], y: number): Promise<void> {
  const gltf = await gltfLoader().loadAsync("/models/pod.glb");
  for (const s of spots) {
    const pod = gltf.scene.clone(true);
    pod.position.set(s.x, y, s.z);
    pod.rotation.y = Math.atan2(-s.x, -s.z) + Math.PI; // nose away from the shaft, hatch toward it
    pod.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true;
    });
    scene.add(pod);
  }
}

function makeLabel(text: string): THREE.Sprite {
  // A name tag, not a billboard: small text with a soft shadow on a transparent sprite.
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.font = "600 26px Segoe UI, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(0,0,0,0.9)";
  ctx.shadowBlur = 6;
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.fillText(text.slice(0, 16), 128, 32);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  // Depth-tested: a name must not show through a floor (it was leaking positions from below).
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: true, depthWrite: false, transparent: true, sizeAttenuation: true }));
  sprite.scale.set(1.6, 0.4, 1);
  return sprite;
}
