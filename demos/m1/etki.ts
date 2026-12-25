// "Bu ayar neyi değiştirir?" grafikleri. Her grafik, gerçek M1 sınıflarının ayrı bir kopyasını
// bir kez şimdiki, bir kez yeni değerle çalıştırarak üretilir. Oyuna dokunmaz.
import { Deliveries, candidatePositions } from "../../M1-game-server/src/delivery/index.js";
import type { DeliveryCityPlan } from "../../M1-game-server/src/delivery/index.js";
import { ObstacleList } from "../../M1-game-server/src/hazards/obstacles.js";
import { Roads } from "../../M1-game-server/src/hazards/roads.js";
import { Spawner } from "../../M1-game-server/src/hazards/spawner.js";
import { SeededRng } from "../../M1-game-server/src/loop/rng.js";
import { Penalties } from "../../M1-game-server/src/hazards/penalties.js";
import { Quakes } from "../../M1-game-server/src/hazards/quakes.js";
import { Match, TICKS_PER_SECOND } from "../../M1-game-server/src/match/match.js";
import { FakeRng } from "../../M1-game-server/test/delivery-fakes.js";

type Oku = (ad: string) => number;

export type Etki =
  | { tur: "cizgi" | "cubuk"; baslik: string; birim: string; xAd?: string; x: string[]; seriler: { ad: string; d: number[] }[]; not: string }
  | { tur: "sure"; baslik: string; simdi: number; yeni: number; enCok: number; not: string }
  | { tur: "alan"; baslik: string; simdi: number; yeni: number; not: string };

export function etkiHesapla(plan: DeliveryCityPlan, simdiOku: Oku, ad: string, deger: number, insanSayisi: number): Etki | null {
  const yeniOku: Oku = (x) => (x === ad ? deger : simdiOku(x));
  const depo = plan.stores[0]!.pickup;
  const atDepo = { id: 0, team: 0, x: depo.x, z: depo.z, speed: 0, fallen: false };
  const teslimat = (oku: Oku, tohum = 7) => {
    const d = new Deliveries({ plan, params: { get: oku }, rng: new FakeRng(tohum) });
    d.addPlayer(0, 0);
    return d;
  };
  const ikili = (f: (oku: Oku) => number[]) => [{ ad: "şimdiki değer", d: f(simdiOku) }, { ad: "yeni değer", d: f(yeniOku) }];

  if (ad === "game.delivery_base" || ad === "game.delivery_bonus") {
    const sureler = [10, 20, 30, 40, 50, 60, 70, 80, 90];
    return {
      tur: "cizgi", baslik: "Bir teslimat kaç puan eder?", birim: "puan", xAd: "s yol", x: sureler.map(String),
      seriler: ikili((oku) => sureler.map((s) => {
        const olay = teslimat(oku).update(0, [atDepo], () => ({ team: 0, times_s: { "0": s } }))[0];
        return olay?.type === "picked_up" ? olay.points : 0;
      })),
      not: "Yatay eksen: adrese beklenen yol süresi (saniye). Puanı paketin alındığı anda gerçek teslimat kodu hesaplar.",
    };
  }
  const oyuncu = /^players\.(\d)\.far_chance$/.exec(ad);
  if (oyuncu) {
    const no = Number(oyuncu[1]);
    const tablo = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [String(i), 10 + i * 10]));
    return {
      tur: "cubuk", baslik: `Oyuncu ${no}: 300 pakette adres seçimi`, birim: "%", x: ["yakın yarıdan", "uzak yarıdan"],
      seriler: ikili((oku) => {
        const rng = new FakeRng(11);
        let uzak = 0;
        for (let i = 0; i < 300; i++) {
          const d = new Deliveries({ plan, params: { get: oku }, rng });
          d.addPlayer(no, 0);
          const olay = d.update(0, [{ ...atDepo, id: no }], () => ({ team: 0, times_s: tablo }))[0];
          if (olay?.type === "picked_up" && olay.far) uzak++;
        }
        return [Math.round((100 * (300 - uzak)) / 300), Math.round((100 * uzak) / 300)];
      }),
      not: "Gerçek adres seçme kodu 300 kez çalıştırıldı; aynı rastgele sayı dizisiyle.",
    };
  }
  if (ad === "game.delivery_radius_m") {
    const nokta = candidatePositions(plan).get(0)!;
    const sinir = (oku: Oku) => {
      let en = 0;
      for (let m = 0; m <= 20; m += 0.25) {
        const d = teslimat(oku);
        d.update(0, [atDepo], () => ({ team: 0, times_s: { "0": 30 } }));
        if (d.update(30, [{ ...atDepo, x: nokta.x + m, z: nokta.z }], () => ({ team: 0, times_s: {} })).some((e) => e.type === "delivered")) en = m;
      }
      return en;
    };
    return { tur: "alan", baslik: "Adrese ne kadar yaklaşınca teslim sayılır?", simdi: sinir(simdiOku), yeni: sinir(yeniOku), not: "Motor her mesafede durdurulup gerçek teslimat koduna soruldu." };
  }
  if (ad === "game.penalty_s") {
    const bekle = (oku: Oku) => {
      const c = new Penalties({ params: { get: oku }, clock: { clockRunning: true } });
      c.onFall(0);
      let tik = 1;
      while (c.tick().length === 0 && tik < 100000) tik++;
      return tik / TICKS_PER_SECOND;
    };
    return { tur: "sure", baslik: "Düşen oyuncu kaç saniye bekler?", simdi: bekle(simdiOku), yeni: bekle(yeniOku), enCok: 15, not: "Gerçek ceza kodu, “motoru kaldır” diyene kadar tik tik çalıştırıldı." };
  }
  const engel = /^obstacles\.(\w+)\.duration_s$/.exec(ad);
  if (engel) {
    const kal = (oku: Oku) => {
      const l = new ObstacleList({ params: { get: oku }, clock: { clockRunning: true } });
      l.add({ type: engel[1] as "puddle", segment: 0, lane: 0, pos: 0.5 });
      let tik = 0;
      while (l.items.length && tik < 100000) { l.tick(); tik++; }
      return tik / TICKS_PER_SECOND;
    };
    return { tur: "sure", baslik: "Engel yolda kaç saniye kalır?", simdi: kal(simdiOku), yeni: kal(yeniOku), enCok: 180, not: "Gerçek engel listesi, engel kendiliğinden kalkana kadar çalıştırıldı. Yeni değer, sonradan konan engellerde geçerlidir." };
  }
  const sikilik = /^obstacles\.(\w+)\.rate_per_min$/.exec(ad);
  if (sikilik) {
    // Gerçek rastgele engel kodu, sabit tohumla 10 dakika oyun süresi koşar; her dakikanın sonunda toplam kaç engel çıkmış.
    const DAKIKA = 10;
    const say = (oku: Oku) => {
      const l = new ObstacleList({ params: { get: oku }, clock: { clockRunning: true } });
      const s = new Spawner({ params: { get: oku }, roads: new Roads(plan), obstacles: l, riders: () => [] });
      const r = new SeededRng(396);
      const rng = { next: () => r.nextFloat() };
      let n = 0;
      const toplam: number[] = [];
      for (let t = 1; t <= DAKIKA * 60 * TICKS_PER_SECOND; t++) {
        n += s.tick(rng).filter((o) => o.type === sikilik[1]).length;
        l.tick();
        if (t % (60 * TICKS_PER_SECOND) === 0) toplam.push(n);
      }
      return toplam;
    };
    return {
      tur: "cizgi", baslik: "Bu engel 10 dakikada toplam kaç kez çıkar?", birim: "engel", xAd: "oyun dakikası", x: Array.from({ length: DAKIKA }, (_, i) => String(i + 1)),
      seriler: ikili(say),
      not: "Gerçek rastgele engel kodu, sabit tohumla 10 oyun dakikası çalıştırıldı (yakınlarında oyuncu yokmuş gibi). Gerçek oyunda oyuncuya yakın yerler elenir, bu yüzden sayı biraz daha düşük olabilir.",
    };
  }
  const deprem = (oku: Oku, engeller = new ObstacleList({ params: { get: oku }, clock: { clockRunning: true } })) => new Quakes({
    params: { get: oku }, clock: { clockRunning: true }, plan, board: { connected: false, vibrate: () => false },
    players: () => [], obstacles: engeller, penalties: { onFall: () => false },
  });
  if (ad === "quake.strength" || ad === "quake.radius_per_mag_m") {
    const gucler = [2, 4, 6, 8, 10];
    return {
      tur: "cizgi", baslik: "Deprem alanının yarıçapı ne olur?", birim: "m", xAd: "güç", x: gucler.map(String),
      seriler: ikili((oku) => gucler.map((g) => deprem(oku).radiusOf(g, 4))),
      not: "Yatay eksen: depremin gücü. Yarıçapı gerçek deprem kodu hesaplar. Bütün şehir seçilirse yarıçap sabittir.",
    };
  }
  if (ad === "quake.duration_s") {
    const sur = (oku: Oku) => {
      const q = deprem(oku);
      q.request(5, 4, "admin");
      let tik = 0;
      while (q.active && tik < 100000) { q.tick(); tik++; }
      return tik / TICKS_PER_SECOND;
    };
    return { tur: "sure", baslik: "Deprem kaç saniye sürer?", simdi: sur(simdiOku), yeni: sur(yeniOku), enCok: 20, not: "Gerçek deprem kodu, deprem bitene kadar tik tik çalıştırıldı." };
  }
  if (ad === "quake.road_close_s") {
    const kal = (oku: Oku) => {
      const l = new ObstacleList({ params: { get: oku }, clock: { clockRunning: true } });
      const q = deprem(oku, l);
      q.request(10, -1, "admin"); // -1: bütün şehir
      // Yollar deprem sürerken tek tek kapanır, sonra tek tek açılır: her birinin kapalı kaldığı süre toplanır.
      const kapandi = new Set<number>();
      let kapaliTik = 0;
      for (let tik = 0; (q.active || l.items.length) && tik < 200000; tik++) {
        q.tick();
        for (const o of l.items) if (o.type === "road_work") { kapandi.add(o.id); kapaliTik++; }
        l.tick();
      }
      return kapandi.size ? kapaliTik / kapandi.size / TICKS_PER_SECOND : 0;
    };
    return { tur: "sure", baslik: "Depremin kapattığı yol ortalama kaç saniye kapalı kalır?", simdi: kal(simdiOku), yeni: kal(yeniOku), enCok: 180, not: "Gerçek deprem ve engel kodu, bütün şehri kapsayan bir depremde yollar açılana kadar çalıştırıldı. Her yol, ayarın yarısı ile bir buçuk katı arasında kapalı kalır." };
  }
  if (ad === "game.bots") {
    const insan = Math.max(1, Math.min(8, insanSayisi));
    return {
      tur: "cubuk", baslik: `${insan} oyuncu varken maç başlarsa 8 yer nasıl dolar?`, birim: "yer", x: ["oyuncu", "bot", "boş"],
      seriler: ikili((oku) => {
        const m = new Match();
        for (let i = 0; i < insan; i++) m.join(`k${i}`, i, `o${i}`, Math.floor(i / 2));
        m.start(oku("game.bots"));
        const bot = m.roster.filter((p) => !p.human).length;
        return [insan, bot, 8 - insan - bot];
      }),
      not: "Gerçek maç kodu bu kadar oyuncuyla başlatıldı.",
    };
  }
  return null;
}
