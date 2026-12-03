// Builds the phone page into dist/ (M4-3 skeleton). M2 serves these files in the real game.
//   npm run build
import { copyFile, cp, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { build } from "esbuild";
import { BUILD_OPTIONS, ROOT } from "./esbuild-options.ts";

const out = join(ROOT, "dist");
await mkdir(out, { recursive: true });
await build({ ...BUILD_OPTIONS, outdir: out, minify: true, sourcemap: true });
for (const file of ["index.html", "manifest.webmanifest"]) {
  await copyFile(join(ROOT, file), join(out, file));
}
for (const file of ["cilgin-kurye.svg", "cilgin-kurye-192.png", "cilgin-kurye-512.png", "city_plan.json"]) {
  await copyFile(join(ROOT, "assets", file), join(out, file));
}
await cp(join(ROOT, "assets", "models"), join(out, "models"), { recursive: true });
console.log(`Built the phone page into ${out}`);
