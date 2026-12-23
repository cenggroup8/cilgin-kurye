import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  root: "dev",
  publicDir: resolve("assets"),
  build: { target: "es2022" },
  server: { fs: { allow: [resolve(".")] } },
});
