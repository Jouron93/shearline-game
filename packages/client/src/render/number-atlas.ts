import * as THREE from "three/webgpu";

/**
 * Big painted numbers: the callout "HOT ROOF 12" has a 12 painted on that roof. All of them share
 * one canvas atlas (one 256 px cell per roof, each drawn and clipped exactly as its own canvas
 * was, with a transparent gutter so mipmaps do not bleed a neighbour in), so the numbers are one
 * mesh and one draw instead of one per roof.
 */
const NUMBER_CELL = 256;
const NUMBER_GUTTER = 16;
export function numberAtlasLayout(count: number): { cols: number; rows: number; stride: number; width: number; height: number } {
  const cols = Math.max(1, Math.ceil(Math.sqrt(count)));
  const rows = Math.max(1, Math.ceil(count / cols));
  const stride = NUMBER_CELL + NUMBER_GUTTER * 2;
  return { cols, rows, stride, width: cols * stride, height: rows * stride };
}
/** UV rectangle [u0, v0, u1, v1] of cell `i` (flipY texture: v = 1 is the canvas top). */
export function numberCellUv(i: number, count: number): [number, number, number, number] {
  const { cols, stride, width, height } = numberAtlasLayout(count);
  const x0 = (i % cols) * stride + NUMBER_GUTTER;
  const y0 = Math.floor(i / cols) * stride + NUMBER_GUTTER;
  return [x0 / width, 1 - (y0 + NUMBER_CELL) / height, (x0 + NUMBER_CELL) / width, 1 - y0 / height];
}
export function numberAtlas(hues: number[]): THREE.CanvasTexture {
  const { cols, stride, width, height } = numberAtlasLayout(hues.length);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, width, height);
  ctx.font = "bold 200px 'Barlow Condensed', Impact, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  hues.forEach((hue, i) => {
    const x0 = (i % cols) * stride + NUMBER_GUTTER;
    const y0 = Math.floor(i / cols) * stride + NUMBER_GUTTER;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, NUMBER_CELL, NUMBER_CELL);
    ctx.clip();
    ctx.fillStyle = `hsla(${hue * 360}, 80%, 60%, 0.85)`;
    ctx.fillText(String(i + 1), x0 + 128, y0 + 136);
    ctx.restore();
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
