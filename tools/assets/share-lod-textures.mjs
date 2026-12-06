// Drops the textures a far LOD (`<name>_lod<N>.glb`) embeds when they are byte-identical to its
// level 0 (`<name>.glb`): lod.py exports each level with its own copy of the baked maps, so the
// browser downloaded and uploaded the same three 1K textures three times per prop. The client
// (render/lod.ts, `shareTextures`) gives far levels the level-0 material instead, matched by name.
// Material factors must match level 0's too, or the file is left alone. Run after
// assets:optimize (meshopt stays as it is). Idempotent.   Usage: node tools/assets/share-lod-textures.mjs [--dry] [dir]
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { prune } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const dry = process.argv.includes("--dry");
const DIR = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? join(import.meta.dirname, "../../packages/client/public/models/props2");
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });

/** The name lod.py's Blender export gives a material, without Blender's `.001` duplicate suffix. */
export const baseName = (n) => n.replace(/\.\d{3}$/, "");
const same = (a, b) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < 1e-6);
const SLOTS = ["getBaseColorTexture", "getNormalTexture", "getMetallicRoughnessTexture", "getEmissiveTexture", "getOcclusionTexture"];

let before = 0, after = 0;
for (const f of readdirSync(DIR).filter((f) => /_lod\d+\.glb$/.test(f)).sort()) {
  const path = join(DIR, f);
  const base = join(DIR, f.replace(/_lod\d+\.glb$/, ".glb"));
  if (!existsSync(base)) continue;
  const doc = await io.read(path);
  const root = doc.getRoot();
  if (root.listTextures().length === 0) { console.log("skip (shared)", f); continue; }
  const ref = (await io.read(base)).getRoot();
  const refMats = new Map(ref.listMaterials().map((m) => [baseName(m.getName()), m]));
  let ok = true;
  for (const m of root.listMaterials()) {
    const r = refMats.get(baseName(m.getName()));
    if (!r) { ok = false; console.warn(`  ${f}: material ${m.getName()} not in level 0`); break; }
    const factors = same(m.getBaseColorFactor(), r.getBaseColorFactor()) && same(m.getEmissiveFactor(), r.getEmissiveFactor()) && m.getRoughnessFactor() === r.getRoughnessFactor() && m.getMetallicFactor() === r.getMetallicFactor() && m.getAlphaMode() === r.getAlphaMode() && m.getDoubleSided() === r.getDoubleSided();
    const maps = SLOTS.every((s) => { const a = m[s](), b = r[s](); return (!a && !b) || (a && b && Buffer.compare(Buffer.from(a.getImage()), Buffer.from(b.getImage())) === 0); });
    if (!factors || !maps) { ok = false; console.warn(`  ${f}: ${m.getName()} differs from level 0 (${!factors ? "factors" : "textures"}), kept`); break; }
  }
  if (!ok) continue;
  const b = statSync(path).size;
  for (const m of root.listMaterials()) {
    m.setBaseColorTexture(null).setNormalTexture(null).setMetallicRoughnessTexture(null).setEmissiveTexture(null).setOcclusionTexture(null);
    m.setExtras({ ...m.getExtras(), sharesTexturesWith: f.replace(/_lod\d+\.glb$/, ".glb") });
  }
  for (const t of root.listTextures()) t.dispose();
  await doc.transform(prune({ keepAttributes: true }));
  for (const e of root.listExtensionsUsed()) if (e.extensionName === "KHR_texture_basisu" || e.extensionName === "EXT_texture_webp") e.dispose();
  if (!dry) await io.write(path, doc);
  const a = dry ? b : statSync(path).size;
  before += b; after += a;
  console.log(`${(b / 1024).toFixed(0).padStart(6)} KB -> ${(a / 1024).toFixed(1).padStart(7)} KB  ${f}`);
}
console.log(`TOTAL ${before} B -> ${after} B`);
