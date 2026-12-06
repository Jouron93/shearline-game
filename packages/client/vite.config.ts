import { defineConfig } from "vite";

// Vendor split: three (renderer + TSL), Rapier (wasm inlined as base64 by -compat) and the
// network SDK change on different schedules from game code, so each gets its own cacheable chunk
// instead of one 1.4 MB "input" chunk shared by both pages.
const vendor = (id: string): string | undefined => {
  if (!id.includes("node_modules")) return undefined;
  if (id.includes("/three/examples/") || id.includes("/three/addons/")) return "three-addons";
  if (id.includes("/three/")) return "three";
  if (id.includes("@dimforge/rapier")) return "rapier";
  if (id.includes("colyseus") || id.includes("@colyseus")) return "net";
  return "vendor";
};

export default defineConfig({
  server: { host: "127.0.0.1", port: 5173, strictPort: true },
  preview: { host: "127.0.0.1", port: 4173, strictPort: true },
  build: {
    target: "es2022",
    sourcemap: true,
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      input: { shearline: "index.html", skyhook: "arena.html" },
      output: { manualChunks: vendor },
    },
  },
});
