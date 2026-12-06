import * as THREE from "three/webgpu";
import { instanceColor, float, mrt } from "three/tsl";
import { gltfLoader } from "./loaders.js";
import { type Arena, type PropKind, BAKED_PROPS, STREET_Y } from "@shearline/shared";
import { concreteTexture } from "./tower.js";
import { loadLod, LOD_HYSTERESIS } from "./lod.js";
import { PropInstances, PROP_SHADOW_LAYER, type PropLevel, type PropPlacement } from "./prop-instances.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { numberAtlas, numberCellUv } from "./number-atlas.js";

/**
 * The rooftops as a place: five surface styles, a neon parapet strip and a painted roof number
 * per roof in its own accent hue, and KayKit props (CC0) placed by the shared arena so what you
 * see is what blocks you. Buildings are one instanced box each; every prop kind is instanced
 * (one draw per mesh per LOD level, see PropInstances) and all roof numbers are one atlased mesh.
 */
const loader = gltfLoader();
/**
 * The loaded levels per kind: baked props come with LOD1/LOD2 (lod.py) and switch at 26 m and 55 m.
 * The far GLBs carry no textures (share-lod-textures.mjs); they draw with level 0's material.
 */
const propCache = new Map<PropKind, Promise<PropLevel[]>>();
/** The view copy of a kind receives shadows; its twin on PROP_SHADOW_LAYER casts them. */
const viewCopy = (m: THREE.Mesh) => {
  m.castShadow = false;
  m.receiveShadow = true;
};
const shadowCopy = (m: THREE.Mesh) => {
  m.castShadow = true;
  m.receiveShadow = false;
};

function loadProp(kind: PropKind): Promise<PropLevel[]> {
  let p = propCache.get(kind);
  if (!p) {
    p = BAKED_PROPS.has(kind)
      ? loadLod({ base: `/models/props2/${kind}`, distances: [26, 55], shareMaterials: true }).then((src) => src.levels)
      : loader.loadAsync(`/models/props/${kind}.gltf`).then((g) => [{ scene: g.scene, distance: 0 }]);
    propCache.set(kind, p);
  }
  return p;
}

const STYLE_COLOURS: Record<string, { tint: number; rough: number }> = {
  gravel: { tint: 0x6e7480, rough: 1 },
  painted: { tint: 0x8f98a6, rough: 0.7 },
  panels: { tint: 0x7c8594, rough: 0.5 },
  copper: { tint: 0x5f8f7f, rough: 0.6 },
  brick: { tint: 0x8a6a62, rough: 0.9 },
};

export class Rooftops {
  readonly group = new THREE.Group();
  private disposables: THREE.Object3D[] = [];
  private neon: THREE.InstancedMesh;
  private numbers: THREE.Mesh | undefined;
  private lamps: THREE.PointLight[] = [];

  constructor(private arena: Arena, roofMaterial: THREE.Material, lowTier: boolean, emissiveMRT = false) {
    const poleGeo = new THREE.CylinderGeometry(0.05, 0.07, 3.2, 8);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x1a1d24, roughness: 0.6, metalness: 0.7 });
    const headGeo = new THREE.BoxGeometry(0.55, 0.16, 0.32);
    const headMat = new THREE.MeshStandardMaterial({ color: 0x22252c, roughness: 0.5, metalness: 0.6, emissive: 0xffa040, emissiveIntensity: 3.5 });
    
    const colour = new THREE.Color();
    const m = new THREE.Matrix4();
    const concrete = concreteTexture();
    void concrete;
    // Parapet lips with a neon strip on the outer face: each roof in its own hue, so a roof
    // reads from across the skyline and the hot roof callout has a colour.
    const lipMat = new THREE.MeshStandardMaterial({ color: 0x2a2c36, roughness: 0.6, metalness: 0.3 });
    const lips = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), lipMat, arena.roofs.length * 4);
    lips.name = "parapet-lips";
    // Unlit and HDR per instance: the strip glows in its roof's hue and the bloom pass picks it up.
    const neonMat = new THREE.MeshBasicNodeMaterial();
    neonMat.colorNode = instanceColor.mul(float(2.0)); // a hot core at the strip; bloom's threshold keeps it there
    if (emissiveMRT) neonMat.mrtNode = mrt({ emissive: instanceColor.mul(float(2.0)) }); // bloom comes from this channel only
    this.neon = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), neonMat, arena.roofs.length * 4);
    this.neon.name = "parapet-neon";
    lips.castShadow = true;
    // Architectural trim so the slabs read as buildings: a cap on every parapet, a ledge course
    // 1.6 m under the roofline and a string course 7 m down, all proud of the wall.
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x3a3d47, roughness: 0.75, metalness: 0.1 });
    const trim = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), trimMat, arena.roofs.length * 12);
    trim.name = "building-trim";
    trim.castShadow = true;
    trim.receiveShadow = true;
    for (const r of arena.roofs) {
      const sides: [number, number, number, number, number, number][] = [
        [r.x, r.z - r.hd, r.hw * 2 + 0.5, 0.3, 0, -1],
        [r.x, r.z + r.hd, r.hw * 2 + 0.5, 0.3, 0, 1],
        [r.x - r.hw, r.z, 0.3, r.hd * 2 + 0.5, -1, 0],
        [r.x + r.hw, r.z, 0.3, r.hd * 2 + 0.5, 1, 0],
      ];
      sides.forEach(([ex, ez, sx, sz, nx, nz], k) => {
        m.makeScale(sx, 0.12, sz);
        m.setPosition(ex + nx * 0.05, r.h + 0.96, ez + nz * 0.05); // parapet cap
        trim.setMatrixAt(r.id * 12 + k, m);
        m.makeScale(sx, 0.28, sz);
        m.setPosition(ex + nx * 0.12, r.h - 1.6, ez + nz * 0.12); // ledge course
        trim.setMatrixAt(r.id * 12 + 4 + k, m);
        m.makeScale(sx, 0.2, sz);
        m.setPosition(ex + nx * 0.08, r.h - 7.0, ez + nz * 0.08); // string course
        trim.setMatrixAt(r.id * 12 + 8 + k, m);
      });
    }
    trim.instanceMatrix.needsUpdate = true;
    this.group.add(trim);
    const numberPlanes: THREE.BufferGeometry[] = [];
    for (const r of arena.roofs) {
      const edges: [number, number, number, number][] = [[r.x, r.z - r.hd + 0.2, r.hw * 2, 0.4], [r.x, r.z + r.hd - 0.2, r.hw * 2, 0.4], [r.x - r.hw + 0.2, r.z, 0.4, r.hd * 2], [r.x + r.hw - 0.2, r.z, 0.4, r.hd * 2]];
      const hue = arena.hues[r.id] ?? 0.5;
      edges.forEach(([ex, ez, sx, sz], k) => {
        m.makeScale(sx, 0.9, sz);
        m.setPosition(ex, r.h + 0.45, ez);
        lips.setMatrixAt(r.id * 4 + k, m);
        // The strip rides the top outer edge of the lip, 8 cm thick.
        m.makeScale(sx > sz ? sx : 0.06, 0.06, sz > sx ? sz : 0.06);
        m.setPosition(ex + (k === 2 ? -0.2 : k === 3 ? 0.2 : 0), r.h + 0.92, ez + (k === 0 ? -0.2 : k === 1 ? 0.2 : 0));
        this.neon.setMatrixAt(r.id * 4 + k, m);
        this.neon.setColorAt(r.id * 4 + k, colour.setHSL(hue, 1.0, 0.5));
      });
      // The number, painted off-centre so props and fights do not hide it.
      const size = Math.min(r.hw, r.hd) * 0.6;
      const plane = new THREE.PlaneGeometry(size, size);
      const [u0, v0, u1, v1] = numberCellUv(r.id, arena.roofs.length);
      const uv = plane.getAttribute("uv") as THREE.BufferAttribute;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) * (u1 - u0), v0 + uv.getY(k) * (v1 - v0));
      plane.applyMatrix4(m.makeRotationX(-Math.PI / 2).setPosition(r.x + r.hw * 0.3, r.h + 0.03, r.z - r.hd * 0.3));
      numberPlanes.push(plane);
    }
    if (numberPlanes.length) {
      const geo = mergeGeometries(numberPlanes)!;
      for (const g of numberPlanes) g.dispose();
      const mat = new THREE.MeshBasicMaterial({ map: numberAtlas(arena.roofs.map((r) => arena.hues[r.id] ?? 0.5)), color: 0x4a4a4a, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
      this.numbers = new THREE.Mesh(geo, mat);
      this.numbers.name = "roof-numbers";
      this.numbers.renderOrder = 1;
      this.group.add(this.numbers);
    }
    lips.instanceMatrix.needsUpdate = true;
    this.neon.instanceMatrix.needsUpdate = true;
    this.group.add(lips, this.neon);

    // Props: every kind is instanced (one draw per mesh per LOD level), rotated as the arena
    // says, standing on the roof. Was a cloned glTF (or THREE.LOD of clones) per placement.
    const lampAt: [number, number, number][] = [];
    const byKind = new Map<PropKind, PropPlacement[]>();
    for (const p of arena.props) {
      const r = arena.roofs[p.roof]!;
      if (p.kind === "lamppost") {
        // The sodium lamp on its pole, where the shared sim put the collision box. The light
        // itself is skipped on every other roof on the low tier.
        // Desktop keeps all 16: an RTX 5080 A/B (2026-10-19) measured
        // 0.1–0.2 ms median for the point lights alone — under the 1 ms AAA budget, so no runtime cap.
        lampAt.push([p.x, r.h, p.z]);
        if (!lowTier || r.id % 2 === 0) {
          const lamp = new THREE.PointLight(0xffa040, 70, 28, 2);
          lamp.position.set(p.x, r.h + 3.0, p.z);
          this.lamps.push(lamp);
          this.group.add(lamp);
        }
        continue;
      }
      let list = byKind.get(p.kind);
      if (!list) byKind.set(p.kind, (list = []));
      list.push({ x: p.x, y: r.h, z: p.z, rot: p.rot });
    }
    for (const [kind, placements] of byKind) {
      void loadProp(kind).then((levels) => {
        // Two copies, one per pass (see PropInstances): each culls and picks its LOD for its
        // own camera, like the clones did in the view and the shadow pass.
        const view = new PropInstances(levels, placements, { name: kind, prepare: viewCopy, skipLayer: PROP_SHADOW_LAYER, hysteresis: LOD_HYSTERESIS });
        const shadow = new PropInstances(levels, placements, { name: `${kind}:shadow`, prepare: shadowCopy, layer: PROP_SHADOW_LAYER, hysteresis: LOD_HYSTERESIS });
        this.group.add(view, shadow);
        this.disposables.push(view, shadow);
      });
    }
    // Every lamp pole is one instanced draw and every lamp head another (was two meshes per roof,
    // each its own draw in the main and the shadow pass).
    if (lampAt.length) {
      const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampAt.length);
      poles.name = "lamp-poles";
      const heads = new THREE.InstancedMesh(headGeo, headMat, lampAt.length);
      heads.name = "lamp-heads";
      poles.castShadow = true;
      lampAt.forEach(([x, h, z], i) => {
        m.makeTranslation(x, h + 1.6, z);
        poles.setMatrixAt(i, m);
        m.makeTranslation(x, h + 3.25, z);
        heads.setMatrixAt(i, m);
      });
      poles.instanceMatrix.needsUpdate = true;
      heads.instanceMatrix.needsUpdate = true;
      poles.computeBoundingSphere();
      heads.computeBoundingSphere();
      this.group.add(poles, heads);
    }
    void roofMaterial;
    void STREET_Y;
  }

  /** Surface tint per roof style, applied to the building instance colours. */
  static tint(arena: Arena, roofId: number, out: THREE.Color): THREE.Color {
    const style = arena.styles[roofId] ?? "painted";
    const s = STYLE_COLOURS[style] ?? STYLE_COLOURS.painted!;
    const r = arena.roofs[roofId]!;
    return out.setHex(s.tint).offsetHSL(0, 0, (r.h / 48) * 0.1 - 0.05);
  }

  update(now: number): void {
    void now;
  }

  dispose(scene: THREE.Scene): void {
    scene.remove(this.group);
  }
}
