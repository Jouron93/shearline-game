// Asset optimizer: meshopt-compresses every GLB/glTF under packages/client/public/models and
// converts embedded colour/roughness textures to KTX2 ETC1S (normal maps kept; --uastc-normals opts in).
// Conservative on purpose: POSITION is NOT quantized (instanced crates and LOD/skeleton binding
// read mesh.geometry without node transforms), no join/flatten/simplify/instancing, names kept.
// Idempotent: files already carrying EXT_meshopt_compression are skipped.
// Needs `ktx` (KTX-Software 4.x) on PATH for the texture step. Usage: node tools/assets/optimize.mjs [--dry]
// `npm run assets:optimize` then runs share-lod-textures.mjs, which drops the far props2 LODs' copies of
// their level-0 textures (the client shares level 0's materials).
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRTextureBasisu } from "@gltf-transform/extensions";
import { dedup, prune, quantize, reorder } from "@gltf-transform/functions";
import sharp from "sharp";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, extname } from "node:path";

const ROOT = join(import.meta.dirname, "../../packages/client/public/models/");
const dry = process.argv.includes("--dry");
const MIN_KTX_BYTES = 128 * 1024;
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });

const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const files = walk(ROOT).filter((f) => [".glb", ".gltf"].includes(extname(f)));
const sizeOf = (f) => { if (extname(f) === ".glb") return statSync(f).size; const j = JSON.parse(readFileSync(f, "utf8")); return statSync(f).size + (j.buffers ?? []).reduce((n, b) => n + (b.uri && !b.uri.startsWith("data:") ? statSync(join(f, "..", b.uri)).size : 0), 0) + (j.images ?? []).reduce((n, i) => n + (i.uri && !i.uri.startsWith("data:") ? statSync(join(f, "..", i.uri)).size : 0), 0); };

async function toKtx2(doc) {
  const tmp = mkdtempSync(join(tmpdir(), "ktx-"));
  const normals = new Set(doc.getRoot().listMaterials().map((m) => m.getNormalTexture()).filter(Boolean));
  let n = 0;
  for (const tex of doc.getRoot().listTextures()) {
    const mime = tex.getMimeType();
    const img = tex.getImage();
    if (mime === "image/ktx2" || !img) continue;
    // Small textures are usually palette/colour atlases (Kenney, Quaternius): lossy block
    // compression bleeds neighbouring swatches and KTX2 is bigger than the PNG. Leave them.
    const kind = img[0] === 0x89 ? "png" : img[0] === 0xff ? "jpg" : img[8] === 0x57 && img[9] === 0x45 ? "webp" : null;
    if (!kind || (kind === "png" && img.byteLength < MIN_KTX_BYTES)) continue;
    const src = join(tmp, `t${n}.png`); const dst = join(tmp, `t${n}.ktx2`); n++;
    // ktx reads PNG/JPEG only; decode everything to PNG first (webp included).
    writeFileSync(src, await sharp(img).png().toBuffer());
    const isNormal = normals.has(tex);
    // Normal maps stay as-is (WebP/PNG): UASTC+zstd (even with RDO) is 6-10x the WebP download
    // (hvac 1K normal: 57 KB WebP vs 634 KB UASTC) and ETC1S visibly blocks normals.
    if (isNormal && !process.argv.includes("--uastc-normals")) continue;
    // sRGB only for colour; ETC1S (basis-lz) for colour and roughness, UASTC for normals; normal maps linear + UASTC (ETC1S blocks wreck normals).
    const args = ["create", "--generate-mipmap", "--assign-tf", isNormal ? "linear" : "srgb", "--format", isNormal ? "R8G8B8_UNORM" : "R8G8B8_SRGB", "--encode", isNormal ? "uastc" : "basis-lz"];
    if (isNormal) args.push("--zstd", "18"); else args.push("--clevel", "2", "--qlevel", "160");
    try { execFileSync("ktx", [...args, src, dst], { stdio: "pipe" }); } catch (e) {
      if (!String(e.stderr).includes("channel")) console.warn(String(e.stderr));
      // RGBA sources (alpha) need the RGBA format.
      execFileSync("ktx", [...args.map((a) => a.replace("R8G8B8_", "R8G8B8A8_")), src, dst], { stdio: "pipe" });
    }
    tex.setImage(readFileSync(dst)).setMimeType("image/ktx2");
    if (tex.getURI()) tex.setURI(tex.getURI().replace(/\.(png|jpe?g)$/i, ".ktx2"));
  }
  rmSync(tmp, { recursive: true, force: true });
  if (n) doc.createExtension(KHRTextureBasisu).setRequired(true);
  return n;
}

let before = 0, after = 0;
for (const f of files) {
  const doc = await io.read(f);
  if (doc.getRoot().listExtensionsUsed().some((e) => e.extensionName === "EXT_meshopt_compression")) { console.log("skip (done)", f); continue; }
  const b = sizeOf(f);
  const tex = await toKtx2(doc);
  await doc.transform(dedup(), prune(), reorder({ encoder: MeshoptEncoder }), quantize({ pattern: /^(NORMAL|TANGENT|TEXCOORD_\d|JOINTS_\d|WEIGHTS_\d|COLOR_\d)$/ }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  if (!dry) await io.write(f, doc);
  const a = dry ? b : sizeOf(f);
  before += b; after += a;
  console.log(`${(b / 1024).toFixed(0).padStart(6)} KB -> ${(a / 1024).toFixed(0).padStart(6)} KB  tex:${tex}  ${f.slice(ROOT.length)}`);
}
console.log(`TOTAL ${(before / 1048576).toFixed(2)} MB -> ${(after / 1048576).toFixed(2)} MB`);
