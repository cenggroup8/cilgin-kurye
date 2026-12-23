import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { setTimeout } from "node:timers/promises";
import { durdur, portAcik, tarayiciAc } from "./ortak/surec.mjs";

const baslangicYollari = {
  m3: "/#senaryolar",
  m4: "/#senaryolar",
  m5: "/demo",
};

export async function siteBaslat(demolar, baslat, tarayici) {
  const port = Number(process.env.DEMO_SITE_PORT ?? 7300);
  if (!Number.isInteger(port) || port < 1 || port > 65526) {
    throw new RangeError("Demo sitesi için 1–65526 arasında bir başlangıç portu seçin.");
  }
  const siteAdresi = `http://127.0.0.1:${port}`;
  const sitePortlari = Array.from({ length: 10 }, (_, i) => port + i);
  const dolu = await Promise.all(sitePortlari.map(async (p) => await portAcik(p) ? p : null));
  if (dolu.some((p) => p !== null)) {
    throw new Error(`Bu demo portları kullanımda: ${dolu.filter((p) => p !== null).join(", ")}. DEMO_SITE_PORT ile başka bir başlangıç portu seçin.`);
  }

  const moduller = Object.entries(demolar).map(([id, { ad }], index) => {
    const modulPortu = port + index + 1;
    return { id, ad, port: modulPortu, adres: `http://127.0.0.1:${modulPortu}${baslangicYollari[id] ?? "/"}` };
  });
  const [sayfa, logo] = await Promise.all([
    readFile(new URL("./site.html", import.meta.url)),
    readFile(new URL("../assets/branding/cilgin-kurye-192.png", import.meta.url)),
  ]);
  const dosyalar = new Map([
    ["/", ["text/html; charset=utf-8", sayfa]],
    ["/moduller.json", ["application/json; charset=utf-8", JSON.stringify(moduller)]],
    ["/logo.png", ["image/png", logo]],
  ]);
  const site = createServer((req, res) => {
    const dosya = dosyalar.get(req.url?.split("?")[0]);
    if (req.method !== "GET" || !dosya) return res.writeHead(404).end();
    const [tip, govde] = dosya;
    res.writeHead(200, { "Content-Type": tip, "Cache-Control": "no-store" }).end(govde);
  });

  const surecler = [];
  const kontrol = new AbortController();
  function kapat() {
    if (kontrol.signal.aborted) return;
    kontrol.abort();
    for (const surec of surecler) durdur(surec);
    site.close();
  }
  function modulKapandi(id, sebep) {
    if (kontrol.signal.aborted) return;
    console.error(`${id.toUpperCase()} kapandı (${sebep}).`);
    process.exitCode = 1;
    kapat();
  }

  const dinliyor = once(site, "listening");
  site.listen(port, "127.0.0.1");
  await dinliyor;
  for (const sinyal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sinyal, kapat);
  try {
    for (const { id, port: modulPortu } of moduller) {
      const surec = baslat(id, { DEMO_PORT: String(modulPortu), DEMO_OPEN: "0",
        M2_PORT: String(port + 7), BOARD_PORT: String(port + 8), DEMO_GAME_PORT: String(port + 9) }, modulPortu);
      surecler.push(surec);
      surec.once("error", (hata) => modulKapandi(id, hata.message));
      surec.once("exit", (kod, sinyal) => modulKapandi(id, sinyal ?? kod));
    }
    const bekleyen = new Set(moduller);
    for (let deneme = 0; deneme < 80 && bekleyen.size; deneme++) {
      if (kontrol.signal.aborted) return;
      await Promise.all([...bekleyen].map(async (modul) => {
        const cevap = await fetch(modul.adres, { signal: AbortSignal.timeout(500) }).catch(() => null);
        await cevap?.body?.cancel().catch(() => {});
        if (cevap?.ok) bekleyen.delete(modul);
      }));
      if (bekleyen.size) await setTimeout(250);
    }
    if (kontrol.signal.aborted) return;
    if (bekleyen.size) throw new Error(`Hazır olmayan demolar: ${[...bekleyen].map(({ id }) => id.toUpperCase()).join(", ")}.`);
    console.log(`\nÇılgın Kurye demo sitesi: ${siteAdresi}\nKapatmak için Ctrl+C\n`);
    if (tarayici) tarayiciAc(siteAdresi);
  } catch (hata) {
    kapat();
    throw hata;
  }
}
