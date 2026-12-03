import type { IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { senaryoHttp } from '../../../demos/ortak/senaryo-http.js';
import { m3Senaryolari } from '../comparisons.js';
import { toContractPoint } from '../../src/common/coords.js';
import { CITY_PLAN } from '../../test/fakes/cityPlan.js';
import { candidatePoints } from '../../test/traffic/bots/m1Rules.js';
import { runScenario, scenarios } from '../scenarios.js';
import { printScenario } from '../terminal.js';
import { BASLANGIC, Sehir } from './sehir.js';
import { tanim } from './tanim.js';

const karsilastirma = senaryoHttp(m3Senaryolari);
const PORT = Number(process.env.DEMO_PORT ?? tanim.port);
const root = fileURLToPath(new URL('../..', import.meta.url));
const { nodes, segments, stores, buildings, delivery_candidates: candidates } = CITY_PLAN;
const adaylar = [...candidatePoints(CITY_PLAN)].map(([id, point]) => ({ id, ...toContractPoint(point) }));
const info = {
  tanim,
  ek: { adres: '/debug/', plan: { nodes, segments, stores, buildings, adaylar } },
  scenarios: scenarios.map(({ name, code, title, functions }) => ({ name, code, title, functions })),
};
const obstacleTypes = ['road_work', 'heavy_traffic', 'accident', 'puddle'] as const;
const number = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

function applyAction(city: Sehir, action: string, args: Record<string, unknown>) {
  switch (action) {
    case 'ayar': {
      const current = city.ayar;
      city.ayarla({
        arac: Math.round(number(args.arac, 0, 60, current.arac)),
        aracHizi: number(args.aracHizi, 5, 20, current.aracHizi),
        yogunEtki: number(args.yogunEtki, 0, 1, current.yogunEtki),
        bot: Math.round(number(args.bot, 0, 8, current.bot)),
        beceri: number(args.beceri, 0, 1, current.beceri),
      });
      return { ok: true };
    }
    case 'engel': {
      const segment = Math.trunc(number(args.segment, 0, segments.length - 1, 0));
      if (args.tur === 'sil') return { ok: city.engelSil(segment) };
      const type = obstacleTypes.find((value) => value === args.tur);
      if (!type) return { ok: false };
      city.engelKoy(type, segment, number(args.pos, 0, 1, 0.5));
      return { ok: true };
    }
    case 'engelTemizle':
      city.engelTemizle();
      return { ok: true };
    case 'rota':
      return city.rotaBul(
        Math.trunc(number(args.takim, 0, stores.length - 1, 0)),
        Math.trunc(number(args.aday, 0, candidates.length - 1, 0)),
      );
    case 'durdur':
      city.durdu = !city.durdu;
      return { ok: true, durdu: city.durdu };
    case 'bastan':
      city.engeller = [];
      city.ayar = { ...BASLANGIC };
      city.durdu = false;
      city.kur();
      return { ok: true, ayar: city.ayar };
    default:
      return undefined;
  }
}

async function readAction(req: IncomingMessage): Promise<Record<string, unknown> | undefined> {
  let body = '';
  req.setEncoding('utf8');
  for await (const chunk of req) {
    if (body.length <= 2048) body += chunk;
  }
  if (body.length > 2048) return undefined;
  try {
    const value: unknown = JSON.parse(body || '{}');
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

function demoApi(): Plugin {
  return {
    name: 'm3-demo',
    configureServer(server) {
      const clients = new Set<ServerResponse>();
      let city: Sehir | undefined;
      let timer: ReturnType<typeof setInterval> | undefined;

      function send(client: ServerResponse, tur: string, veri: unknown) {
        if (!client.writableNeedDrain) client.write(`data: ${JSON.stringify({ tur, veri })}\n\n`);
      }
      function getCity() {
        return city ??= new Sehir((metin, sinif = '') => {
          for (const client of clients) send(client, 'olay', { metin, sinif });
        });
      }
      function subscribe(res: ServerResponse) {
        const simulation = getCity();
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
        clients.add(res);
        send(res, 'sehir', simulation.durum());

        if (!timer) {
          const start = performance.now();
          let tick = 0;
          let sentAt = 0;
          timer = setInterval(() => {
            const target = Math.floor((performance.now() - start) * 30 / 1000);
            if (target - tick > 90) tick = target - 1;
            while (tick < target) {
              tick++;
              simulation.adim();
            }
            if (tick - sentAt >= 3) {
              sentAt = tick;
              const snapshot = simulation.durum();
              for (const client of clients) send(client, 'sehir', snapshot);
            }
          }, 16);
        }
        res.once('close', () => {
          clients.delete(res);
          if (clients.size === 0) {
            clearInterval(timer);
            timer = undefined;
          }
        });
      }

      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0] ?? '/';
        void karsilastirma(req, res, path).then((handled) => {
          if (!handled) next();
        }).catch(next);
      });

      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0] ?? '/';
        if (path === '/' && req.method === 'GET') {
          req.url = '/demo/web/index.html';
          return next();
        }

        const action = path.startsWith('/action/');
        const scenarioRequest = path.startsWith('/scenarios/');
        if (!action && !scenarioRequest && path !== '/events' && path !== '/info') return next();

        const json = (status: number, value: unknown) => res.writeHead(status, {
          'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
        }).end(JSON.stringify(value));
        const hosts = [`127.0.0.1:${PORT}`, `localhost:${PORT}`];
        const host = req.headers.host ?? '';
        if (!hosts.includes(host) || (req.headers.origin && req.headers.origin !== `http://${host}`)) {
          return json(403, { ok: false });
        }
        if (req.method !== (action ? 'POST' : 'GET')) return json(405, { ok: false });

        if (path === '/info') return json(200, info);
        if (path === '/events') return subscribe(res);
        if (scenarioRequest) {
          const scenario = scenarios.find(({ name }) => name === path.slice('/scenarios/'.length));
          if (!scenario) return json(404, { ok: false });
          const result = runScenario(scenario);
          printScenario(scenario, result, 'Web');
          return json(200, result);
        }

        void readAction(req).then((args) => {
          if (!args) return json(400, { ok: false });
          const result = applyAction(getCity(), path.slice('/action/'.length), args);
          return result === undefined ? json(404, { ok: false }) : json(200, result);
        }).catch(next);
      });
    },
  };
}

export default defineConfig({
  root,
  appType: 'mpa',
  cacheDir: `node_modules/.vite-demo-${PORT}`,
  clearScreen: false,
  plugins: [demoApi()],
  server: {
    host: '127.0.0.1', port: PORT, strictPort: true, open: process.env.DEMO_OPEN !== '0',
    ws: false, watch: null, fs: { allow: [root] },
  },
});
