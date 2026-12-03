import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { parseArgs } from 'node:util';
import { senaryoHttp } from '../../../demos/ortak/senaryo-http.ts';
import { m5Senaryolari } from './comparisons.ts';
import { attachFakeServer } from './fakeServer.ts';

// One command for every M5 package: `npm run fake-server` (M5-2, #49).
// It serves the built admin page and the fake server on the same port.
//   POST /fake/disconnect       drops the admin connection (the page reconnects)
//   POST /fake/board?on=0|1      board link lost or back
// Demo page (M5-2): the admin page next to a panel that shows each input and its output.
//   GET  /demo                  the demo page (demo.html)
//   GET  /fake/events           what goes in and out of the admin link (server-sent events)
//   POST /fake/cmd              {name, args}: a command as if the admin page sent it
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

// --- the feed of the demo page --------------------------------------------------------

const listeners = new Set<ServerResponse>();
let lastState = 0;

function emit(event: Record<string, unknown>) {
  const line = `data: ${JSON.stringify(event)}\n\n`;
  for (const res of listeners) res.write(line);
}

/** Metrics the demo page draws: network of every player, scores and the board link. */
const CHARTED = /^(net\.\d+\.(ping_ms|loss_pct)|score\.\d+|board\.delay_ms)$/;

function onTraffic(direction: 'in' | 'out', message: unknown) {
  if (listeners.size === 0) return;
  const m = message as { t?: string; [key: string]: unknown };
  if (direction === 'out' && m.t === 'state') {
    // Ten states per second: the page gets a short summary once per second.
    const now = Date.now();
    if (now - lastState < 1000) return;
    lastState = now;
    const s = m.state as { phase: string; timeLeftSeconds: number; obstacles: unknown[]; players: { fallen: boolean }[] };
    return emit({ kind: 'state', phase: s.phase, timeLeft: s.timeLeftSeconds, obstacles: s.obstacles.length,
      fallen: s.players.filter((p) => p.fallen).length });
  }
  if (direction === 'out' && m.t === 'metrics') {
    const samples = (m.samples as { name: string; time: number; value: number }[]).filter((x) => CHARTED.test(x.name));
    return emit({ kind: 'metrics', samples });
  }
  // Long lists are sent as their length.
  const short: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(m)) {
    if (key === 'state') short.state = '{…}';
    else short[key] = Array.isArray(value) ? `[${value.length}]` : value;
  }
  emit({ kind: 'message', direction, message: short });
}

async function body(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

const karsilastirma = senaryoHttp(m5Senaryolari);
const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  try {
    if (await karsilastirma(req, res, url.pathname)) return;
  } catch {
    return res.writeHead(500).end();
  }
  if (req.method === 'POST' && url.pathname === '/fake/disconnect') {
    emit({ kind: 'demo', text: 'Admin bağlantısı koparıldı' });
    fake.drop();
    return res.writeHead(204).end();
  }
  if (req.method === 'POST' && url.pathname === '/fake/board') {
    fake.setBoardConnected(url.searchParams.get('on') !== '0');
    return res.writeHead(204).end();
  }
  if (req.method === 'POST' && url.pathname === '/fake/cmd') {
    try {
      const { name, args } = await body(req) as { name?: unknown; args?: unknown };
      if (typeof name !== 'string') throw new Error('name');
      emit({ kind: 'message', direction: 'in', source: 'demo', message: { t: 'cmd', name, args } });
      const result = fake.command(name, typeof args === 'object' && args !== null ? args as Record<string, unknown> : undefined);
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(result));
    } catch {
      return res.writeHead(400).end();
    }
  }
  if (url.pathname === '/fake/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(`data: ${JSON.stringify({ kind: 'hello', phase: fake.phase, params: fake.snapshot().params })}\n\n`);
    listeners.add(res);
    req.on('close', () => listeners.delete(res));
    return;
  }
  if (url.pathname === '/demo' || url.pathname === '/demo/senaryolar') {
    const file = url.pathname === '/demo' ? './demo.html' : './comparisons.html';
    const page = await readFile(new URL(file, import.meta.url));
    return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page);
  }
  const file = files.get(url.pathname);
  if (!file) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': file.type }).end(file.body);
});

const fake = attachFakeServer(server, { seed: Number(values.seed), phase: values.lobby ? 'lobby' : 'playing', loop: true, onTraffic });
const port = Number(values.port);
server.listen(port, '127.0.0.1', () => {
  console.log(`Fake server: http://localhost:${port}`);
  console.log(`Demo page (input and output): http://localhost:${port}/demo`);
});
