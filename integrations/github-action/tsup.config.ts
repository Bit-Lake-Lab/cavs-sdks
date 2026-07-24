import { defineConfig } from "tsup";

// A GitHub Action must ship a single, self-contained entry point, so bundle
// every dependency (only node: builtins stay external).
export default defineConfig({
  entry: ["src/index.ts"],
  format: ["cjs"],
  target: "node20",
  outDir: "dist",
  clean: true,
  minify: true,
  splitting: false,
  sourcemap: false,
  dts: false,
  noExternal: [/.*/],
});
