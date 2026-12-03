// Demo sayfalarının ortak iskeleti. Yalnız Node'un kendi paketleri.
// Her demo kendi sürecinde, kendi portunda çalışır; demolar birbirini bilmez.
import type { ChildProcess } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { githubKaynakHttp } from "./kaynak.ts";
import { durdur, kabukta, tarayiciAc } from "./surec.mjs";

export const ORTAK = dirname(fileURLToPath(import.meta.url));
export const REPO = join(ORTAK, "..", "..");

export interface Satir {
  /** Canlı ışık için ad; `say(key)` ile yanar. */
  key?: string;
  veri: string;
  kimden: string;
}
export interface Tanim {
  id: string;
  port: number;
  /** "M2" */
  kod: string;
  baslik: string;
  ozet: string;
  girdiler: Satir[];
  ciktilar: Satir[];
  /** Diğer modüllerin yerine ne konduğu: tek, dürüst bir paragraf. */
  sahte: string;
}
export interface DemoOptions {
  dizin: string;
  tanim: Tanim;
  /** Sayfadaki düğmeler: POST /action/<ad> */
  eylemler?: Record<string, (args: Record<string, unknown>) => unknown>;
  /** Sayfaya ek bilgi (adresler, QR...). */
  ek?: () => unknown;
}
export interface Demo {
  /** Bir girdi ya da çıktı satırında sayaç artar. */
  say(key: string, ornek?: unknown, n?: number): void;
  /** Sayfaya canlı veri. */
  yayinla(tur: string, veri: unknown): void;
  kapaninca(fn: () => void): void;
}

const TIPLER: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
};

function govde(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((ok) => {
    let s = "";
    req.on("data", (c) => (s += c));
    req.on("end", () => {
      try { ok(JSON.parse(s || "{}")); } catch { ok({}); }
    });
  });
}

export async function demoBaslat(o: DemoOptions): Promise<Demo> {
  const { tanim } = o;
  const port = Number(process.env.DEMO_PORT ?? tanim.port);
  const dinleyen = new Set<import("node:http").ServerResponse>();
  const sayac: Record<string, { n: number; ornek?: unknown }> = {};
  const temizlik: (() => void)[] = [];

  const yayinla = (tur: string, veri: unknown) => {
    const m = `data: ${JSON.stringify({ tur, veri })}\n\n`;
    for (const r of dinleyen) r.write(m);
  };
  const sayacTimer = setInterval(() => yayinla("sayac", sayac), 300);

  const server = createServer(async (req, res) => {
    const yol = new URL(req.url ?? "/", "http://x").pathname;
    if (await githubKaynakHttp(req, res, yol)) return;
    const json = (v: unknown, durum = 200) => res.writeHead(durum, { "Content-Type": TIPLER[".json"]!, "Cache-Control": "no-store" }).end(JSON.stringify(v ?? { ok: true }));
    if (req.method === "POST") {
      // Başka bir web sayfası bu demoya komut gönderemesin.
      const origin = req.headers.origin;
      if (origin && new URL(origin).host !== req.headers.host) return json({ ok: false }, 403);
      const fn = o.eylemler?.[yol.replace("/action/", "")];
      if (!fn) return json({ ok: false, error: "bilinmeyen eylem" }, 404);
      try {
        return json(await fn(await govde(req)));
      } catch (e) {
        return json({ ok: false, error: String(e) }, 500);
      }
    }
    if (yol === "/info") {
      return json({ tanim, ek: o.ek?.() });
    }
    if (yol === "/events") {
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
      res.write("\n");
      dinleyen.add(res);
      req.on("close", () => dinleyen.delete(res));
      return;
    }
    const ad = yol === "/" ? "sayfa.html" : yol.slice(1);
    if (!/^[\w.-]+$/.test(ad)) return res.writeHead(404).end();
    const dosya = [join(o.dizin, ad), join(ORTAK, ad)].find((f) => existsSync(f) && TIPLER[extname(f)]);
    if (!dosya) return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": TIPLER[extname(dosya)]!, "Cache-Control": "no-store" }).end(readFileSync(dosya));
  });

  // Yalnız bu bilgisayar: yönetim sayfası ağa açılmaz.
  await new Promise<void>((ok, fail) => {
    server.once("error", (e: NodeJS.ErrnoException) => {
      if (e.code !== "EADDRINUSE") return fail(e);
      console.error(`\n${tanim.kod} demosu zaten açık (port ${port} kullanımda).\nÖnce eski demo penceresini kapatın (Ctrl+C), sonra bunu yeniden açın.\n`);
      process.exit(1);
    });
    server.listen(port, "127.0.0.1", () => ok());
  });
  const adres = `http://localhost:${port}`;
  console.log(`\n${tanim.baslik}\nSunum sayfası: ${adres}\nKapatmak için Ctrl+C\n`);
  if (process.env.DEMO_OPEN === "1") tarayiciAc(adres);

  const kapat = () => {
    clearInterval(sayacTimer);
    for (const f of temizlik) try { f(); } catch { /* kapanırken */ }
    process.exit(0);
  };
  process.on("SIGINT", kapat);
  process.on("SIGTERM", kapat);
  process.on("SIGHUP", kapat);

  return {
    say(key, ornek, n = 1) {
      const s = (sayac[key] ??= { n: 0 });
      s.n += n;
      if (ornek !== undefined) s.ornek = ornek;
    },
    yayinla,
    kapaninca: (fn) => temizlik.push(fn),
  };
}

/** Modülün kendi komutunu (kendi sahte sunucusu, kendi sayfası) alt süreç olarak açar. */
export function modulSureci(demo: Demo, klasor: string, komut: string, env: Record<string, string> = {}): ChildProcess {
  const p = kabukta(komut, { cwd: join(REPO, klasor), env: { ...process.env, NO_COLOR: "1", ...env } });
  const gunluk = (c: Buffer) => {
    process.stdout.write(c);
    demo.yayinla("surec", c.toString().replace(/\x1b\[[0-9;]*m/g, ""));
  };
  p.stdout!.on("data", gunluk);
  p.stderr!.on("data", gunluk);
  demo.kapaninca(() => durdur(p));
  return p;
}
