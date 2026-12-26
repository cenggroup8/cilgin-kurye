// M1 demosu: gerçek M1 parçaları, 30 tik/s. M2 yerine sayfadaki düğmeler,
// M3 yerine motorları yollar boyunca hedefe yürüten basit bir sahte hareket var.
// Oyun kuralları bu dosyada değil, M1-game-server/src içinde.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { AdminHandler } from "../../M1-game-server/src/admin/admin.js";
import { PARAMS } from "../../M1-game-server/src/admin/param-list.js";
import { ParamRegistry } from "../../M1-game-server/src/admin/params.js";
import { candidatePositions, Deliveries } from "../../M1-game-server/src/delivery/index.js";
import type { PlayerView, Point, TeamQueue } from "../../M1-game-server/src/delivery/index.js";
import { createHazards, type Hazards } from "../../M1-game-server/src/hazards/hazards-step.js";
import { SeededRng } from "../../M1-game-server/src/loop/rng.js";
import { emptyTickInput } from "../../M1-game-server/src/loop/types.js";
import { Match, TICKS_PER_SECOND } from "../../M1-game-server/src/match/match.js";
import { createInitialWorld, defaultPose, MAX_PLAYERS } from "../../M1-game-server/src/state/world.js";
import { FakeRng, fakeTravel } from "../../M1-game-server/test/delivery-fakes.js";
import { demoBaslat, REPO } from "../ortak/kit.js";
import { tanim } from "./tanim.js";
import { etkiHesapla } from "./etki.js";
import { m1Senaryolari } from "./senaryolar.js";

const plan = JSON.parse(readFileSync(join(REPO, "contracts/city_plan.json"), "utf8"));

// --- gerçek M1 parçaları ---------------------------------------------------
const params = new ParamRegistry(PARAMS);
let match = new Match();
let deliveries = new Deliveries({ plan, params, rng: new FakeRng(396) });
/**
 * Ceza, engel listesi, deprem, kendiliğinden çıkan engeller ve “oyuncunun önüne koy”: hepsi M1'in
 * gerçek `createHazards` kodundan gelir, demo bu parçalara ayrıca dokunmaz. Oyun saati `match`'ten
 * gelir. Motorların yeri her tik `world.poses`'a yazılır. Demoda tahta bağlı değil sayılır:
 * admin depremi doğrudan başlar.
 */
let world = createInitialWorld();
let rng = new SeededRng(396);
let hazards = kurTehlike();
let { obstacles, penalties, quakes } = hazards;
let admin = kurAdmin();
function kurTehlike(): Hazards {
  return createHazards({ params, plan, board: { connected: false, vibrate: () => false }, clock: match });
}
function kurAdmin() {
  return new AdminHandler({
  params,
  match: {
    get phase() { return match.phase; },
    start: (bots) => match.start(bots),
    setPerTeam: (places) => match.setPerTeam(places),
    pause: () => match.pause(),
    resume: () => match.resume(),
    end: () => match.end(deliveries.scores()),
    reset: () => {
      hazards.clear(world);
      deliveries.reset();
      paketNoSifirla();
      for (const p of match.roster) deliveries.removePlayer(p.playerNo);
      motorlar.clear();
      return match.reset();
    },
  },
  hazards: hazards.control,
  network: { newGameCode: () => olay("kod", "M2'den yeni oyun kodu istendi") },
  sinks: Object.fromEntries((["M2", "M3", "M4", "M6"] as const).map((m) => [m, (ad: string, deger: number) => {
    demo?.say("o-param", { [m]: `${ad}=${deger}` });
    if (!topluGonderim) olay("paramGitti", `${ad} = ${deger} değeri ${m} modülüne gönderildi`, "iyi");
  }])),
});
}
/** Her şeyi baştan kurar: gerçek M1 parçalarının yeni örnekleri. */
function sifirdanKur(): void {
  paketNoSifirla();
  params.resetAll();
  match = new Match();
  deliveries = new Deliveries({ plan, params, rng: new FakeRng(396) });
  world = createInitialWorld();
  rng = new SeededRng(396);
  hazards = kurTehlike();
  ({ obstacles, penalties, quakes } = hazards);
  admin = kurAdmin();
}
let topluGonderim = false;

// --- sahte M3: yollar boyunca hedefe yürüyen motorlar ------------------------
/** `yon`: gidiş yönü, derece, kuzeyden saat yönünde (contracts/); “oyuncunun önüne koy” bunu kullanır. */
interface Motor { x: number; z: number; hiz: number; yon: number; hedef?: string; yol: Point[]; dustu: boolean }
const motorlar = new Map<number, Motor>();
const yolculuk = fakeTravel(candidatePositions(plan));
let hizKati = 1;
let demo: Awaited<ReturnType<typeof demoBaslat>> | undefined;
const insanlar = new Map<string, { no: number; ad: string; bagli: boolean }>();

const olay = (tip: string, metin: string, sinif = "") => demo?.yayinla("olay", { tip, metin, sinif });
const SEBEP: Record<string, string> = {
  team_full: "takım dolu", wrong_phase: "bu aşamada yapılamaz", out_of_range: "sınır dışı değer", unknown_road: "böyle bir yol yok (ya da motorun 40 m önünde yol yok)",
  unknown_player: "böyle bir oyuncu yok ya da düşmüş, yolda değil", quake_active: "zaten süren bir deprem var", not_in_lobby: "oyun lobide değil", bad_args: "eksik ya da yanlış bilgi",
  unknown_param: "böyle bir ayar yok", bad_value: "geçersiz değer", no_players: "oyuncu yok", not_paused: "oyun duraklatılmamış",
  cannot_pause: "şu an duraklatılamaz", not_running: "çalışan bir maç yok", unknown_obstacle: "böyle bir engel yok", unknown_lane: "böyle bir şerit yok", bad_team: "böyle bir takım yok", full: "oyun dolu",
};
const TAKIM_ADI = ["Alelade", "Über Eats", "Götür", "Zigros Yemek"];
const sebep = (e: string) => `${SEBEP[e] ?? e} (${e})`;
let tikNo = 0;
const ASAMA: Record<string, string> = { lobby: "lobi", countdown: "geri sayım", playing: "oyun", paused: "duraklatıldı", ended: "bitti" };
const ENGEL: Record<string, string> = { puddle: "su birikintisi", road_work: "yol çalışması", accident: "kaza", heavy_traffic: "yoğun trafik" };
const isim = (no: number) => match.roster.find((p) => p.playerNo === no)?.name ?? `Oyuncu ${no}`;
const BOLGE = ["kuzeybatı", "kuzey", "kuzeydoğu", "batı", "orta", "doğu", "güneybatı", "güney", "güneydoğu"];
const KAYNAK = { admin: "admin", hand: "tahtaya el vurma", motors: "tahtanın motorları" };

/** Başlayan depremin sonucunu M1'in kendi kaydından yazar. */
function depremRaporu(): void {
  const q = quakes.active;
  if (!q) return;
  quakes.takeFalls(); // gerçek döngüde M3'e gider; burada motoru ceza süresi durdurur
  demo?.say("o-olay", q);
  const yer = q.zone === -1 ? "bütün şehir" : `${BOLGE[q.zone]} bölgesi`;
  olay("deprem", `Deprem (${KAYNAK[q.source]}): güç ${q.magnitude}, ${yer}, yarıçap ${Math.round(q.radius)} m`, "hata");
  olay("depremSonuc", `Düşen: ${q.falls.length ? q.falls.map(isim).join(", ") : "kimse (alanda motor yok)"} · yol çalışması konan yol sayısı: ${q.roads.length}`, "hata");
}

const yolda = (v: number) => Math.round(v / 100) * 100;
/** Hedefe yol çizgileri üzerinden gider: önce en yakın yola, sonra doğu-batı, sonra kuzey-güney. */
function rota(m: Motor, hedef: Point): Point[] {
  const z = yolda(m.z), x = yolda(hedef.x);
  return [{ x: m.x, z }, { x, z }, { x, z: hedef.z }, { x: hedef.x, z: hedef.z }];
}

function motorYuru(no: number, hedef: Point, dustu: boolean): Motor {
  let m = motorlar.get(no)!;
  m.dustu = dustu;
  const anahtar = `${hedef.x},${hedef.z}`;
  if (m.hedef !== anahtar) {
    m.hedef = anahtar;
    m.yol = rota(m, hedef);
  }
  let kalan = dustu ? 0 : (22 + (no % 4) * 2) / TICKS_PER_SECOND;
  m.hiz = 0;
  while (kalan > 0 && m.yol.length) {
    const n = m.yol[0]!;
    const d = Math.hypot(n.x - m.x, n.z - m.z);
    if (d > 1e-9) m.yon = (Math.atan2(n.x - m.x, -(n.z - m.z)) * 180 / Math.PI + 360) % 360;
    if (d <= kalan) {
      m.x = n.x;
      m.z = n.z;
      m.yol.shift();
      kalan -= d;
    } else {
      m.x += ((n.x - m.x) / d) * kalan;
      m.z += ((n.z - m.z) / d) * kalan;
      kalan = 0;
    }
    m.hiz = m.yol.length ? 22 : 0; // vardığında durur: teslimat durunca yapılır
  }
  return m;
}

/**
 * Gerçek M1 kodunun bir tiki: ceza süresi, engellerin süresi, depremin süresi ve kendiliğinden çıkan
 * engeller. Yalnız oyun saati çalışırken çağrılır (duraklatmada hiçbir şey ilerlemez).
 * Bittiği ya da çıktığı, `createHazards`'ın önceki ve sonraki durumu karşılaştırılarak sayfaya yazılır.
 */
function tehlikeTik(): void {
  world.tick = tikNo;
  for (let no = 0; no < MAX_PLAYERS; no++) {
    const m = motorlar.get(no);
    // Motoru olmayan yer “düşmüş” sayılır: ne depremden etkilenir ne de engeli uzak tutar.
    world.poses[no] = m ? { ...defaultPose(), x: m.x, z: m.z, heading: m.yon, speed: m.hiz, fallen: m.dustu } : { ...defaultPose(), fallen: true };
  }
  const onceki = new Map(obstacles.items.map((o) => [o.id, o]));
  const oncekiDeprem = quakes.active;
  const cezali = world.poses.map((_, no) => no).filter((no) => penalties.remainingTicks(no) > 0);
  hazards.step.update(world, emptyTickInput(), rng);
  for (const [id, o] of onceki) {
    if (obstacles.items.some((x) => x.id === id)) continue;
    demo?.say("o-olay", o);
    olay("engelBitti", `${ENGEL[o.type]} engelinin süresi doldu ve kalktı`);
  }
  for (const o of obstacles.items) {
    if (onceki.has(o.id) || o.source !== "random") continue;
    demo?.say("o-olay", o);
    olay("engelCikti", `${ENGEL[o.type]} kendiliğinden çıktı: yol ${o.segment}, ${o.lane ? `şerit ${o.lane}` : "tüm yol"}, ${Math.round((o.endTick - obstacles.ticks) / TICKS_PER_SECOND)} saniye kalacak`);
  }
  if (oncekiDeprem && !quakes.active) {
    demo?.say("o-olay", oncekiDeprem);
    olay("depremBitti", "Deprem bitti", "iyi");
  }
  for (const no of cezali) {
    if (penalties.remainingTicks(no) > 0) continue;
    demo?.say("o-olay", { player: no });
    olay("kaldir", `${isim(no)} için ceza bitti: M3'e “motoru kaldır”`, "iyi");
  }
}

/** Bir oyun tiki: gerçek parçalar M1 planındaki sırayla çağrılır. */
function tik(): void {
  tikNo++;
  for (const e of match.tick(deliveries.scores())) {
    demo?.say("o-olay", e);
    if (e.type === "phase") olay("asama", `Aşama: ${ASAMA[e.from]} → ${ASAMA[e.to]}`, "iyi");
    else if (e.type === "game_over") olay("bitti", `Oyun bitti. ${e.draw ? "Beraberlik" : "Kazanan"}: ${e.winners.map((w) => TAKIM_ADI[w]).join(", ")}`, "iyi");
    else if (e.type === "bot_took_over") olay("bot", `${isim(e.playerNo)} 30 saniyedir yok: motorunu bot devraldı`, "hata");
    else olay("dondu", `${isim(e.playerNo)} geri döndü${e.fromBot ? ", motorunu bottan geri aldı" : ""}`, "iyi");
  }
  if (match.phase !== "lobby") {
    for (const p of match.roster) {
      if (motorlar.has(p.playerNo)) continue;
      deliveries.addPlayer(p.playerNo, p.team);
      const depo = plan.stores[p.team].pickup;
      motorlar.set(p.playerNo, { x: depo.x + (depo.x < 250 ? 60 : -60) + (p.playerNo % 2) * 12, z: yolda(depo.z), hiz: 0, yon: 0, yol: [], dustu: false });
    }
  }
  if (match.clockRunning) tehlikeTik();
  if (!match.canMove) return;
  const gorus: PlayerView[] = match.roster.map((p) => {
    const d = deliveries.player(p.playerNo, match.gameTimeTicks);
    const m = motorYuru(p.playerNo, d.compassTarget, penalties.remainingTicks(p.playerNo) > 0);
    return { id: p.playerNo, team: p.team, x: m.x, z: m.z, speed: m.hiz, fallen: m.dustu };
  });
  if (tikNo % 30 === 0) {
    demo?.say("g-fizik", gorus[0]);
  }
  const kuyrukOnce = deliveries.teamQueues(match.gameTimeTicks);
  for (const e of deliveries.update(match.gameTimeTicks, gorus, (t) => {
    const tablo = yolculuk(t);
    demo?.say("g-trafik", { team: t, nokta: Object.keys(tablo.times_s).length });
    return tablo;
  })) {
    demo?.say("o-olay", e);
    if (e.type === "picked_up") {
      paketNo.kurye.set(e.player, ++paketNo.alinan[e.team]!);
      olay("paket", `${isim(e.player)} depodan ${paketNo.alinan[e.team]} numaralı paketi aldı (${e.far ? "uzak" : "yakın"} adres, ${e.points} puan)`);
    } else if (e.type === "delivered") olay("teslim", `${isim(e.player)} teslim etti: takım ${e.team} +${e.points} puan`, "iyi");
  }
  kuyrukRaporu(kuyrukOnce, deliveries.teamQueues(match.gameTimeTicks));
}

/**
 * M1 kuyruktaki paketlerin yalnız sayısını tutar. Demo, sırayı göstermek için paketlere numara verir:
 * ilk gelen paket ilk çıkar. `alinan`: takımın kuyruktan çıkan paket sayısı, `kurye`: kuryedeki paket.
 */
let paketNo = { alinan: [0, 0, 0, 0], kurye: new Map<number, number>() };
function paketNoSifirla(): void {
  paketNo = { alinan: [0, 0, 0, 0], kurye: new Map() };
}

/** Bu tikte kuyruklara paket geldiyse yazar. Paket gelince “sonraki paket” süresi yeniden büyür. */
function kuyrukRaporu(once: readonly TeamQueue[], sonra: readonly TeamQueue[]): void {
  const gelen = sonra.filter((q, i) => q.nextIn_s > once[i]!.nextIn_s);
  if (!gelen.length) return;
  demo?.say("o-olay", gelen);
  const kacan = gelen.filter((q) => q.missed > once[q.team]!.missed);
  const giren = gelen.filter((q) => !kacan.includes(q));
  const adlar = (x: readonly TeamQueue[]) => x.map((q) => TAKIM_ADI[q.team]).join(", ");
  if (giren.length) olay("kuyruk", `Kuyruğa yeni paket geldi: ${adlar(giren)}`);
  if (kacan.length) olay("kuyrukKacti", `Kuyruk dolu, gelen paket kaçtı: ${adlar(kacan)}`, "hata");
}

function durum() {
  const t = match.gameTimeTicks;
  return {
    asama: match.phase,
    gerisayim: Math.ceil(match.countdownTicksLeft / TICKS_PER_SECOND),
    kalan: Math.ceil(match.timeLeftTicks / TICKS_PER_SECOND),
    puan: deliveries.scores(),
    kazanan: match.winners,
    hizKati,
    kuyruk: deliveries.teamQueues(t).map((q) => ({ ...q, siradaki: paketNo.alinan[q.team]! + 1 })),
    kuyrukAraligi: params.get("game.queue_every_s"),
    oyuncular: match.roster.map((p) => {
      const m = motorlar.get(p.playerNo);
      const d = m ? deliveries.player(p.playerNo, t) : undefined;
      const depo = plan.stores[p.team].pickup;
      return {
        no: p.playerNo, takim: p.team, ad: p.name, insan: p.human, bagli: p.connected, bot: p.botControlled,
        bekleme: p.lostTicks === null || p.botControlled ? null : Math.ceil((match.config.lostWaitTicks - p.lostTicks) / TICKS_PER_SECOND),
        x: m?.x, z: m?.z, ceza: penalties.remainingTicks(p.playerNo) / TICKS_PER_SECOND,
        paket: d?.hasPackage, paketNo: d?.hasPackage ? paketNo.kurye.get(p.playerNo) : undefined, hedef: d?.compassTarget, puan: d?.points, bulBekle: d?.findMeWait_s, bulYaniyor: d?.findMeActive,
        depoda: !!m && Math.hypot(m.x - depo.x, m.z - depo.z) <= depo.radius_m,
      };
    }),
    deprem: quakes.active
      ? { x: quakes.active.centerX, z: quakes.active.centerZ, r: quakes.active.radius, guc: quakes.active.magnitude, kalan: (quakes.active.endTick - quakes.ticks) / TICKS_PER_SECOND }
      : null,
    engeller: obstacles.items.map((o) => ({ ...o, kalan: (obstacles.ticksLeft(o.id) ?? 0) / TICKS_PER_SECOND })),
  };
}

let komutNo = 0;
let insanNo = 0;
const int = (v: unknown) => Math.trunc(Number(v));

demo = await demoBaslat({
  dizin: dirname(fileURLToPath(import.meta.url)),
  tanim,
  ek: () => ({ plan: { nodes: plan.nodes, segments: plan.segments, stores: plan.stores, buildings: plan.buildings }, params: params.list() }),
  eylemler: {
    // “5 senaryo” sekmesi (ortak/senaryolar.js): çalışan oyuna dokunmaz.
    senaryoListe: () => m1Senaryolari.liste(),
    senaryo: (a) => m1Senaryolari.calistir(plan, String(a.id), a.a as Record<string, unknown>, a.b as Record<string, unknown>),
    katil: (a) => {
      const ad = String(a.ad || `Oyuncu ${insanNo}`).slice(0, 24);
      const var_ = insanlar.get(ad);
      const no = var_?.no ?? [0, 1, 2, 3, 4, 5, 6, 7].find((n) => ![...insanlar.values()].some((i) => i.no === n))!;
      if (no === undefined) return { ok: false, error: "full" };
      demo!.say("g-join", { ad, team: int(a.takim) });
      const r = match.join(`anahtar-${ad}`, no, ad, int(a.takim));
      if (r.ok) {
        insanlar.set(ad, { no, ad, bagli: true });
        insanNo++;
      }
      olay(r.ok ? "katildi" : "katilRed", r.ok ? `${ad}, ${TAKIM_ADI[int(a.takim)]} takımına katıldı` : `${ad}, ${TAKIM_ADI[int(a.takim)]} takımına katılamadı: ${sebep(r.error)}`, r.ok ? "iyi" : "hata");
      return r;
    },
    kopma: (a) => {
      const p = match.roster.find((x) => x.playerNo === int(a.no) && x.human);
      if (!p?.playerKey) return { ok: false };
      demo!.say("g-join", { no: p.playerNo, connected: !p.connected });
      if (p.connected) olay("koptu", `${p.name} telefon bağlantısını kaybetti; yeri 30 saniye saklanıyor`, "hata");
      if (p.connected) match.lost(p.playerKey);
      else match.returned(p.playerKey);
      return { ok: true };
    },
    bul: (a) => {
      const no = int(a.no);
      if (!motorlar.has(no)) { olay("bul", "“Beni bul” için oyunun başlamış olması gerekir", "hata"); return { ok: false }; }
      demo!.say("g-bul", { player: no });
      const ok = deliveries.findMe(match.gameTimeTicks, no);
      olay("bul", `${isim(no)} “Beni bul” dedi: ${ok ? "LED'i 1 saniye yanıp söner" : "reddedildi, bekleme süresi dolmadı"}`, ok ? "iyi" : "hata");
      return { ok };
    },
    dusur: (a) => {
      const no = int(a.no);
      if (!motorlar.has(no) || !match.canMove) { olay("dustu", "Düşme olayı yalnız oyun sürerken işlenir", "hata"); return { ok: false }; }
      demo!.say("g-fizik", { fall: no });
      const basladi = penalties.onFall(no);
      olay("dustu", basladi ? `${isim(no)} düştü: ${params.get("game.penalty_s")} saniye ceza, paketi kaybolmaz` : `${isim(no)} zaten cezada`, "hata");
      return { ok: basladi };
    },
    komut: (a) => {
      const cmd = { id: ++komutNo, name: String(a.name), args: (a.args ?? {}) as Record<string, unknown> };
      demo!.say("g-admin", cmd);
      topluGonderim = cmd.name === "start" || cmd.name === "param_reset";
      const out = admin.apply(cmd);
      topluGonderim = false;
      demo!.say("o-cevap", out.reply);
      const yazi = String(a.yazi || cmd.name);
      olay(out.reply.ok ? "komutTamam" : "komutRed", `${yazi} ⇒ ${out.reply.ok ? "kabul edildi" : `reddedildi: ${sebep(out.reply.error)}`}`, out.reply.ok ? "iyi" : "hata");
      if (out.reply.ok && cmd.name === "quake") depremRaporu();
      return { ...out.reply, params: params.list() };
    },
    elvur: (a) => {
      const e = { source: "hand" as const, magnitude: Number(a.mag), zone: Number(a.zone), confidence: 1 };
      demo!.say("g-tahta", e);
      if (!match.canMove) {
        olay("deprem", "Tahta olayı demoda yalnız oyun sürerken işlenir", "hata");
        return { ok: false };
      }
      const ok = quakes.onBoardEvent(e);
      if (ok) depremRaporu();
      else olay("deprem", quakes.active ? "Tahta olayı yok sayıldı: zaten süren bir deprem var" : "Tahta olayı reddedildi: tahta yalnız 0–8 arası bölge bildirir", "hata");
      return { ok };
    },
    etki: (a) => {
      const ad = String(a.ad);
      const r = params.check(ad, Number(a.deger));
      if (!r.ok) return { ok: false, error: sebep(r.error) };
      return { ok: true, etki: etkiHesapla(plan, (x) => params.get(x), r.name, r.value, insanlar.size || 2) };
    },
    sifirla: () => {
      sifirdanKur();
      motorlar.clear();
      insanlar.clear();
      tikNo = 0;
      hizKati = 1;
      olay("sifir", "Demo baştan kuruldu: boş lobi, başlangıç ayarları", "iyi");
      return { ok: true, params: params.list() };
    },
    hiz: (a) => {
      hizKati = [1, 4, 8].includes(Number(a.kat)) ? Number(a.kat) : 1;
      return { ok: true };
    },
  },
});

const basla = performance.now();
let gercek = 0;
let sonYayin = 0;
const dongu = setInterval(() => {
  const gereken = Math.floor(((performance.now() - basla) * TICKS_PER_SECOND) / 1000);
  while (gercek < gereken) {
    gercek++;
    for (let i = 0; i < hizKati; i++) tik();
  }
  if (performance.now() - sonYayin > 100) {
    sonYayin = performance.now();
    demo!.say("o-durum");
    demo!.yayinla("durum", durum());
  }
}, 5);
demo.kapaninca(() => clearInterval(dongu));
