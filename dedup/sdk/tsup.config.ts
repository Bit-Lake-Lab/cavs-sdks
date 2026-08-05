import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm", "cjs"],
  dts: true,
  sourcemap: true,
  clean: true,
  // es2022, not node18: nothing here is Node-specific, and pinning to a Node target
  // would suggest otherwise to anyone bundling this for an edge runtime.
  target: "es2022",
  outDir: "dist",
  splitting: false,
  shims: false,
});
