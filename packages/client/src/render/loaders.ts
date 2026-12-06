import type * as THREE from "three/webgpu";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

/**
 * Shared asset loaders. Models are meshopt-compressed (EXT_meshopt_compression) with KTX2/Basis
 * textures (KHR_texture_basisu), so every GLTFLoader needs the meshopt decoder and a KTX2Loader
 * that knows the renderer's compressed formats. Call `registerRenderer` once, right after the
 * renderer is initialised and before any model loads. The Basis transcoder (.js + .wasm) is
 * resolved by KTX2Loader via `new URL(..., import.meta.url)`, so Vite emits and serves it as a
 * hashed asset; no public/ copy or setTranscoderPath needed.
 */
const ktx2 = new KTX2Loader();
const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(ktx2);
let registered = false;

export function registerRenderer(renderer: THREE.WebGPURenderer): void {
  if (registered) return;
  ktx2.detectSupport(renderer as unknown as Parameters<KTX2Loader["detectSupport"]>[0]);
  registered = true;
}

export function gltfLoader(): GLTFLoader {
  return gltf;
}

export function ktx2Loader(): KTX2Loader {
  return ktx2;
}
