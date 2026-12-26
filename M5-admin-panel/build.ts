import { copyFile } from 'node:fs/promises';
import { build } from 'esbuild';

// The logos of the teams go into the bundle too: the server sends only a fixed list of files.
await build({ entryPoints: ['src/main.ts'], bundle: true, format: 'esm', outdir: 'dist', loader: { '.woff2': 'dataurl', '.svg': 'dataurl', '.webp': 'dataurl' } });
await copyFile('index.html', 'dist/index.html');
for (const file of ['cilgin-kurye.svg', 'cilgin-kurye-192.png']) {
  await copyFile(new URL(`../M4-player-client/assets/${file}`, import.meta.url), `dist/${file}`);
}
