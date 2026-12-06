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
export declare const FALLBACK_KEY = "shearline.renderer.fallback";
export interface AdapterFacts {
    present: boolean;
    isFallbackAdapter?: boolean | undefined;
    vendor?: string | undefined;
    architecture?: string | undefined;
    description?: string | undefined;
}
export declare function chooseBackend(opts: {
    param: string | null;
    sessionFallback: boolean;
    adapter: AdapterFacts | null;
}): {
    backend: Backend;
    reason: string;
};
/** URL to reload into after a WebGPU device loss: same params, forced WebGL2, auto-rejoin. */
export declare function fallbackUrl(href: string): string;
/**
 * Builds and initialises the renderer with automatic fallback: WebGPU init failure retries on
 * WebGL2 in place; a WebGPU device loss after init reloads the page on WebGL2 (a lost device
 * cannot be rebuilt in place). `prepare` runs before init on every renderer created.
 */
export declare function createRenderer(params: ConstructorParameters<typeof THREE.WebGPURenderer>[0], prepare: (r: THREE.WebGPURenderer) => void): Promise<{
    renderer: THREE.WebGPURenderer;
    backend: "webgpu" | "webgl";
    reason: string;
}>;
//# sourceMappingURL=backend.d.ts.map