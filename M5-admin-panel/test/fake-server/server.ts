import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { parseArgs } from 'node:util';
import { senaryoHttp } from '../../../demos/ortak/senaryo-http.ts';
import { m5Senaryolari } from './comparisons.ts';
import { attachFakeServer } from './fakeServer.ts';

// One command for every M5 package: `npm run fake-server` (M5-2, #49).
// It serves the built admin page and the fake server on the same port.
//   POST /fake/disconnect       drops the admin connection (the page reconnects)
//   POST /fake/board?on=0|1      board link lost or back
//   GET  /demo                  A/B comparisons and a link to the full admin panel
const { values } = parseArgs({
  options: {
    port: { type: 'string', default: process.env.M5_DEMO_PORT ?? '5175' },
    seed: { type: 'string', default: '396' },
    lobby: { type: 'boolean', default: false },
  },
});

const files = new Map(await Promise.all([
  ['/', 'index.html', 'text/html; charset=utf-8'],
  ['/main.js', 'main.js', 'text/javascript; charset=utf-8'],
  ['/main.css', 'main.css', 'text/css; charset=utf-8'],
  ['/cilgin-kurye-192.png', 'cilgin-kurye-192.png', 'image/png'],
  ['/cilgin-kurye.svg', 'cilgin-kurye.svg', 'image/svg+xml'],
].map(async ([path, name, type]) => [
  path, { body: await readFile(new URL(`../../dist/${name}`, import.meta.url)), type },
] as const)));

const karsilastirma = senaryoHttp(m5Senaryolari);
const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  try {
    if (await karsilastirma(req, res, url.pathname)) return;
  } catch {
    return res.writeHead(500).end();
  }
  if (req.method === 'POST' && url.pathname === '/fake/disconnect') {
    fake.drop();
    return res.writeHead(204).end();
  }
  if (req.method === 'POST' && url.pathname === '/fake/board') {
    fake.setBoardConnected(url.searchParams.get('on') !== '0');
    return res.writeHead(204).end();
  }
  if (url.pathname === '/demo' || url.pathname === '/demo/senaryolar') {
    const page = await readFile(new URL('./demo.html', import.meta.url));
    return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page);
  }
  const file = files.get(url.pathname);
  if (!file) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': file.type }).end(file.body);
});

const fake = attachFakeServer(server, { seed: Number(values.seed), phase: values.lobby ? 'lobby' : 'playing', loop: true });
const port = Number(values.port);
server.listen(port, '127.0.0.1', () => {
  console.log(`Fake server: http://localhost:${port}`);
  console.log(`Demo page (A/B scenarios): http://localhost:${port}/demo`);
});
