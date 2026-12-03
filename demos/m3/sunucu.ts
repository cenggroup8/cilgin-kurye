// M3 demosu: M3'ün kendi sürüş sayfası (M3-physics-traffic/debug) gerçek fizik ve trafik koduyla.
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { demoBaslat, modulSureci } from "../ortak/kit.js";
import { SURUS_PORT as PORT, tanim } from "./tanim.js";
import { candidatePoints } from "../../M3-physics-traffic/test/traffic/bots/m1Rules.js";
import { toContractPoint } from "../../M3-physics-traffic/src/common/coords.js";
import { BASLANGIC, plan, Sehir } from "./sehir.js";

const adayKonumlari = [...candidatePoints(plan)].map(([id, p]) => ({ id, ...toContractPoint(p) }));

let sehir: Sehir | undefined;
const sayi = (v: unknown, lo: number, hi: number, d_: number) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d_);
const aday = (v: unknown) => Math.trunc(sayi(v, 0, plan.delivery_candidates.length - 1, 0));
const TURLER = ["road_work", "heavy_traffic", "accident", "puddle"] as const;
const demo = await demoBaslat({
  dizin: dirname(fileURLToPath(import.meta.url)),
  ek: () => ({ adres: `http://localhost:${PORT}/`, plan: { nodes: plan.nodes, segments: plan.segments, stores: plan.stores, buildings: plan.buildings, adaylar: adayKonumlari } }),
  eylemler: {
    ayar: (a) => {
      const y = sehir!.ayar;
      sehir!.ayarla({
        arac: Math.round(sayi(a.arac, 0, 60, y.arac)), aracHizi: sayi(a.aracHizi, 5, 20, y.aracHizi), yogunEtki: sayi(a.yogunEtki, 0, 1, y.yogunEtki),
        bot: Math.round(sayi(a.bot, 0, 8, y.bot)), beceri: sayi(a.beceri, 0, 1, y.beceri),
      });
      return { ok: true };
    },
    engel: (a) => {
      const segment = Math.trunc(sayi(a.segment, 0, 59, 0));
      if (a.tur === "sil") return { ok: sehir!.engelSil(segment) };
      const tur = TURLER.find((t) => t === a.tur);
      if (!tur) return { ok: false };
      sehir!.engelKoy(tur, segment, sayi(a.pos, 0, 1, 0.5));
      return { ok: true };
    },
    engelTemizle: () => { sehir!.engelTemizle(); return { ok: true }; },
    rota: (a) => sehir!.rotaBul(Math.trunc(sayi(a.takim, 0, 3, 0)), aday(a.aday)),
    durdur: () => { sehir!.durdu = !sehir!.durdu; return { ok: true, durdu: sehir!.durdu }; },
    bastan: () => { sehir!.engeller = []; sehir!.ayar = { ...BASLANGIC }; sehir!.durdu = false; sehir!.kur(); return { ok: true, ayar: sehir!.ayar }; },
  },
  tanim,
});
modulSureci(demo, "M3-physics-traffic", `npx vite debug --port ${PORT} --strictPort`);

sehir = new Sehir((metin, sinif = "") => demo.yayinla("olay", { metin, sinif }));
const basla = performance.now();
let tik = 0;
let sonYayin = 0;
const dongu = setInterval(() => {
  const gereken = Math.floor(((performance.now() - basla) * 30) / 1000);
  // Bilgisayar uyuduysa birikmiş tikleri atla.
  if (gereken - tik > 90) tik = gereken - 1;
  while (tik < gereken) { tik++; sehir!.adim(); }
  if (performance.now() - sonYayin > 90) {
    sonYayin = performance.now();
    demo.yayinla("sehir", sehir!.durum());
  }
}, 8);
demo.kapaninca(() => clearInterval(dongu));
