import * as THREE from "three/webgpu";
export declare function numberAtlasLayout(count: number): {
    cols: number;
    rows: number;
    stride: number;
    width: number;
    height: number;
};
/** UV rectangle [u0, v0, u1, v1] of cell `i` (flipY texture: v = 1 is the canvas top). */
export declare function numberCellUv(i: number, count: number): [number, number, number, number];
export declare function numberAtlas(hues: number[]): THREE.CanvasTexture;
//# sourceMappingURL=number-atlas.d.ts.map