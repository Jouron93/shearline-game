import { describe, expect, it, vi } from "vitest";
vi.mock("three/webgpu", () => ({}));
const { chooseBackend, fallbackUrl } = await import("../src/render/backend.js");

const hw = { present: true, vendor: "nvidia", architecture: "ampere", description: "" };
describe("chooseBackend", () => {
  it("defaults to WebGPU on a hardware adapter", () => {
    expect(chooseBackend({ param: null, sessionFallback: false, adapter: hw }).backend).toBe("webgpu");
  });
  it("honours ?renderer=webgl2 and ?renderer=webgpu", () => {
    expect(chooseBackend({ param: "webgl2", sessionFallback: false, adapter: hw })).toEqual({ backend: "webgl2", reason: "url" });
    expect(chooseBackend({ param: "WebGL", sessionFallback: false, adapter: hw }).backend).toBe("webgl2");
    expect(chooseBackend({ param: "webgpu", sessionFallback: true, adapter: null }).backend).toBe("webgpu");
  });
  it("falls back after a device loss earlier in the tab", () => {
    expect(chooseBackend({ param: null, sessionFallback: true, adapter: hw }).reason).toBe("device-lost-earlier");
  });
  it("falls back with no adapter or a software adapter", () => {
    expect(chooseBackend({ param: null, sessionFallback: false, adapter: null }).backend).toBe("webgl2");
    expect(chooseBackend({ param: null, sessionFallback: false, adapter: { present: false } }).backend).toBe("webgl2");
    expect(chooseBackend({ param: null, sessionFallback: false, adapter: { present: true, vendor: "google", architecture: "swiftshader" } }).reason).toBe("software-adapter");
    expect(chooseBackend({ param: null, sessionFallback: false, adapter: { present: true, isFallbackAdapter: true } }).backend).toBe("webgl2");
  });
});

describe("fallbackUrl", () => {
  it("forces WebGL2, auto-rejoins and drops the room id, keeping other params", () => {
    const u = new URL(fallbackUrl("http://h/?seed=s&room=abc&capture=1"));
    expect(u.searchParams.get("renderer")).toBe("webgl2");
    expect(u.searchParams.get("auto")).toBe("1");
    expect(u.searchParams.get("room")).toBeNull();
    expect(u.searchParams.get("seed")).toBe("s");
    expect(u.searchParams.get("capture")).toBe("1");
  });
});
