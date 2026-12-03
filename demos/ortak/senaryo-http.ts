import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { githubKaynakHttp } from "./kaynak.ts";
import type { senaryoMotoru } from "./senaryo.ts";

const assets = new Map([
  ["ortak.js", "text/javascript"], ["senaryolar.js", "text/javascript"],
  ["ortak.css", "text/css"], ["senaryolar.css", "text/css"],
]);

async function oku(req: IncomingMessage): Promise<Record<string, unknown>> {
  const parcalar: Buffer[] = [];
  let boyut = 0;
  for await (const parca of req) {
    boyut += parca.length;
    if (boyut > 16_384) throw new RangeError("Girdi çok büyük");
    parcalar.push(parca);
  }
  const veri: unknown = JSON.parse(Buffer.concat(parcalar).toString("utf8") || "{}");
  if (!nesne(veri)) throw new TypeError("Girdi bir nesne olmalı");
  return veri;
}

function nesne(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function senaryoHttp(motor: ReturnType<typeof senaryoMotoru<void>>) {
  return async (req: IncomingMessage, res: ServerResponse, yol: string): Promise<boolean> => {
    if (await githubKaynakHttp(req, res, yol)) return true;
    const dosya = yol.slice("/scenario-assets/".length);
    const tip = yol.startsWith("/scenario-assets/") && assets.get(dosya);
    if (tip && req.method === "GET") {
      const icerik = await readFile(new URL(dosya, import.meta.url));
      res.writeHead(200, { "Content-Type": `${tip}; charset=utf-8`, "Cache-Control": "no-store" }).end(icerik);
      return true;
    }
    if (yol !== "/action/senaryoListe" && yol !== "/action/senaryo") return false;

    const json = (durum: number, sonuc: unknown) => res.writeHead(durum, {
      "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store",
    }).end(JSON.stringify(sonuc));
    if (req.method !== "POST") {
      json(405, { ok: false, error: "POST gerekli" });
    } else if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) {
      json(403, { ok: false, error: "Geçersiz kaynak" });
    } else if (yol === "/action/senaryoListe") {
      json(200, motor.liste());
    } else {
      let veri: Record<string, unknown>;
      try {
        veri = await oku(req);
      } catch {
        json(400, { ok: false, error: "Geçersiz senaryo girdisi" });
        return true;
      }
      try {
        json(200, await motor.calistir(undefined, String(veri.id), nesne(veri.a) ? veri.a : undefined, nesne(veri.b) ? veri.b : undefined));
      } catch (error) {
        json(500, { ok: false, error: error instanceof Error ? error.message : String(error) });
      }
    }
    return true;
  };
}
