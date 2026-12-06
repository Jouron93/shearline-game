import { describe, expect, it } from "vitest";
import * as THREE from "three/webgpu";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { baseName, LOD_HYSTERESIS, makeLod, shareLevelMaterials, type LodSource } from "../src/render/lod.js";
import { RaiderView } from "../src/render/raiders.js";

function levelWith(...names: string[]): THREE.Group {
  const g = new THREE.Group();
  for (const n of names) {
    const mat = new THREE.MeshStandardMaterial({ name: n });
    g.add(new THREE.Mesh(new THREE.BoxGeometry(), mat));
  }
  return g;
}

describe("LOD hysteresis", () => {
  it("sets three r186's per-level hysteresis on every level", () => {
    const src: LodSource = { levels: [0, 18, 40].map((d) => ({ scene: levelWith("Suit"), distance: d })), clips: [] };
    const lod = makeLod(src);
    expect(lod.levels.map((l) => l.hysteresis)).toEqual([LOD_HYSTERESIS, LOD_HYSTERESIS, LOD_HYSTERESIS]);
    expect(LOD_HYSTERESIS).toBeCloseTo(0.1);
    // Behaviour: past 18 m it goes to lod1 and stays there until it is 10 % nearer than 18 m.
    const cam = new THREE.PerspectiveCamera();
    const at = (z: number) => {
      cam.position.set(0, 0, z);
      cam.updateMatrixWorld();
      lod.updateMatrixWorld();
      lod.update(cam);
      return lod.getCurrentLevel();
    };
    expect(at(10)).toBe(0);
    expect(at(19)).toBe(1);
    expect(at(17)).toBe(1); // inside the band: would flicker back to 0 without hysteresis
    expect(at(16.1)).toBe(0);
  });
});

describe("shared LOD materials", () => {
  it("strips Blender's duplicate suffix", () => {
    expect(baseName("Suit.001")).toBe("Suit");
    expect(baseName("hvac_baked.001")).toBe("hvac_baked");
    expect(baseName("hvac_baked")).toBe("hvac_baked");
    expect(baseName("v1.2")).toBe("v1.2");
  });

  it("points far levels at level 0's material by name", () => {
    const l0 = levelWith("Hull", "Glass");
    const l1 = levelWith("Glass", "Hull");
    const l2 = levelWith("Hull.001");
    const n = shareLevelMaterials([l0, l1, l2]);
    expect(n).toBe(3);
    const mat = (g: THREE.Group, i: number) => (g.children[i] as THREE.Mesh).material as THREE.Material;
    expect(mat(l1, 0)).toBe(mat(l0, 1));
    expect(mat(l1, 1)).toBe(mat(l0, 0));
    expect(mat(l2, 0)).toBe(mat(l0, 0));
  });

  it("adapts the shared material when a far level lost its tangents, sharing the textures", () => {
    const map = new THREE.Texture();
    const normalMap = new THREE.Texture();
    const l0 = levelWith("skylight_baked");
    const m0 = (l0.children[0] as THREE.Mesh);
    const mat0 = m0.material as THREE.MeshStandardMaterial;
    Object.assign(mat0, { map, normalMap });
    m0.geometry.setAttribute("tangent", new THREE.Float32BufferAttribute(new Float32Array(m0.geometry.getAttribute("position").count * 4), 4));
    const l1 = levelWith("skylight_baked");
    const l2 = levelWith("skylight_baked.001");
    // What GLTFLoader did when level 0 had tangents: its material keeps normalScale.y = 1.
    shareLevelMaterials([l0, l1, l2]);
    const s1 = (l1.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
    const s2 = (l2.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
    expect(s1).not.toBe(mat0);
    expect(s1).toBe(s2); // one variant per trait set
    expect(s1.normalScale.y).toBe(-mat0.normalScale.y);
    expect(s1.map).toBe(map);
    expect(s1.normalMap).toBe(normalMap);
  });

  it("falls back to the only level-0 material and leaves unknown names alone otherwise", () => {
    const a0 = levelWith("A");
    const a1 = levelWith("Other");
    shareLevelMaterials([a0, a1]);
    expect((a1.children[0] as THREE.Mesh).material).toBe((a0.children[0] as THREE.Mesh).material);
    const b0 = levelWith("A", "B");
    const b1 = levelWith("C");
    const before = (b1.children[0] as THREE.Mesh).material;
    expect(shareLevelMaterials([b0, b1])).toBe(0);
    expect((b1.children[0] as THREE.Mesh).material).toBe(before);
  });
});

/** The JSON chunk of a GLB. */
function glbJson(path: string) {
  const b = readFileSync(path);
  const n = b.readUInt32LE(12);
  return JSON.parse(b.subarray(20, 20 + n).toString("utf8")) as {
    images?: unknown[];
    textures?: unknown[];
    materials?: { name: string; pbrMetallicRoughness?: { baseColorTexture?: unknown } }[];
    meshes: { primitives: { attributes: Record<string, number> }[] }[];
  };
}

describe("props2 assets", () => {
  const dir = join(import.meta.dirname, "../public/models/props2");
  const lods = readdirSync(dir).filter((f) => /_lod\d\.glb$/.test(f));

  it("far levels carry no textures but keep UVs and a material level 0 has", () => {
    expect(lods.length).toBe(16);
    for (const f of lods) {
      const j = glbJson(join(dir, f));
      const ref = glbJson(join(dir, f.replace(/_lod\d\.glb$/, ".glb")));
      expect(j.images ?? [], f).toHaveLength(0);
      expect(j.textures ?? [], f).toHaveLength(0);
      for (const p of j.meshes.flatMap((m) => m.primitives)) expect(p.attributes.TEXCOORD_0, f).toBeTypeOf("number");
      const refNames = new Set((ref.materials ?? []).map((m) => baseName(m.name)));
      for (const m of j.materials ?? []) expect(refNames.has(baseName(m.name)), `${f} ${m.name}`).toBe(true);
      expect(ref.images?.length ?? 0, f).toBeGreaterThan(0);
    }
  });
});

describe("raider opacity", () => {
  it("stays opaque while alive and blends only for the death fade", () => {
    // The name tag draws on a canvas; node has none, so a no-op 2D context stands in.
    const g = globalThis as unknown as { document?: unknown };
    g.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => new Proxy({}, { get: () => () => undefined, set: () => true }) }) };
    const v = new RaiderView("Probe");
    const mats = (v as unknown as { materials: THREE.MeshStandardNodeMaterial[] }).materials;
    mats.push(new THREE.MeshStandardNodeMaterial({ transparent: false }));
    v.set(0, 0, 0, 0, true, true, false, 100, 0.016);
    expect(v.opaque).toBe(true);
    expect(mats[0]!.transparent).toBe(false);
    v.set(0, 0, 0, 0, false, true, false, 0, 0.016); // just died: still fully there (the fall)
    expect(mats[0]!.opacity).toBe(1);
    expect(mats[0]!.transparent).toBe(false);
    (v as unknown as { diedAt: number }).diedAt = performance.now() - 1600; // into the fade
    v.set(0, 0, 0, 0, false, true, false, 0, 0.016);
    expect(mats[0]!.transparent).toBe(true);
    expect(mats[0]!.opacity).toBeGreaterThan(0);
    expect(mats[0]!.opacity).toBeLessThan(1);
    v.set(0, 0, 0, 0, true, true, false, 100, 0.016); // respawn
    expect(v.opaque).toBe(true);
  });
});
