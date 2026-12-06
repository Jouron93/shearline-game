import { defineConfig } from "@playwright/test";

/**
 * Two-browser end-to-end tests against a running server (127.0.0.1:2567) and Vite dev client
 * (127.0.0.1:5173). Full Chromium with WebGPU flags; three.js falls back to WebGL 2 when the
 * adapter is unavailable, and the test records which backend ran.
 */
export default defineConfig({
  testDir: ".",
  testMatch: /.*\.e2e\.ts/,
  timeout: 120_000,
  retries: 0,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:5173",
    headless: true,
    // Fake microphones so duo voice can connect between the two pages without a prompt.
    permissions: ["microphone"],
    launchOptions: {
      args: ["--enable-unsafe-webgpu", "--ignore-gpu-blocklist", "--headless=new", "--use-angle=default", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
    },
    screenshot: "only-on-failure",
  },
});
