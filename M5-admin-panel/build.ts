import { copyFile } from 'node:fs/promises';
import { build } from 'esbuild';

await build({ entryPoints: ['src/main.ts'], bundle: true, format: 'esm', outdir: 'dist', loader: { '.woff2': 'dataurl' } });
await copyFile('index.html', 'dist/index.html');
for (const file of ['cilgin-kurye.svg', 'cilgin-kurye-192.png']) {
  await copyFile(new URL(`../assets/branding/${file}`, import.meta.url), `dist/${file}`);
}
