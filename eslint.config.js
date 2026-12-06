import js from "@eslint/js";
import tseslint from "typescript-eslint";

const probeGlobals = { process: "readonly", console: "readonly", Buffer: "readonly", document: "readonly", window: "readonly", navigator: "readonly", MediaRecorder: "readonly" };

export default tseslint.config(
  { ignores: ["**/dist/**", "**/dist-types/**", "**/node_modules/**", "assets/**", "tools/blender/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      "no-console": ["warn", { allow: ["warn", "error", "info"] }],
    },
  },
  {
    // Headless probes: Node scripts that evaluate browser code in a page and print a report.
    files: ["tools/**/*.mjs"],
    languageOptions: { globals: probeGlobals },
    rules: { "no-console": "off" },
  },
);
