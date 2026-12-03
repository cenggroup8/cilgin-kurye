// M2 demosu: gerçek M2 kodu, gerçek ağ. Telefonlar ve bu bilgisayar aynı Wi-Fi'da.
// M1'in yerinde M2'nin test klasöründeki sahte oyun (FakeM1) var.
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { BoardEmu } from "../../M2-network/test/fakes/boardEmu.js";
import { FAKE_PARAMS } from "../../M2-network/test/fakes/stack.js";
import { FakeM1 } from "../../M2-network/test/fakes/fakeM1.js";
import { BotPhone } from "../../M2-network/test/fakes/botPhone.js";
import { toBoardEvent } from "../../M2-network/src/board/boardEvent.js";
import { BoardFeed } from "../../M2-network/src/board/boardFeed.js";
import { BoardLink } from "../../M2-network/src/board/boardLink.js";
import type { WorldBoardState } from "../../M2-network/src/board/worldState.js";
import { attachBroadcast, type BroadcastHub } from "../../M2-network/src/broadcast/broadcastHub.js";
import { createInbound, type Inbound } from "../../M2-network/src/codec/inbound.js";
import { qrSvg } from "../../M2-network/src/http/joinInfo.js";
import { NetemSettings } from "../../M2-network/src/netem/netem.js";
import { InputQueue } from "../../M2-network/src/queue/inputQueue.js";
import type { ControlInput } from "../../M2-network/src/queue/types.js";
import { startM2Server, type M2Server } from "../../M2-network/src/server.js";
import { demoBaslat } from "../ortak/kit.js";
import { tanim } from "./tanim.js";
import { m2Senaryolari } from "./senaryolar.js";

/** Bilgisayardan bozuk mesaj yollayan geçici sahte telefonun anahtarı. */
const HILECI = "demo-bot-hileci";
const DIZIN = dirname(fileURLToPath(import.meta.url));
const M2_PORT = Number(process.env.M2_PORT ?? 8080);
const TAHTA_PORT = Number(process.env.BOARD_PORT ?? 47100);

let qr = "";
let server: M2Server;
const demo = await demoBaslat({
  dizin: DIZIN,
  tanim,
  ek: () => ({ katilim: server?.joinUrl(), kod: server?.gameCode.value, qr, m2Port: M2_PORT, tahtaPort: TAHTA_PORT, gecmis }),
  eylemler: {
    // “5 senaryo” sekmesi (ortak/senaryolar.js): çalışan sunucuya dokunmaz.
    senaryoListe: () => m2Senaryolari.liste(),
    senaryo: (a) => m2Senaryolari.calistir(undefined, String(a.id), a.a as Record<string, unknown>, a.b as Record<string, unknown>),
    yeniKod: async () => {
      server.newGameCode();
      qr = await qrSvg(server.joinUrl());
      return { ok: true };
    },
    netem: (a) => {
      const dir = a.yon === "up" ? "up" : "down";
      netem.set("board", dir, { delayMs: sayi(a.delayMs, 0, 2000), jitterMs: sayi(a.jitterMs, 0, 1000), lossPct: sayi(a.lossPct, 0, 100) });
      kayit("netem", `ağ ${dir}`);
      return { ok: true };
    },
    titret: (a) => {
      const komut = { mask: 15, duty: Number(a.duty ?? 0.4), ms: Number(a.ms ?? 200), ramp_ms: 50 };
      const ok = tahta.vibrate(komut);
      if (ok) demo.say("o-tahta-tcp", { t: "V", ...komut });
      kayit("tahta", ok ? "Tahtaya titreşim komutu gönderildi (cevap gelene kadar tekrarlanır)" : tahta.metrics().connected ? `Titreşim komutu reddedildi: ${tahta.lastError}` : "Titreşim gönderilemedi: tahta bağlı değil", ok ? "iyi" : "hata");
      return { ok };
    },
    sahteTahta: async () => {
      if (emu) {
        await emu.close();
        emu = null;
        kayit("tahta", "Sahte tahta ayrıldı");
      } else {
        emu = new BoardEmu({ host: "127.0.0.1", port: TAHTA_PORT });
        await emu.start();
        kayit("tahta", "Sahte tahta açıldı (gerçek TCP ve UDP bağlantısı)");
      }
      return { ok: true };
    },
    bozuk: async (a) => {
      // Test klasöründeki sahte telefon, sunucuya bilerek bozuk mesaj yollar.
      const tur = (["not_msgpack", "no_type", "unknown_type", "bad_control"] as const).find((x) => x === a.tur) ?? "bad_control";
      const hileci = await BotPhone.join(M2_PORT, HILECI, server.gameCode.value, { team: 3, controlHz: 0 });
      await new Promise((ok) => setTimeout(ok, 150));
      hileci.sendBroken(tur);
      await new Promise((ok) => setTimeout(ok, 400));
      const cevaplar = [...hileci.errors];
      hileci.close();
      kayit("red", cevaplar.length ? `Sunucunun cevabı: ${cevaplar.map((c) => NEDEN[c] ?? c).join(", ")}` : "Sunucu cevap vermedi", "hata");
      return { ok: true, cevaplar };
    },
    sahteVurus: (a) => {
      if (!emu?.connected) { kayit("tahta", "Vuruş için önce sahte tahtayı bağlayın", "hata"); return { ok: false }; }
      emu.hit(sayi(a.mag ?? 5, 0, 10), Math.trunc(sayi(a.zone ?? 4, 0, 8)));
      return { ok: true };
    },
    botTelefon: async () => {
      if (botlar.length) {
        for (const b of botlar.splice(0)) b.close();
        return { ok: true };
      }
      for (let i = 0; i < 3; i++) botlar.push(await BotPhone.join(M2_PORT, `demo-bot-${i}`, server.gameCode.value, { team: i }));
      return { ok: true };
    },
  },
});

const NEDEN: Record<string, string> = {
  out_of_range: "değer sınır dışında", not_your_player: "başkasının motorunu sürmeye çalışıyor", bad_message: "okunamayan veri",
  too_many: "çok sık mesaj gönderiyor", too_big: "mesaj çok büyük", bad_code: "oyun kodu yanlış", unknown_type: "bilinmeyen mesaj", bad_join: "katılım kabul edilmedi", bad_field: "eksik ya da yanlış alan",
};
// Ağ grafikleri için saniyede bir örnek (son 60 s saklanır, sayfa yenilenince geri gelir).
export interface Ornek {
  durum: number; kb: number; gelen: number; red: number;
  ping: { ad: string; ms: number }[];
  tahta: { gonderilen: number; ulasan: number | null; kaybolan: number | null; gecikme: number | null; tekrar: number; seritler: string };
}
const gecmis: Ornek[] = [];
let gelenToplam = 0;
const sayi = (v: unknown, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number(v) || 0));
const kayit = (tur: string, metin: string, sinif = "") => demo.yayinla("kayit", { tur, metin, sinif });

const queue = new InputQueue();
const m1 = new FakeM1({ players: 8 });
const netem = new NetemSettings();
let hub: BroadcastHub | undefined;
let inbound: Inbound | undefined;
let emu: BoardEmu | null = null;
const botlar: BotPhone[] = [];

// --- M2-4: tahta bağlantısı ----------------------------------------------
const feed = new BoardFeed({ board: (d) => hub?.board(d) });
const tahta = new BoardLink({
  port: TAHTA_PORT,
  netem,
  events: feed.events({
    link: (bagli) => kayit("tahta", bagli ? "Tahta bağlandı" : "Tahta bağlantısı koptu", bagli ? "iyi" : "hata"),
    quake: (e) => {
      demo.say("g-tahta", e);
      kayit("tahta", `Tahtadan deprem olayı geldi: güç ${e.mag}, bölge ${e.zone}`, "iyi");
      queue.boardEvent(toBoardEvent(e));
    },
    sensor: (e) => demo.say("g-tahta", e),
    status: (e) => {
      demo.say("g-tahta", e);
      demo.yayinla("tahtaDurum", e);
    },
  }),
});
await tahta.start();
feed.start(tahta);
tahta.setConfig({ plan: "demo", bright: 0.5, max_ma: 8000, tones: Array.from({ length: 8 }, (_, i) => [40 * (i >> 1), 120, 255 - 40 * (i >> 1)]), anim: { tail: 2, dp_blink_hz: 1.5 } });

// --- M2-1, M2-2: web sunucusu, oturum, denetleyici, kuyruk ----------------
const gonder = (connId: number, msg: unknown) => {
  const m = msg as { t?: string; reason?: string; ref?: string; ok?: boolean; error?: string; id?: number };
  if (m.t === "error") {
    demo.say("red", m);
    kayit("red", `Hatalı mesaj reddedildi: ${NEDEN[m.reason ?? ""] ?? m.reason}`, "hata");
  } else if (m.t === "reply" && m.ok === false) {
    demo.say("red", m);
    kayit("red", `Admin komutu reddedildi (${m.error})`, "hata");
  }
  server.send(connId, msg);
};

server = await startM2Server({
  port: M2_PORT,
  // M4 ve M5 derlemeleri bilerek verilmiyor: bu demo yalnız M2'yi gösteriyor.
  paths: { pagesDir: `${DIZIN}/sayfalar`, playerBuildDir: undefined, adminBuildDir: undefined },
  events: {
    join: (e) => { queue.join(e); demo.say("g-telefon", { t: "join", ...e, playerKey: undefined }); },
    lost: (e) => { queue.lost(e); if (e.playerKey !== HILECI) kayit("oturum", `Oyuncu ${e.playerNo}: bağlantı koptu, yeri saklanıyor`, "hata"); },
    returned: (e) => { queue.returned(e); if (e.playerKey !== HILECI) kayit("oturum", `Oyuncu ${e.playerNo}: geri döndü, aynı numarayı aldı`, "iyi"); },
  },
  admit: (session, bytes) => {
    gelenToplam++;
    const gecti = inbound!.admit(session, bytes);
    demo.say(session.role === "admin" ? "g-admin" : "g-telefon");
    if (!gecti) demo.say("red");
    return gecti;
  },
  onMessage: (session, msg) => inbound!.onMessage(session, msg),
});
qr = await qrSvg(server.joinUrl());

const adminParametreleri = FAKE_PARAMS.map((p) => ({ ...p }));
inbound = createInbound({
  queue,
  send: gonder,
  others: (session, msg) => hub?.onMessage(session, msg),
  // Gerçek sunucuda bu iki cevabı M1 verir.
  onRequest: (session, msg) => {
    if (msg.t === "params_get") server.send(session.connId, { t: "params", list: adminParametreleri });
    if (msg.t === "log_get") server.send(session.connId, { t: "log", entries: [] });
  },
});

// --- M2-3: yayıncı, ping, admin verisi -------------------------------------
const ozetler = new Map<number, string>();
hub = attachBroadcast({
  server: {
    registry: server.registry,
    buffered: server.buffered,
    send: (connId, msg) => {
      const t = (msg as { t?: string }).t;
      demo.say(connId === server.registry.adminConn ? "o-admin" : "o-telefon", t === "ping" ? msg : undefined);
      server.send(connId, msg);
    },
    sendRaw: (connId, bytes) => {
      demo.say(connId === server.registry.adminConn ? "o-admin" : "o-telefon");
      // Her 150. tikte durum baytlarının özeti: telefonlarda aynı kod görünmeli.
      if (m1.tick % 150 === 0 && connId !== server.registry.adminConn && !ozetler.has(m1.tick)) {
        const kod = ozet(bytes);
        ozetler.set(m1.tick, kod);
        demo.yayinla("ozet", { tik: m1.tick, kod, bayt: bytes.byteLength });
      }
      server.sendRaw(connId, bytes);
    },
  },
  toM1: (olcum) => { m1.net(olcum); demo.say("o-m1"); },
  gameCode: () => server.gameCode.value,
});
hub.params(adminParametreleri);

/** FNV-1a, telefon sayfasındakiyle aynı. */
function ozet(b: Uint8Array): string {
  let h = 0x811c9dc5;
  for (const x of b) h = Math.imul(h ^ x, 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
}

// --- sahte M1'in döngüsü: her tikte kuyruğu alır, durumu yayınlatır ---------
const takimlar = new Map<string, number>();
const sonKontrol = new Map<number, ControlInput>();
const isimler = new Map<number, string>();
let sonKontrolYazi = 0;

function tik(): void {
  const girdi = queue.take();
  for (const j of girdi.joins) {
    const dolu = [...takimlar].filter(([k, t]) => t === j.team && k !== j.playerKey).length >= 2;
    if (!dolu) takimlar.set(j.playerKey, j.team);
    isimler.set(j.playerNo, j.name);
    server.answerJoin({ playerKey: j.playerKey, ok: !dolu, team: j.team });
    demo.say("o-m1", { join: j.name, team: j.team });
    if (j.playerKey !== HILECI) kayit("kuyruk", `M1'e iletildi: ${j.name} takım ${j.team} istiyor → ${dolu ? "takım dolu" : "kabul"}`, dolu ? "hata" : "iyi");
  }
  for (const c of girdi.controls) {
    sonKontrol.set(c.player, c);
    demo.say("o-m1", c);
  }
  for (const f of girdi.findMe) {
    demo.say("o-m1", { findMe: f.player });
    kayit("kuyruk", `M1'e iletildi: oyuncu ${f.player} “Beni bul” dedi`, "iyi");
  }
  for (const c of girdi.adminCommands) {
    demo.say("o-m1", c);
    // Gerçek sunucuda M1-5 değeri sahibine yollar; M2'nin değerleri gerçekten uygulanır.
    if (c.name === "param_set" && typeof c.args?.name === "string" && typeof c.args.value === "number") {
      if (netem.setParam(c.args.name, c.args.value) || tahta.setParam(c.args.name, c.args.value)) hub!.paramChanged(c.args.name, c.args.value);
    }
    kayit("kuyruk", `M1'e iletildi: admin komutu ${c.name}`, "iyi");
    const conn = server.registry.adminConn;
    if (conn !== null) server.send(conn, { t: "reply", id: c.id, ok: true });
    hub!.commandAccepted(c.name, c.args);
  }
  for (const b of girdi.boardEvents) {
    demo.say("o-m1", b);
    kayit("kuyruk", `M1'e iletildi: tahtadan deprem, güç ${b.magnitude}, bölge ${b.zone}`, "iyi");
  }
  if (girdi.disconnects.length + girdi.reconnects.length > 0) demo.say("o-m1", undefined, girdi.disconnects.length + girdi.reconnects.length);

  const f = m1.frame();
  const oyun = f.game as { players: Array<{ index: number; name: string; control: ControlInput | object; pose: { x: number; y: number; heading: number; speed: number } }> };
  for (const p of oyun.players) {
    const c = sonKontrol.get(p.index);
    if (c) p.control = c; // durumda, M1'in kullandığı son kontrol geri döner
    p.name = isimler.get(p.index) ?? p.name;
  }
  demo.say("g-m1");
  const dunya: WorldBoardState = {
    phase: "playing",
    timeLeft_s: Math.max(0, 300 - m1.tick / 30),
    players: oyun.players.map((p) => ({ no: p.index, team: p.index % 4, tone: p.index % 2, x: p.pose.x, z: p.pose.y, heading: p.pose.heading, speed: p.pose.speed, inGame: true, fallen: false, carrying: false, bot: !isimler.has(p.index), findMe: false })),
    deliveries: [],
    obstacles: [{ segment: 12, type: "road_work", lane: 0 }],
    quake: null,
  };
  tahta.setWorldState(dunya);
  hub!.publish({ tick: f.tick, game: f.game });
  if (m1.tick % 15 === 0) hub!.metrics(m1.metrics());

  if (Date.now() - sonKontrolYazi > 400) {
    sonKontrolYazi = Date.now();
    demo.yayinla("canli", {
      oyuncular: server.registry.players().map((p) => ({ no: p.playerNo, ad: p.name, bagli: p.connected, takim: takimlar.get(p.playerKey), kontrol: sonKontrol.get(p.playerNo), net: hub!.measures().find((m) => m.playerNo === p.playerNo) })),
      yayin: hub!.stats(),
      kuyruk: queue.totals,
      denetci: inbound!.checker.stats,
      sinir: inbound!.limiter.stats,
      tahta: { ...tahta.metrics(), netem: { up: netem.get("board", "up"), down: netem.get("board", "down") }, sahte: emu ? { bagli: emu.connected, durum: emu.states.length, titresim: emu.vibrates.length } : null },
    });
    const s = tahta.metrics().statesSent;
    if (s > tahtaDurum) {
      demo.say("o-tahta-udp", undefined, s - tahtaDurum);
      tahtaDurum = s;
    }
  }
}
let tahtaDurum = 0;

// --- saniyelik ağ örneği: hepsi M2'nin kendi sayaçlarından ------------------
let once = { durum: 0, bayt: 0, gelen: 0, red: 0, gonderilen: 0, tekrar: 0 };
let izlenen: BoardEmu | null = null;
let ufuk = 0; // sahte tahtaya ulaşan en yeni paketin numarası
let okunan = 0; // emu.states içinde işlenen kayıt sayısı
const paketler: string[] = []; // son 150 UDP durum paketi: "1" ulaştı, "0" kayboldu
function ornekAl(): void {
  const yayin = hub!.stats();
  const m = tahta.metrics();
  const simdi = {
    durum: yayin.phoneSends, bayt: yayin.bytesOut, gelen: gelenToplam,
    red: inbound!.checker.stats.refused + inbound!.limiter.stats.tooBig + inbound!.limiter.stats.tooMany,
    gonderilen: m.statesSent, tekrar: m.resends,
  };
  if (emu !== izlenen) {
    izlenen = emu;
    ufuk = emu?.states.at(-1)?.seq ?? 0;
    okunan = emu?.states.length ?? 0;
    paketler.length = 0;
  }
  let ulasan: number | null = null;
  let kaybolan: number | null = null;
  if (emu) {
    // Sıra numarasındaki boşluk = yolda kaybolan (ya da geç kalıp atılan) paket.
    const yeni = emu.states.slice(okunan).map((x) => x.seq);
    okunan = emu.states.length;
    ulasan = yeni.length;
    kaybolan = 0;
    for (const seq of yeni) {
      if (ufuk > 0) for (let i = ufuk + 1; i < seq; i++) { paketler.push("0"); kaybolan++; }
      paketler.push("1");
      ufuk = seq;
    }
    paketler.splice(0, Math.max(0, paketler.length - 150));
  }
  const o: Ornek = {
    durum: simdi.durum - once.durum,
    kb: (simdi.bayt - once.bayt) / 1024,
    gelen: simdi.gelen - once.gelen,
    red: simdi.red - once.red,
    ping: server.registry.players().filter((p) => p.connected).flatMap((p) => {
      const conn = server.registry.playerConns().find((c) => c.playerNo === p.playerNo);
      const n = conn ? hub!.measures().find((x) => x.playerNo === p.playerNo) : undefined;
      return n ? [{ ad: p.name, ms: n.rttMs }] : [];
    }),
    tahta: {
      gonderilen: simdi.gonderilen - once.gonderilen,
      ulasan, kaybolan,
      gecikme: m.connected ? m.delayMs : null,
      tekrar: simdi.tekrar - once.tekrar,
      seritler: paketler.join(""),
    },
  };
  once = simdi;
  gecmis.push(o);
  if (gecmis.length > 60) gecmis.shift();
  demo.yayinla("ornek", o);
}
const ornekDongu = setInterval(ornekAl, 1000);

const basla = performance.now();
const dongu = setInterval(() => {
  const gereken = Math.floor(((performance.now() - basla) * 30) / 1000);
  while (m1.tick < gereken) tik();
}, 4);

demo.kapaninca(() => {
  clearInterval(dongu);
  clearInterval(ornekDongu);
  feed.stop();
  for (const b of botlar) b.close();
  void emu?.close();
  void tahta.close();
  hub?.close();
  void server.close();
});
console.log(`Telefon: ${server.joinUrl()}  (kod ${server.gameCode.value})\nTahta (ESP32): TCP+UDP ${TAHTA_PORT}`);
