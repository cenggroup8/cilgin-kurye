// M1 senaryoları: aynı senaryo iki kez çalışır (A ve B), yalnız girdi farklıdır.
// Kurallar gerçek M1 sınıflarındadır; oyuncular, tahta, yol süreleri ve saat sahte veridir.
import { AdminHandler } from "../../M1-game-server/src/admin/admin.js";
import { PARAMS } from "../../M1-game-server/src/admin/param-list.js";
import { ParamRegistry } from "../../M1-game-server/src/admin/params.js";
import { candidatePositions, Deliveries } from "../../M1-game-server/src/delivery/index.js";
import type { DeliveryCityPlan } from "../../M1-game-server/src/delivery/index.js";
import { ObstacleList } from "../../M1-game-server/src/hazards/obstacles.js";
import { Penalties } from "../../M1-game-server/src/hazards/penalties.js";
import { Quakes } from "../../M1-game-server/src/hazards/quakes.js";
import { Match, TICKS_PER_SECOND as TPS } from "../../M1-game-server/src/match/match.js";
import { FakeRng } from "../../M1-game-server/test/delivery-fakes.js";
import { FakeBoard, FakeClock } from "../../M1-game-server/test/hazards-fakes.js";
import { githubKaynak, Red, senaryoMotoru, sn as sure, yazici, type Senaryo } from "../ortak/senaryo.js";

const HATA: Record<string, string> = {
  out_of_range: "sınır dışı değer", bad_value: "geçersiz değer", bad_args: "eksik ya da yanlış bilgi", unknown_param: "böyle bir ayar yok",
};
const hata = (e: string) => `${e} (${HATA[e] ?? "hata"})`;

function ayarlar(degisen: Record<string, number> = {}): ParamRegistry {
  const p = new ParamRegistry(PARAMS);
  for (const [ad, v] of Object.entries(degisen)) {
    const r = p.set(ad, v);
    if (!r.ok) throw new Red(`${ad} = ${v} → ${hata(r.error)}`);
  }
  return p;
}

const sn = (tik: number) => sure(tik / TPS);
const liste = (x: readonly number[]) => (x.length ? x.map((n) => `O${n}`).join(", ") : "kimse");

// --- sahte veri -------------------------------------------------------------
const OYUNCULAR: [number, number][] = [[250, 250], [300, 250], [250, 320], [330, 250], [260, 240], [450, 450], [200, 200], [250, 340]];

/** Sahte M3: depodan adrese yol süresi = şehir içi mesafe / 10 m/s. */
function yolSureleri(plan: DeliveryCityPlan, takim: number) {
  const depo = plan.stores[takim]!.pickup;
  const times_s: Record<string, number> = {};
  for (const [id, p] of candidatePositions(plan)) times_s[String(id)] = (Math.abs(p.x - depo.x) + Math.abs(p.z - depo.z)) / 10;
  return { team: takim, times_s };
}

const kaynak = (dosya: string, tanim: string) => githubKaynak(`M1-game-server/src/${dosya}.ts`, tanim);
const depremKaynagi = kaynak("hazards/quakes", "quake(magnitude:");
const depremEtkisiKaynagi = kaynak("hazards/quakes", "request(magnitude:");
const teslimatKaynagi = kaynak("delivery/deliveries", "private choosePoint(");
const cezaKaynagi = kaynak("hazards/penalties", "onFall(player:");
const kalkisKaynagi = kaynak("hazards/penalties", "tick(): StandUpRequest");
const donusKaynagi = kaynak("match/match", "returned(playerKey:");
const botKaynagi = kaynak("match/match", "private countLostPlayers(");
const adminAyarKaynagi = kaynak("admin/admin", "private setParam(");

const SENARYOLAR: Senaryo<DeliveryCityPlan>[] = [
  {
    id: "deprem",
    ad: "1 · Deprem",
    parca: "M1-4 deprem ve ceza",
    soru: "Depremin gücü değişince kim düşer, kaç yol kapanır?",
    sahte: [
      `8 oyuncu sabit yerlerde (x, z metre): ${OYUNCULAR.map(([x, z], i) => `O${i}(${x},${z})`).join(" ")}`,
      "Sahte tahta: titreşim komutunu alır ve aynı güçte deprem olayı geri bildirir",
    ],
    alanlar: [
      { ad: "guc", etiket: "Deprem gücü (0–10)", a: 4, b: 7, kaynak: depremKaynagi },
      { ad: "bolge", etiket: "Bölge (0–8, 4 = orta)", a: 4, b: 4, kaynak: depremKaynagi },
    ],
    calistir(plan, g) {
      const { gunluk, yaz } = yazici();
      const params = ayarlar();
      const clock = new FakeClock();
      const board = new FakeBoard();
      const obstacles = new ObstacleList({ params, clock });
      const penalties = new Penalties({ params, clock });
      const quakes = new Quakes({
        params, clock, plan, board, obstacles, penalties,
        players: () => OYUNCULAR.map(([x, z]) => ({ x, z, fallen: false })),
      });
      yaz(0, `GİRDİ  admin depremi: güç ${g.guc}, bölge ${g.bolge}`);
      const r = quakes.quake(g.guc!, g.bolge!);
      if (!r.ok) throw new Red(`admin depremi → ${hata(r.error)}`);
      const komut = board.sent[0]!;
      yaz(0, `ÇIKTI  tahtaya titreşim komutu: güç %${Math.round(komut.duty * 100)}, süre ${komut.ms / 1000} s`);
      yaz(0, `GİRDİ  tahtadan deprem olayı: güç ${g.guc}, bölge ${g.bolge}`);
      if (!quakes.onBoardEvent({ source: "motors", magnitude: g.guc!, zone: g.bolge!, confidence: 1 })) throw new Red("tahta olayı reddedildi: tahta yalnız 0–8 arası bölge bildirir");
      const q = quakes.active!;
      yaz(0, `ÇIKTI  deprem başladı: merkez (${q.centerX.toFixed(0)}, ${q.centerZ.toFixed(0)}), yarıçap ${q.radius.toFixed(0)} m`);
      yaz(0, `ÇIKTI  düşen oyuncular: ${liste(q.falls)}`);
      yaz(0, `ÇIKTI  yol çalışması konan yol sayısı: ${q.roads.length}`);
      for (let t = 1; t <= 31 * TPS; t++) {
        if (quakes.tick()) yaz(t, "ÇIKTI  deprem bitti");
        const kalkan = penalties.tick().map((x) => x.player);
        if (kalkan.length) yaz(t, `ÇIKTI  cezası biten, kaldırılacak oyuncular: ${liste(kalkan)}`);
        const acilan = obstacles.tick().length;
        if (acilan) yaz(t, `ÇIKTI  ${acilan} yoldaki çalışma bitti`);
      }
      return {
        gunluk,
        ciktilar: [
          ["Tahtaya titreşim gücü", `%${Math.round(komut.duty * 100)}`, kaynak("hazards/quakes", "private vibrateFor(")],
          ["Deprem merkezi", `(${q.centerX.toFixed(0)}, ${q.centerZ.toFixed(0)})`, kaynak("hazards/quakes", "export function zoneCenter(")],
          ["Etki yarıçapı", `${q.radius.toFixed(0)} m`, kaynak("hazards/quakes", "radiusOf(magnitude:")],
          ["Düşen oyuncular", `${q.falls.length} kişi: ${liste(q.falls)}`, depremEtkisiKaynagi],
          ["Kapanan yol sayısı", String(q.roads.length), depremEtkisiKaynagi],
        ],
        ozet: `güç ${g.guc}, bölge ${g.bolge}: yarıçap ${q.radius.toFixed(0)} m, ${q.falls.length} oyuncu düştü, ${q.roads.length} yol kapandı`,
      };
    },
  },
  {
    id: "teslimat",
    ad: "2 · Paket teslimatı",
    parca: "M1-3 teslimat ve puan",
    soru: "Bonus puan ayarı değişince aynı teslimat kaç puan eder?",
    sahte: [
      "1 oyuncu (O0, takım 0), kendi deposunda duruyor, sonra verilen adrese ışınlanıp duruyor",
      "Sahte M3 yol süresi tablosu: mesafe / 10 m/s",
      "Rastgele sayı tohumu sabit: A ve B aynı adresi seçer",
    ],
    alanlar: [
      { ad: "bonus", etiket: "game.delivery_bonus (saniye başına puan)", a: 2, b: 5, kaynak: teslimatKaynagi },
      { ad: "taban", etiket: "game.delivery_base (taban puan)", a: 100, b: 100, kaynak: teslimatKaynagi },
      { ad: "tohum", etiket: "Rastgele tohum", a: 396, b: 396, kaynak: githubKaynak("M1-game-server/test/delivery-fakes.ts", "constructor(seed:") },
    ],
    calistir(plan, g) {
      const { gunluk, yaz } = yazici();
      const params = ayarlar({ "game.delivery_bonus": g.bonus!, "game.delivery_base": g.taban! });
      const d = new Deliveries({ plan, params, rng: new FakeRng(g.tohum!) });
      d.addPlayer(0, 0);
      const depo = plan.stores[0]!.pickup;
      const yolcu = { id: 0, team: 0, x: depo.x, z: depo.z, speed: 0, fallen: false };
      const yol = (t: number) => yolSureleri(plan, t);
      yaz(0, `GİRDİ  bonus ${g.bonus}, taban ${g.taban}`);
      yaz(0, `GİRDİ  O0 depoda duruyor (${depo.x}, ${depo.z})`);
      const al = d.update(0, [yolcu], yol)[0];
      if (al?.type !== "picked_up") throw new Red("paket alınamadı");
      const adres = d.position(al.candidate);
      const yolS = yol(0).times_s[String(al.candidate)]!;
      yaz(0, `ÇIKTI  paket alındı: adres #${al.candidate} (${adres.x.toFixed(0)}, ${adres.z.toFixed(0)}), ${al.far ? "uzak" : "yakın"} yarıdan`);
      yaz(0, `ÇIKTI  puan = ${g.taban} + ${g.bonus} × ${yolS.toFixed(1)} s = ${al.points}`);
      const varis = Math.round(yolS * TPS);
      yaz(varis, "GİRDİ  O0 adreste durdu");
      const ver = d.update(varis, [{ ...yolcu, x: adres.x, z: adres.z }], yol)[0];
      if (ver?.type !== "delivered") throw new Red("teslim edilemedi");
      yaz(varis, `ÇIKTI  teslim edildi: takım 0 skoru ${d.scores()[0]}`);
      return {
        gunluk,
        ciktilar: [
          ["Seçilen adres", `#${al.candidate} (${adres.x.toFixed(0)}, ${adres.z.toFixed(0)})`, teslimatKaynagi],
          ["Beklenen yol süresi", `${yolS.toFixed(1)} s`, githubKaynak("demos/m1/senaryolar.ts", "function yolSureleri(")],
          ["Teslimat puanı", String(al.points), teslimatKaynagi],
          ["Takım 0 skoru", String(d.scores()[0]), kaynak("delivery/deliveries", "update(tick:")],
        ],
        ozet: `bonus ${g.bonus}, taban ${g.taban}: adres #${al.candidate}, takım skoru ${d.scores()[0]}`,
      };
    },
  },
  {
    id: "ceza",
    ad: "3 · Düşme ve ceza",
    parca: "M1-4 ceza (paket M1-3'te)",
    soru: "Ceza süresi değişince oyuncu ne zaman kalkar? Paketi kaybolur mu?",
    sahte: ["O0 depodan paket almış, 2. saniyede sahte M3 “düştü” bildiriyor", "Oyun saati sahte: her tik 1/30 saniye"],
    alanlar: [{ ad: "ceza", etiket: "game.penalty_s (saniye, 0–15)", a: 3, b: 10, kaynak: cezaKaynagi }],
    calistir(plan, g) {
      const { gunluk, yaz } = yazici();
      const params = ayarlar({ "game.penalty_s": g.ceza! });
      const penalties = new Penalties({ params, clock: new FakeClock() });
      const d = new Deliveries({ plan, params, rng: new FakeRng(396) });
      d.addPlayer(0, 0);
      const depo = plan.stores[0]!.pickup;
      d.update(0, [{ id: 0, team: 0, x: depo.x, z: depo.z, speed: 0, fallen: false }], (t) => yolSureleri(plan, t));
      yaz(0, `GİRDİ  ceza süresi ${g.ceza} s`);
      yaz(0, "ÇIKTI  O0 depodan paket aldı");
      const dusme = 2 * TPS;
      yaz(dusme, "GİRDİ  M3: O0 düştü");
      penalties.onFall(0);
      yaz(dusme, `ÇIKTI  ceza başladı, kalan ${sn(penalties.remainingTicks(0))}`);
      yaz(dusme, `ÇIKTI  aynı düşme ikinci kez bildirildi → ${penalties.onFall(0) ? "yeni ceza" : "yok sayıldı"}`);
      let kalkis = 0;
      for (let t = dusme + 1; t <= dusme + 20 * TPS && !kalkis; t++) {
        if (penalties.tick().length) kalkis = t;
        else if ((t - dusme) % TPS === 0) yaz(t, `       bekliyor, kalan ${sn(penalties.remainingTicks(0))}`);
      }
      const paket = d.player(0, kalkis).hasPackage;
      yaz(kalkis, "ÇIKTI  M3'e “O0 motorunu kaldır”");
      yaz(kalkis, `ÇIKTI  paket ${paket ? "hâlâ oyuncuda" : "yok"}`);
      return {
        gunluk,
        ciktilar: [
          ["Düşme anı", sn(dusme), githubKaynak("demos/m1/senaryolar.ts", "const dusme =")],
          ["Kalkış anı", sn(kalkis), kalkisKaynagi],
          ["Yerde kalma süresi", sn(kalkis - dusme), kalkisKaynagi],
          ["Paket", paket ? "kaybolmadı" : "kayboldu", kaynak("delivery/deliveries", "player(id:")],
        ],
        ozet: `ceza ${g.ceza} s: oyuncu ${sn(kalkis)} anında kalktı, paket ${paket ? "duruyor" : "kayboldu"}`,
      };
    },
  },
  {
    id: "baglanti",
    ad: "4 · Telefon bağlantısı kopar",
    parca: "M1-2 maç ve lobi",
    soru: "Oyuncu ne kadar sonra dönerse motorunu bot alır?",
    sahte: ["Sahte M2: Ayşe katılır, 3 bot ile maç başlar", "Maçın 10. saniyesinde Ayşe'nin bağlantısı kopar"],
    alanlar: [{ ad: "donus", etiket: "Ayşe kaç saniye sonra döner (0–120)", a: 15, b: 35, kaynak: donusKaynagi }],
    calistir(_plan, g) {
      if (!(g.donus! >= 0 && g.donus! <= 120)) throw new Red("dönüş süresi 0–120 saniye olmalı");
      const { gunluk, yaz } = yazici();
      const m = new Match();
      let tik = 0, botAni = 0, bottan = false;
      const ilerle = (hedef: number) => {
        while (tik < hedef) {
          tik++;
          for (const e of m.tick([0, 0, 0, 0])) {
            if (e.type === "phase") yaz(tik, `ÇIKTI  aşama: ${e.from} → ${e.to}`);
            if (e.type === "bot_took_over") { botAni = tik; yaz(tik, "ÇIKTI  bot Ayşe'nin motorunu devraldı"); }
            if (e.type === "player_back") { bottan = e.fromBot; yaz(tik, `ÇIKTI  Ayşe geri döndü${e.fromBot ? ", motorunu bottan geri aldı" : ", motoru onu bekliyordu"}`); }
          }
        }
      };
      yaz(0, "GİRDİ  Ayşe takım 0'a katılır, admin 3 botla başlatır");
      m.join("ayse", 0, "Ayşe", 0);
      m.start(3);
      const kopma = 13 * TPS; // 3 s geri sayım + 10 s oyun
      ilerle(kopma);
      yaz(tik, "GİRDİ  M2: Ayşe'nin bağlantısı koptu");
      m.lost("ayse");
      ilerle(kopma + Math.round(g.donus! * TPS));
      yaz(tik, `GİRDİ  M2: Ayşe ${g.donus} s sonra döndü`);
      m.returned("ayse");
      ilerle(tik + 1);
      const ayse = m.roster.find((p) => p.playerKey === "ayse")!;
      return {
        gunluk,
        ciktilar: [
          ["Bot devraldı mı", botAni ? "evet" : "hayır", botKaynagi],
          ["Botun devralma anı", botAni ? `kopmadan ${sn(botAni - kopma)} sonra` : "–", botKaynagi],
          ["Dönüşte", bottan ? "motoru bottan geri aldı" : "motoru onu bekliyordu", donusKaynagi],
          ["Son durumda motoru süren", ayse.botControlled ? "bot" : "Ayşe", donusKaynagi],
        ],
        ozet: `Ayşe ${g.donus} s sonra döndü: ${botAni ? "arada bot devraldı" : "bot devralmadı"}, motor yine ${ayse.botControlled ? "botta" : "Ayşe'de"}`,
      };
    },
  },
  {
    id: "admin",
    ad: "5 · Admin ayar değiştirir",
    parca: "M1-5 admin ve ayarlar",
    soru: "Admin sınır içi ve sınır dışı değer gönderirse ne olur?",
    sahte: ["Sahte admin sayfası: param_set komutu (physics.grip, sınır 0.1–1.5, başlangıç 1)", "Sahte M3: kendisine gelen ayarı yazar", "Maç sürüyor (playing)"],
    alanlar: [{ ad: "tutus", etiket: "physics.grip yeni değeri", a: 0.8, b: 3, kaynak: adminAyarKaynagi }],
    calistir(_plan, g) {
      const { gunluk, yaz } = yazici();
      const params = ayarlar();
      const giden: string[] = [];
      const yok = () => ({ ok: true as const });
      const al = (ad: string, v: number) => void giden.push(`${ad} = ${v}`);
      const admin = new AdminHandler({
        params,
        match: { phase: "playing", start: yok, pause: yok, resume: yok, end: yok, reset: yok },
        hazards: { addObstacle: yok, removeObstacle: yok, closeRoad: yok, obstacleAhead: yok, quake: yok },
        network: { newGameCode() {} },
        sinks: { M2: al, M3: al, M4: al, M6: al },
      });
      const once = params.get("physics.grip");
      yaz(0, `GİRDİ  admin: param_set physics.grip = ${g.tutus}`);
      const cevap = admin.apply({ id: 1, name: "param_set", args: { name: "physics.grip", value: g.tutus } }).reply;
      const yazi = cevap.ok ? "ok" : `reddedildi: ${hata(cevap.error)}`;
      yaz(0, `ÇIKTI  admin'e cevap: ${yazi}`);
      yaz(0, `ÇIKTI  M3'e giden: ${giden.join(", ") || "hiçbir şey"}`);
      yaz(0, `ÇIKTI  M1'deki kayıtlı değer: ${once} → ${params.get("physics.grip")}`);
      return {
        gunluk,
        ciktilar: [
          ["Admin'e cevap", yazi, adminAyarKaynagi],
          ["M3'e giden ayar", giden.join(", ") || "hiçbir şey", adminAyarKaynagi],
          ["Kayıtlı değer (önce → sonra)", `${once} → ${params.get("physics.grip")}`, kaynak("admin/params", "set(name:")],
        ],
        ozet: `grip ${g.tutus}: ${yazi}, kayıtlı değer ${params.get("physics.grip")}`,
      };
    },
  },
];

export const m1Senaryolari = senaryoMotoru(SENARYOLAR);
