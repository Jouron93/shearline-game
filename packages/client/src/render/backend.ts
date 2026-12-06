import * as THREE from "three/webgpu";

/**
 * Renderer backend choice. WebGPU is the default; WebGL2 is used when
 *  - the URL says `?renderer=webgl2` (or `webgl`),
 *  - a previous page in this tab lost its WebGPU device (sessionStorage flag),
 *  - there is no WebGPU adapter, or the adapter is a software fallback (SwiftShader, CPU),
 *    where WebGPU devices are lost within seconds and the scene renders black.
 * `?renderer=webgpu` forces WebGPU even on a fallback adapter (for debugging).
 */
export type Backend = "webgpu" | "webgl2";
export const FALLBACK_KEY = "shearline.renderer.fallback";

export interface AdapterFacts {
  present: boolean;
  isFallbackAdapter?: boolean | undefined;
  vendor?: string | undefined;
  architecture?: string | undefined;
  description?: string | undefined;
}

export function chooseBackend(opts: { param: string | null; sessionFallback: boolean; adapter: AdapterFacts | null }): { backend: Backend; reason: string } {
  const p = (opts.param ?? "").toLowerCase();
  if (p === "webgl2" || p === "webgl") return { backend: "webgl2", reason: "url" };
  if (p === "webgpu") return { backend: "webgpu", reason: "url" };
  if (opts.sessionFallback) return { backend: "webgl2", reason: "device-lost-earlier" };
  const a = opts.adapter;
  if (!a || !a.present) return { backend: "webgl2", reason: "no-adapter" };
  const id = `${a.vendor ?? ""} ${a.architecture ?? ""} ${a.description ?? ""}`.toLowerCase();
  if (a.isFallbackAdapter || /swiftshader|llvmpipe|lavapipe|software/.test(id)) return { backend: "webgl2", reason: "software-adapter" };
  return { backend: "webgpu", reason: "default" };
}

/** URL to reload into after a WebGPU device loss: same params, forced WebGL2, auto-rejoin. */
export function fallbackUrl(href: string): string {
  const u = new URL(href);
  u.searchParams.set("renderer", "webgl2");
  u.searchParams.set("auto", "1");
  u.searchParams.delete("room");
  return u.toString();
}

async function probeAdapter(): Promise<AdapterFacts | null> {
  const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  if (!gpu) return null;
  try {
    const ad = (await gpu.requestAdapter()) as { isFallbackAdapter?: boolean; info?: { vendor?: string; architecture?: string; description?: string; isFallbackAdapter?: boolean } } | null;
    if (!ad) return { present: false };
    return { present: true, isFallbackAdapter: ad.isFallbackAdapter ?? ad.info?.isFallbackAdapter, vendor: ad.info?.vendor, architecture: ad.info?.architecture, description: ad.info?.description };
  } catch {
    return { present: false };
  }
}

function readFlag(): boolean {
  try { return sessionStorage.getItem(FALLBACK_KEY) === "1"; } catch { return false; }
}

/**
 * Builds and initialises the renderer with automatic fallback: WebGPU init failure retries on
 * WebGL2 in place; a WebGPU device loss after init reloads the page on WebGL2 (a lost device
 * cannot be rebuilt in place). `prepare` runs before init on every renderer created.
 */
export async function createRenderer(
  params: ConstructorParameters<typeof THREE.WebGPURenderer>[0],
  prepare: (r: THREE.WebGPURenderer) => void,
): Promise<{ renderer: THREE.WebGPURenderer; backend: "webgpu" | "webgl"; reason: string }> {
  const q = new URLSearchParams(location.search).get("renderer");
  const choice = chooseBackend({ param: q, sessionFallback: readFlag(), adapter: q ? null : await probeAdapter() });
  const make = (forceWebGL: boolean) => {
    const r = new THREE.WebGPURenderer({ ...(params ?? {}), forceWebGL } as ConstructorParameters<typeof THREE.WebGPURenderer>[0]);
    prepare(r);
    return r;
  };
  let reason = choice.reason;
  let renderer = make(choice.backend === "webgl2");
  try {
    await renderer.init();
  } catch (err) {
    if (choice.backend === "webgl2") throw err;
    console.warn("[gpu] WebGPU init failed, falling back to WebGL2", err);
    renderer.domElement.remove();
    renderer.dispose();
    renderer = make(true);
    reason = "webgpu-init-failed";
    await renderer.init();
  }
  const isWebGPU = !!(renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend;
  if (isWebGPU) {
    renderer.onDeviceLost = (info: unknown) => {
      console.warn("[gpu] WebGPU device lost; reloading on WebGL2", info);
      try { sessionStorage.setItem(FALLBACK_KEY, "1"); } catch { /* private mode */ }
      location.replace(fallbackUrl(location.href));
    };
  }
  console.info(`[gpu] backend ${isWebGPU ? "webgpu" : "webgl2"} (${reason})`);
  return { renderer, backend: isWebGPU ? "webgpu" : "webgl", reason };
}
