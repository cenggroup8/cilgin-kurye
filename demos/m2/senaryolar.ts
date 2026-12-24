// M2 senaryoları. Katılım, mesaj kontrolü, yayın ve ağ emülatörü gerçek M2 kodudur;
// telefonlar, oyun (M1), tahta, hatlar ve saat sahte veridir. Ağ portu açılmaz.
import { createInbound } from "../../M2-network/src/codec/inbound.js";
import { LIMITS } from "../../M2-network/src/codec/limits.js";
import { StateBroadcaster } from "../../M2-network/src/broadcast/stateBroadcaster.js";
import { GameCode } from "../../M2-network/src/http/gameCode.js";
import { NetemQueue, seededRandom } from "../../M2-network/src/netem/netem.js";
import { InputQueue } from "../../M2-network/src/queue/inputQueue.js";
import { SessionRegistry } from "../../M2-network/src/session/registry.js";
import type { Session } from "../../M2-network/src/session/types.js";
import { FakeM1 } from "../../M2-network/test/fakes/fakeM1.js";
import { githubKaynak, Red, senaryoMotoru, yazici, type Senaryo } from "../ortak/senaryo.js";

/** Sunucunun oyun kodu (sahte, sabit). */
const KOD = 482913;
const NEDEN: Record<string, string> = {
  out_of_range: "değer sınır dışında", not_your_player: "başkasının motorunu sürmeye çalışıyor", too_many: "çok sık mesaj",
  bad_code: "oyun kodu yanlış", full: "oyun dolu (en çok 8 oyuncu)", bad_field: "eksik ya da yanlış alan", bad_message: "okunamayan mesaj",
};
const neden = (r: string) => `${r} (${NEDEN[r] ?? "hata"})`;
const tam = (v: number, lo: number, hi: number, ad: string) => {
  if (!Number.isInteger(v) || v < lo || v > hi) throw new Red(`${ad} ${lo}–${hi} arası tam sayı olmalı`);
  return v;
};
const arada = (v: number, lo: number, hi: number, ad: string) => {
  if (v < lo || v > hi) throw new Red(`${ad} ${lo}–${hi} arası olmalı`);
  return v;
};
const oturum = (playerNo: number): Session => ({ connId: 1, role: "player", playerKey: "tel-0", playerNo, team: 0, lastSeq: -1, msgsIn: 0, bytesIn: 0, openedAt: 0 });

/** M2-2'nin gelen hattı: sınır → kontrol → giriş kuyruğu. Telefona giden cevaplar toplanır. */
function hat(simdi: () => number = () => 0) {
  const queue = new InputQueue();
  const cevaplar: { t: string; reason?: string; ref?: string }[] = [];
  const inbound = createInbound({ queue, now: simdi, send: (_c, m) => cevaplar.push(m as { t: string; reason?: string }) });
  return { queue, cevaplar, inbound };
}

const kaynak = (dosya: string, tanim: string) => githubKaynak(`M2-network/src/${dosya}.ts`, tanim);
const katilimKaynagi = kaynak("session/registry", "hello(connId:");
const kontrolKaynagi = kaynak("codec/checker", "private inner(");
const mesajKaynagi = kaynak("codec/inbound", "onMessage(session, raw)");
const sinirKaynagi = kaynak("codec/limits", "admit(connId:");
const yayinKaynagi = kaynak("broadcast/stateBroadcaster", "publish(frozen:");
const agKaynagi = kaynak("netem/netem", "push(msg:");

const SENARYOLAR: Senaryo<void>[] = [
  {
    id: "katilim",
    ad: "1 · Telefonlar katılır",
    parca: "M2-1 oturum ve katılım",
    soru: "9. telefon ya da yanlış oyun kodu gelirse ne olur?",
    sahte: [`Sunucunun oyun kodu: ${KOD}`, "Sahte telefonlar sırayla “hello” (anahtar, ad, kod) ve “join” (takım) gönderir", "Sonra 0. oyuncunun bağlantısı kopar ve aynı anahtarla geri gelir"],
    alanlar: [
      { ad: "telefon", etiket: "Katılmayı deneyen telefon sayısı (1–12)", a: 8, b: 9, kaynak: katilimKaynagi },
      { ad: "kod", etiket: "Telefonların yazdığı oyun kodu", a: KOD, b: KOD, kaynak: kaynak("http/gameCode", "matches(input:") },
    ],
    calistir(_, g) {
      const n = tam(g.telefon!, 1, 12, "telefon sayısı");
      const kod = String(g.kod).padStart(6, "0");
      const { gunluk, yaz } = yazici();
      const queue = new InputQueue();
      const reg = new SessionRegistry(new GameCode(String(KOD)), queue, () => 0);
      let kabul = 0, son = "";
      const redler: string[] = [];
      for (let i = 0; i < n; i++) {
        reg.open(i + 1, "player");
        yaz(0, `GİRDİ  telefon ${i + 1}: hello, kod ${kod}`);
        const r = reg.hello(i + 1, { playerKey: `tel-${i}`, name: `Telefon ${i + 1}`, code: kod });
        if (r.ok) {
          kabul++;
          reg.join(i + 1, i % 4);
          son = `welcome, oyuncu ${r.playerNo}`;
        } else {
          redler.push(r.reason);
          son = `error ${neden(r.reason)}`;
        }
        yaz(0, `ÇIKTI  telefon ${i + 1}'e: ${son}`);
      }
      let donus = "–";
      if (kabul) {
        yaz(30, "GİRDİ  telefon 1'in bağlantısı koptu, aynı anahtarla geri geldi");
        reg.close(1);
        reg.open(100, "player");
        const r = reg.hello(100, { playerKey: "tel-0", name: "Telefon 1", code: kod });
        donus = r.ok ? `oyuncu ${r.playerNo} (aynı numara)` : neden(r.reason);
        yaz(30, `ÇIKTI  telefon 1'e: ${donus}`);
      }
      const m1 = queue.take();
      yaz(30, `ÇIKTI  M1'e giden: ${m1.joins.length} katılım, ${m1.disconnects.length} kopma, ${m1.reconnects.length} geri dönüş`);
      return {
        gunluk,
        ciktilar: [
          ["Kabul edilen telefon", String(kabul), katilimKaynagi],
          ["Reddedilen telefon", redler.length ? `${redler.length}: ${neden(redler[0]!)}` : "0", katilimKaynagi],
          ["Son telefona cevap", son, katilimKaynagi],
          ["M1'e giden katılım", String(m1.joins.length), kaynak("session/registry", "join(connId:")],
          ["Kopan telefon dönünce", donus, katilimKaynagi],
        ],
        ozet: `${n} telefon, kod ${kod}: ${kabul} kabul, ${redler.length} ret, M1'e ${m1.joins.length} katılım`,
      };
    },
  },
  {
    id: "kontrol",
    ad: "2 · Mesaj kontrolü",
    parca: "M2-2 denetleyici ve giriş kuyruğu",
    soru: "Telefon sınır dışı ya da sahte bir kontrol gönderirse M1'e ne gider?",
    sahte: ["Mesajı gönderen telefon 0. oyuncudur", "Mesaja bilerek fazladan bir alan eklenir: hile = 999", "M1 yerine M2'nin giriş kuyruğuna bakılır"],
    alanlar: [
      { ad: "steer", etiket: "Direksiyon steer (−1…1)", a: 0.5, b: 5, kaynak: kontrolKaynagi },
      { ad: "throttle", etiket: "Gaz throttle (0…1)", a: 1, b: 1, kaynak: kontrolKaynagi },
      { ad: "player", etiket: "Mesajda yazan oyuncu numarası", a: 0, b: 0, kaynak: kontrolKaynagi },
    ],
    calistir(_, g) {
      const { gunluk, yaz } = yazici();
      const h = hat();
      const mesaj = { t: "control", seq: 1, throttle: g.throttle!, brake: 0, steer: g.steer!, player: g.player!, hile: 999 };
      yaz(0, `GİRDİ  telefon 0: ${JSON.stringify(mesaj)}`);
      h.inbound.onMessage(oturum(0), mesaj);
      const c = h.cevaplar[0];
      const cevap = c ? `error ${neden(c.reason!)}` : "yok (kabul edildi)";
      const k = h.queue.take().controls[0];
      const giden = k ? JSON.stringify(k) : "hiçbir şey";
      yaz(0, `ÇIKTI  telefona cevap: ${cevap}`);
      yaz(0, `ÇIKTI  M1 kuyruğuna giren: ${giden}`);
      return {
        gunluk,
        ciktilar: [
          ["Telefona cevap", cevap, mesajKaynagi],
          ["M1'e giden kontrol", giden, mesajKaynagi],
          ["Fazladan “hile” alanı", k ? "atıldı, M1'e gitmedi" : "mesaj hiç gitmedi", kaynak("codec/checker", "function pick(")],
          ["Denetçi sayacı", `${h.inbound.checker.stats.passed} geçti, ${h.inbound.checker.stats.refused} reddedildi`, kaynak("codec/checker", "check(session:")],
        ],
        ozet: `steer ${g.steer}, gaz ${g.throttle}, oyuncu ${g.player}: ${k ? "M1'e iletildi" : `reddedildi (${c?.reason})`}`,
      };
    },
  },
  {
    id: "sel",
    ad: "3 · Mesaj seli",
    parca: "M2-2 bağlantı sınırları",
    soru: "Bir telefon sunucuyu mesaja boğarsa ne olur?",
    sahte: ["Sahte telefon 1 saniye boyunca eşit aralıklarla kontrol gönderir (her biri 60 bayt)", `Sınır: telefon başına saniyede ${LIMITS.player.perSecond} mesaj`, "Saat sahte"],
    alanlar: [{ ad: "hiz", etiket: "Telefonun gönderdiği mesaj / saniye (1–2000)", a: 30, b: 300, kaynak: sinirKaynagi }],
    calistir(_, g) {
      const n = tam(g.hiz!, 1, 2000, "mesaj sayısı");
      const { gunluk, yaz } = yazici();
      let ms = 0;
      const h = hat(() => ms);
      const s = oturum(0);
      const gonder = (seq: number) => {
        if (!h.inbound.admit(s, 60)) return false;
        h.inbound.onMessage(s, { t: "control", seq, throttle: 1, brake: 0, steer: 0 });
        return true;
      };
      yaz(0, `GİRDİ  ${n} mesaj, 1 saniye içinde`);
      let ilkRet = 0;
      for (let i = 0; i < n; i++) {
        ms = Math.floor((i * 1000) / n);
        if (!gonder(i + 1) && !ilkRet) {
          ilkRet = i + 1;
          yaz((ms / 1000) * 30, `ÇIKTI  ${ilkRet}. mesaj reddedildi, telefona error too_many`);
        }
      }
      const gecen = h.queue.take().controls.length;
      yaz(30, `ÇIKTI  M1 kuyruğuna giren: ${gecen}, reddedilen: ${n - gecen}`);
      ms = 1500;
      yaz(45, "GİRDİ  telefon yavaşladı: sonraki saniyede 1 mesaj");
      const sonra = gonder(n + 1);
      yaz(45, `ÇIKTI  ${sonra ? "kabul edildi, bağlantı kapanmamış" : "reddedildi"}`);
      return {
        gunluk,
        ciktilar: [
          ["Gelen mesaj", String(n), githubKaynak("demos/m2/senaryolar.ts", "const n = tam(g.hiz!")],
          ["M1'e ulaşan", String(gecen), sinirKaynagi],
          ["Reddedilen", String(n - gecen), sinirKaynagi],
          ["Telefona giden uyarı", `${h.cevaplar.length} kez${h.cevaplar.length ? " (too_many)" : ""}`, kaynak("codec/inbound", "admit(session, bytes)")],
          ["Yavaşlayınca", sonra ? "mesaj yine geçiyor" : "geçmiyor", sinirKaynagi],
        ],
        ozet: `${n} mesaj/s: ${gecen} tanesi M1'e gitti, ${n - gecen} tanesi atıldı`,
      };
    },
  },
  {
    id: "yayin",
    ad: "4 · Durum yayını",
    parca: "M2-3 yayıncı",
    soru: "Telefon sayısı artınca sunucu ne kadar veri gönderir?",
    sahte: ["Sahte M1: 8 motorlu hareketli durum, 1 saniyede 30 tik", "Sahte hatlar: gönderilen baytları sayar", "1 admin sayfası bağlı"],
    alanlar: [{ ad: "telefon", etiket: "Bağlı telefon sayısı (0–8)", a: 2, b: 8, kaynak: yayinKaynagi }],
    calistir(_, g) {
      const n = tam(g.telefon!, 0, 8, "telefon sayısı");
      const { gunluk, yaz } = yazici();
      const telefonlar = Array.from({ length: n }, (_v, i) => i + 1);
      let tik: Uint8Array[] = [];
      let ayni = true, bayt = 0;
      const yayinci = new StateBroadcaster({
        players: () => telefonlar,
        admin: () => 99,
        sendBytes: (conn, b) => { bayt += b.byteLength; if (conn !== 99) tik.push(b); },
      }, { now: () => 0 });
      const m1 = new FakeM1({ players: 8, now: () => 0 });
      yaz(0, `GİRDİ  ${n} telefon bağlı, M1 saniyede 30 durum veriyor`);
      for (let i = 1; i <= 30; i++) {
        tik = [];
        yayinci.publish(m1.frame());
        if (new Set(tik).size > 1) ayni = false;
        if (i === 1 || i === 30) yaz(i, `ÇIKTI  tik ${i}: durum 1 kez kodlandı (${yayinci.stats().stateBytes} bayt), ${tik.length} telefona gitti`);
      }
      const s = yayinci.stats();
      const kb = `${(bayt / 1024).toFixed(0)} KiB`;
      yaz(30, `ÇIKTI  1 saniyede: telefonlara ${s.phoneSends} mesaj, admine ${s.adminSends}, toplam ${kb}`);
      return {
        gunluk,
        ciktilar: [
          ["Bir durumun boyutu", `${s.stateBytes} bayt`, yayinKaynagi],
          ["Her telefona aynı baytlar", n ? (ayni ? "evet, tik başına tek kodlama" : "hayır") : "–", yayinKaynagi],
          ["Telefonlara giden mesaj (1 s)", String(s.phoneSends), yayinKaynagi],
          ["Admine giden durum (1 s)", `${s.adminSends} (${s.adminStateBytes} bayt, küçük hali)`, yayinKaynagi],
          ["Toplam veri (1 s)", kb, yayinKaynagi],
        ],
        ozet: `${n} telefon: ${s.phoneSends} telefon mesajı, saniyede ${kb}`,
      };
    },
  },
  {
    id: "ag",
    ad: "5 · Kötü ağ (tahta hattı)",
    parca: "M2-4 ağ emülatörü",
    soru: "Paket kaybı ve gecikme verince ne kaybolur, ne mutlaka ulaşır?",
    sahte: ["10 saniyede 300 tahta durumu (UDP, kaybolabilir)", "3 titreşim komutu (TCP, kaybolamaz)", "Saat sahte, rastgele tohum sabit"],
    alanlar: [
      { ad: "kayip", etiket: "Paket kaybı % (0–100)", a: 0, b: 30, kaynak: agKaynagi },
      { ad: "gecikme", etiket: "Eklenen gecikme ms (0–2000)", a: 80, b: 80, kaynak: agKaynagi },
    ],
    calistir(_, g) {
      const ayar = { lossPct: arada(g.kayip!, 0, 100, "kayıp"), delayMs: arada(g.gecikme!, 0, 2000, "gecikme"), jitterMs: 0 };
      const { gunluk, yaz } = yazici(1000);
      let simdi = 0;
      const bekleyen: { at: number; fn: () => void }[] = [];
      const scheduler = { now: () => simdi, after: (ms: number, fn: () => void) => void bekleyen.push({ at: simdi + ms, fn }) };
      const ilerle = (t: number) => {
        bekleyen.sort((a, b) => a.at - b.at);
        while (bekleyen.length && bekleyen[0]!.at <= t) { const e = bekleyen.shift()!; simdi = e.at; e.fn(); }
        simdi = t;
      };
      const random = seededRandom(7);
      const gecikmeler: number[] = [];
      let titresim = 0;
      const udp = new NetemQueue<number>((gonderim) => gecikmeler.push(simdi - gonderim), { ordered: false, scheduler, random });
      const tcp = new NetemQueue<number>((no) => { titresim++; yaz(simdi, `ÇIKTI  tahta titreşim komutu ${no}'i aldı`); }, { ordered: true, scheduler, random });
      udp.settings = ayar;
      tcp.settings = ayar;
      yaz(0, `GİRDİ  kayıp %${ayar.lossPct}, gecikme ${ayar.delayMs} ms`);
      let komut = 0;
      for (let i = 0; i < 300; i++) {
        const t = (i * 1000) / 30;
        ilerle(t);
        udp.push(t, true);
        if (i % 100 === 50) { yaz(t, `GİRDİ  titreşim komutu ${++komut} gönderildi`); tcp.push(komut, false); }
        if (i % 60 === 59) yaz(t, `       durum: gönderilen ${udp.stats.pushed}, ulaşan ${udp.stats.delivered}, kaybolan ${udp.stats.dropped}`);
      }
      ilerle(20_000);
      const s = udp.stats;
      const oran = `%${((100 * s.dropped) / s.pushed).toFixed(1)}`;
      const ort = gecikmeler.length ? `${(gecikmeler.reduce((a, b) => a + b, 0) / gecikmeler.length).toFixed(0)} ms` : "–";
      yaz(10_000, `ÇIKTI  ulaşan durum ${s.delivered}/${s.pushed}, kayıp ${oran}, ortalama gecikme ${ort}`);
      return {
        gunluk,
        ciktilar: [
          ["Ulaşan tahta durumu (UDP)", `${s.delivered} / ${s.pushed}`, agKaynagi],
          ["Ölçülen durum kaybı", oran, agKaynagi],
          ["Ortalama gecikme", ort, agKaynagi],
          ["Ulaşan titreşim komutu (TCP)", `${titresim} / 3`, agKaynagi],
        ],
        ozet: `kayıp %${ayar.lossPct}, gecikme ${ayar.delayMs} ms: ${s.delivered}/300 durum, ${titresim}/3 titreşim komutu`,
      };
    },
  },
];

export const m2Senaryolari = senaryoMotoru(SENARYOLAR);
