import * as THREE from "three/webgpu";
import { gltfLoader } from "./loaders.js";
import { clone as skeletonClone } from "three/addons/utils/SkeletonUtils.js";

/**
 * Level of detail for cloned models (players, pods). Levels are separate GLBs built by
 * assets/blender/lod.py (`<name>.glb`, `<name>_lod1.glb`, `<name>_lod2.glb`); a missing level is
 * skipped, so a model with no LODs still works. Each clone is a THREE.LOD whose levels share the
 * loaded geometry; materials are cloned per clone only where the caller asks (tints).
 */
export interface LodSpec {
  /** Base model path without the `.glb`, e.g. "/models/tenant". */
  base: string;
  /** Switch distances in metres for lod1, lod2, …; level 0 is always nearest. */
  distances: number[];
  /**
   * Far levels use level 0's materials (matched by name, see `baseName`) instead of their own.
   * For models whose far GLBs were stripped of the duplicate level-0 textures
   * (tools/assets/share-lod-textures.mjs): one copy of each texture downloaded and on the GPU,
   * and one material (one pipeline) per kind instead of one per level.
   */
  shareMaterials?: boolean;
}

/**
 * Hysteresis for every LOD switch, as a fraction of the switch distance: a model that went to a
 * farther level comes back only when it is 10 % nearer than the switch distance, so one hovering
 * at a threshold does not flicker. three r186 reads it per level (`addLevel(obj, d, h)`); the
 * old `lod.hysteresis = 0.1` set a property nothing reads.
 */
export const LOD_HYSTERESIS = 0.1;

/** A material's name without Blender's duplicate suffix (`Suit.001` is `Suit`): far levels export with it. */
export function baseName(name: string): string {
  return name.replace(/\.\d{3}$/, "");
}

/** Geometry traits GLTFLoader bakes into a material when it assigns it to a mesh. */
function traits(g: THREE.BufferGeometry): string {
  return `${g.hasAttribute("tangent") ? "t" : ""}${g.hasAttribute("color") ? "c" : ""}${g.hasAttribute("normal") ? "" : "f"}`;
}

/**
 * Point every mesh of the far levels at the level-0 material of the same name (or, failing a
 * name, the one in the same slot when level 0 has only one). Returns how many were swapped.
 *
 * GLTFLoader adapts a material to the geometry it lands on: no TANGENT attribute means
 * derivative tangents and a flipped `normalScale.y`, COLOR_0 turns on vertexColors, no NORMAL
 * means flat shading. Decimation can drop tangents (skylight: level 0 has them, its LODs do not),
 * so a far mesh whose traits differ gets a clone adapted the same way. The clone shares the
 * level-0 Texture objects, so the textures are still uploaded once.
 */
export function shareLevelMaterials(levels: THREE.Object3D[]): number {
  const [first, ...rest] = levels;
  if (!first) return 0;
  const byName = new Map<string, { mat: THREE.Material; traits: string }>();
  first.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) if (!byName.has(baseName(mat.name))) byName.set(baseName(mat.name), { mat, traits: traits(m.geometry) });
  });
  const only = byName.size === 1 ? [...byName.values()][0]! : undefined;
  const variants = new Map<string, THREE.Material>();
  const variant = (src: { mat: THREE.Material; traits: string }, want: string): THREE.Material => {
    if (src.traits === want) return src.mat;
    const key = `${src.mat.uuid}|${want}`;
    let v = variants.get(key);
    if (!v) {
      const c = src.mat.clone() as THREE.MeshStandardMaterial;
      const had = src.traits.includes("t"), has = want.includes("t");
      if (had !== has && c.normalScale) c.normalScale.y *= -1;
      c.vertexColors = want.includes("c");
      c.flatShading = want.includes("f");
      variants.set(key, (v = c));
    }
    return v;
  };
  let n = 0;
  for (const lv of rest) {
    lv.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const want = traits(m.geometry);
      const swap = (mat: THREE.Material) => {
        const src = byName.get(baseName(mat.name)) ?? only;
        if (!src || src.mat === mat) return mat;
        n++;
        mat.dispose();
        return variant(src, want);
      };
      m.material = Array.isArray(m.material) ? m.material.map(swap) : swap(m.material);
    });
  }
  return n;
}

export interface LodSource {
  levels: { scene: THREE.Group; distance: number }[];
  /** Animation clips from the base model (rigged models only). */
  clips: THREE.AnimationClip[];
}

const cache = new Map<string, Promise<LodSource>>();

export function loadLod(spec: LodSpec): Promise<LodSource> {
  const key = `${spec.base}|${spec.distances.join(",")}|${spec.shareMaterials ? "s" : ""}`;
  let p = cache.get(key);
  if (!p) {
    const loader = gltfLoader();
    const paths = [`${spec.base}.glb`, ...spec.distances.map((_, i) => `${spec.base}_lod${i + 1}.glb`)];
    p = Promise.all(paths.map((path) => loader.loadAsync(path).catch(() => null))).then((gltfs) => {
      const levels: LodSource["levels"] = [];
      gltfs.forEach((g, i) => {
        if (g) levels.push({ scene: g.scene, distance: i === 0 ? 0 : spec.distances[i - 1]! });
      });
      if (levels.length === 0) throw new Error(`no levels for ${spec.base}`);
      if (spec.shareMaterials) shareLevelMaterials(levels.map((l) => l.scene));
      return { levels, clips: gltfs[0]?.animations ?? [] };
    });
    cache.set(key, p);
  }
  return p;
}

/**
 * One LOD object from a source. `prepare` runs on every mesh of every level (shadows, material
 * clones); it receives the level index so tints can be applied once per clone, consistently.
 */
export function makeLod(src: LodSource, prepare?: (mesh: THREE.Mesh, level: number) => void): THREE.LOD {
  const lod = new THREE.LOD();
  // Rigged models: SkeletonUtils.clone gives each figure its own bones (a plain clone shares
  // them and every figure moves as one). The far levels then bind to the near level's skeleton,
  // so one mixer drives whichever level is on screen; the exporter keeps the joint order.
  let skeleton: THREE.Skeleton | null = null;
  src.levels.forEach((lv, i) => {
    const clone = skeletonClone(lv.scene) as THREE.Group;
    clone.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isMesh) return;
      if (m.isSkinnedMesh) {
        m.frustumCulled = false;
        if (!skeleton) skeleton = m.skeleton;
        else if (m.skeleton.bones.length === skeleton.bones.length) m.bind(skeleton, m.bindMatrix);
      }
      prepare?.(m, i);
    });
    lod.addLevel(clone, lv.distance, LOD_HYSTERESIS);
  });
  return lod;
}

/** Triangle count of a level, for the budget check in the LOD skill. */
export function triangles(obj: THREE.Object3D): number {
  let n = 0;
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const g = m.geometry;
    n += g.index ? g.index.count / 3 : g.getAttribute("position").count / 3;
  });
  return n;
}
