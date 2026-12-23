import { $, el, eylem, dinle, bilgiAl, akisEkle, sunumKur, sunum, dugme, grup } from "./ortak.js";
import { canliGrafik } from "./grafik.js";

let bilgi = await bilgiAl();
const adresYaz = (ek) => { $("adres").textContent = ek.katilim; $("kod").textContent = ek.kod; $("qr").innerHTML = ek.qr; };

// ---- canlı veri ----
let canli = null;
let tahtaTaban = null, titresimYollanan = 0;

dinle("kayit", (k) => {
  if (k.tur === "netem") return;
  akisEkle($("akis"), k.metin, k.sinif, 8);
  sunum.cikti(k.metin, k.sinif);
});
dinle("ozet", (o) => ($("ozet").textContent = `${o.tik}  →  ${o.kod}`));

let sonCihaz = "";
dinle("canli", (c) => {
  canli = c;
  if (!tahtaTaban && c.tahta.sahte) tahtaSifirla();
  if (!c.tahta.sahte) tahtaTaban = null;
  const veri = JSON.stringify(c.oyuncular.map((o) => [o.no, o.ad, o.bagli, o.takim, o.kontrol?.throttle, o.kontrol?.brake, o.kontrol?.steer, Math.round(o.net?.rttMs ?? -1)]));
  if (veri !== sonCihaz) {
    sonCihaz = veri;
    const tus = (ad, acik) => el("span", { class: acik ? "acik" : "" }, ad);
    $("cihazlar").replaceChildren(...(c.oyuncular.length ? c.oyuncular.map((o) => el("div", { class: `cihaz ${o.bagli ? "" : "kopuk2"}` },
      el("b", {}, `${o.bagli ? "🟢" : "🔴"} ${o.ad}`),
      el("small", {}, `Oyuncu ${o.no} · ${o.takim === undefined ? "takım seçmedi" : `takım ${o.takim}`} · ${o.bagli ? `ping ${o.net ? Math.round(o.net.rttMs) + " ms" : "ölçülüyor"}` : "bağlantı koptu, yeri saklanıyor"}`),
      el("div", { class: "tuslar" }, tus("SOL", o.bagli && o.kontrol?.steer < 0), tus("SAĞ", o.bagli && o.kontrol?.steer > 0), tus("FREN", o.bagli && o.kontrol?.brake > 0), tus("GAZ", o.bagli && o.kontrol?.throttle > 0))))
      : [el("p", {}, "Henüz bağlı telefon yok.")]));
  }
  $("yayin").textContent = `Durum bir kez kodlanır (${c.yayin.stateBytes} bayt), bütün telefonlara aynı baytlar gider.`;
  const t = c.tahta;
  $("tahtaBagli").textContent = t.connected ? `🟢 bağlı${t.sahte ? " (sahte tahta)" : " (ESP32)"}` : "🔴 bağlı değil";
  const a = t.netem.down;
  $("tAg").textContent = a.delayMs || a.jitterMs || a.lossPct ? `${a.delayMs} ms ±${a.jitterMs} · %${a.lossPct} kayıp` : "temiz";
  $("tGecikme").textContent = t.connected && t.delayMs !== null ? `${Math.round(t.delayMs)} ms` : "–";
  if (tahtaTaban && t.sahte) {
    const giden = t.statesSent - tahtaTaban.giden, ulasan = Math.max(0, t.sahte.durum - tahtaTaban.ulasan);
    $("tGiden").textContent = giden;
    $("tUlasan").textContent = ulasan;
    $("tOran").textContent = giden > 30 ? `%${Math.max(0, 100 * (1 - ulasan / giden)).toFixed(0)}` : "–";
    $("tTitresim").textContent = `${titresimYollanan} / ${t.sahte.titresim - tahtaTaban.titresim}`;
  } else {
    $("tGiden").textContent = t.statesSent;
    $("tUlasan").textContent = $("tOran").textContent = "–";
  }
});
// Sayaçlar ağ ayarı her değiştiğinde baştan sayar.
function tahtaSifirla() {
  titresimYollanan = 0;
  tahtaTaban = canli?.tahta.sahte ? { giden: canli.tahta.statesSent, ulasan: canli.tahta.sahte.durum, titresim: canli.tahta.sahte.titresim } : null;
}

// ---- admin: M5'in yaptığı gibi /ws/admin ----
let ws = null, cmdId = 0;
const gonderilen = new Map();
const admin = (m, s = "") => akisEkle($("adminAkis"), m, s, 5);
async function msgpack() {
  if (!window.MessagePack) await new Promise((ok, hata) => document.head.append(el("script", { src: `http://localhost:${bilgi.ek.m2Port}/vendor/msgpack.js`, onload: ok, onerror: hata })));
  return window.MessagePack;
}
async function adminBagli() {
  const mp = await msgpack();
  if (ws?.readyState === 1) return mp;
  ws = new WebSocket(`ws://localhost:${bilgi.ek.m2Port}/ws/admin`);
  ws.binaryType = "arraybuffer";
  await new Promise((ok, hata) => { ws.onopen = ok; ws.onerror = hata; });
  $("adminDurum").textContent = "🟢 bağlı";
  ws.onclose = () => ($("adminDurum").textContent = "bağlantı kapandı");
  ws.onmessage = (e) => {
    const m = mp.decode(new Uint8Array(e.data));
    if (m.t === "reply") {
      const yazi = `${gonderilen.get(m.id)}  ⇒  ${m.ok ? "kabul, M1'e iletildi" : `reddedildi (${m.error})`}`;
      admin(yazi, m.ok ? "iyi" : "hata");
      sunum.cikti(yazi, m.ok ? "iyi" : "hata");
    }
  };
  ws.send(mp.encode({ t: "snapshot_get" }));
  return mp;
}
async function komut(yazi, cmd) {
  const mp = await adminBagli();
  gonderilen.set(++cmdId, yazi);
  ws.send(mp.encode({ t: "cmd", id: cmdId, ...cmd }));
}

// ---- serbest girdiler ----
const alan = (yazi, e) => el("label", {}, yazi, e);
const secim = (id, secenekler) => el("select", { id }, ...secenekler.map(([v, y]) => el("option", { value: String(v) }, y)));
const sayiAlani = (id, deger, adim = "1") => el("input", { id, type: "number", value: String(deger), step: adim });
const v = (id) => Number($(id).value);

$("fBaglan").append(grup("Cihaz bağla",
  dugme("3 sahte telefon aç / kapat", "telefon sayısı yetmezse", () => eylem("botTelefon")),
  dugme("Yeni oyun kodu üret", "eski kodla yeni telefon giremez", async () => { await eylem("yeniKod"); adresYaz((await bilgiAl()).ek); sunum.cikti("Yeni kod üretildi; QR yenilendi", "iyi"); }),
  el("span", { class: "ipucu" }, "Telefondan: QR okutun → isim → Bağlan → takım seçin → tuşları basılı tutun. Sayfayı yenilerseniz aynı oyuncu olarak dönersiniz.")));

const bozuk = (ad, alt, tur) => dugme(ad, alt, () => eylem("bozuk", { tur }), "kotu");
$("fHata").append(grup("Bilgisayardan bozuk mesaj gönder (sahte bir telefon yollar)",
    bozuk("Sınır dışı kontrol", "yanlış değer, başkasının motoru", "bad_control"),
    bozuk("Bilinmeyen mesaj türü", "t = teleport", "unknown_type"),
    bozuk("Türü olmayan mesaj", "t alanı yok", "no_type"),
    bozuk("Okunamayan veri", "MessagePack değil", "not_msgpack"),
    el("span", { class: "ipucu" }, "Aynı denemeler telefondaki “Hileli mesaj dene” düğmeleriyle de yapılabilir. Reddedilen mesaj M1'e gitmez.")));

const kmt = (ad, alt, cmd, tur) => dugme(ad, alt, () => komut(ad, cmd), tur);
$("fAdmin").append(
  grup("Maç komutları", ...[["Başlat", "start"], ["Duraklat", "pause"], ["Devam et", "resume"], ["Bitir", "end"], ["Sıfırla", "reset"], ["Yeni kod", "new_code"]].map(([a, n]) => kmt(a, n, { name: n }))),
  grup("Deprem", alan("Güç (0–10)", sayiAlani("qGuc", 6)), alan("Bölge (0–8, −1 tümü)", sayiAlani("qBolge", 4)),
    dugme("Deprem gönder", "quake", () => komut(`Deprem güç ${v("qGuc")} bölge ${v("qBolge")}`, { name: "quake", args: { mag: v("qGuc"), zone: v("qBolge") } }), "ana")),
  grup("Engel ve yol", alan("Tür", secim("eTur", [["puddle", "Su birikintisi"], ["road_work", "Yol çalışması"], ["accident", "Kaza"], ["heavy_traffic", "Yoğun trafik"]])), alan("Yol no (0–59)", sayiAlani("eYol", 12)),
    dugme("Engel koy", "obstacle_add", () => komut(`Engel koy: yol ${v("eYol")}`, { name: "obstacle_add", args: { type: $("eTur").value, segment: v("eYol"), lane: 1, pos: 0.5 } }), "ana"),
    dugme("Yolu kapat", "road_close", () => komut(`Yol ${v("eYol")} kapat`, { name: "road_close", args: { segment: v("eYol") } }))),
  grup("Ayar", alan("Ayar adı", el("input", { id: "pAd", value: "board.state_hz", size: "22" })), alan("Değer", sayiAlani("pDeger", 10, "any")),
    dugme("Ayarı gönder", "param_set", () => komut(`${$("pAd").value} = ${v("pDeger")}`, { name: "param_set", args: { name: $("pAd").value, value: v("pDeger") } }), "ana")),
  grup("Yanlış komutlar (M2 reddetmeli)", kmt("Olmayan komut", "fly", { name: "fly" }, "kotu"), kmt("Yol 99'u kapat", "sınır 0–59", { name: "road_close", args: { segment: 99 } }, "kotu"), kmt("Deprem güç 50", "sınır 0–10", { name: "quake", args: { mag: 50, zone: 4 } }, "kotu")));

async function agUygula(delayMs, jitterMs, lossPct) {
  for (const yon of ["up", "down"]) await eylem("netem", { yon, delayMs, jitterMs, lossPct });
  tahtaSifirla();
  sunum.cikti(`Ağ ayarı uygulandı: ${delayMs} ms ±${jitterMs}, %${lossPct} kayıp. Sayaçlar baştan sayıyor.`, "iyi");
}
const ag = (ad, alt, d, j, k) => dugme(ad, alt, () => agUygula(d, j, k));
$("fTahta").append(
  grup("Tahta", dugme("Sahte tahtayı bağla / ayır", "ESP32 yoksa", () => eylem("sahteTahta"), "ana")),
  grup("Ağ koşulu (hazır)", ag("Temiz ağ", "gecikme ve kayıp yok", 0, 0, 0), ag("80 ms gecikme", "±20 ms", 80, 20, 0), ag("%30 kayıp", "", 0, 0, 30), ag("%60 kayıp", "çok kötü ağ", 0, 0, 60)),
  grup("Ağ koşulu (istediğiniz değer)", alan("Gecikme (ms)", sayiAlani("nd", 150)), alan("Oynama ± (ms)", sayiAlani("nj", 30)), alan("Kayıp (%)", sayiAlani("nk", 10)),
    dugme("Uygula", "", () => agUygula(v("nd"), v("nj"), v("nk")), "ana")),
  grup("Titreşim komutu (sunucudan tahtaya, TCP)", alan("Güç (0–1)", sayiAlani("tG", 0.4, "0.1")), alan("Süre (ms)", sayiAlani("tS", 200, "50")),
    dugme("Titreşim gönder", "", async () => { if ((await eylem("titret", { duty: v("tG"), ms: v("tS") })).ok) titresimYollanan++; }, "ana")),
  grup("Tahtaya vuruş (tahtadan sunucuya)", alan("Güç (0–10)", sayiAlani("vG", 5)), alan("Bölge (0–8)", sayiAlani("vB", 4)),
    dugme("Sahte tahtaya vur", "deprem olayı", () => eylem("sahteVurus", { mag: v("vG"), zone: v("vB") }), "ana")));

// ---- canlı ağ grafikleri ----
const MAVI = "#2a78d6", ACIK = "#1baf7a", KIRMIZI = "#e34948";
const tg = $("gTelefon"), th = $("gTahta");
const gDurum = canliGrafik(tg, { baslik: "Telefonlara giden durum mesajı", birim: "adet / s", enAz: 40 }, [{ ad: "bütün telefonlara toplam", renk: MAVI }]);
const gKb = canliGrafik(tg, { baslik: "Sunucudan giden veri", birim: "KB / s", enAz: 40 }, [{ ad: "telefon + admin", renk: MAVI }]);
const gGelen = canliGrafik(tg, { baslik: "Sunucuya gelen mesajlar", birim: "adet / s", enAz: 20 }, [{ ad: "gelen", renk: MAVI }, { ad: "reddedilen", renk: KIRMIZI }]);
const PING_RENK = ["#2a78d6", "#008300", "#4a3aa7", "#eda100"];
const gPing = canliGrafik(tg, { baslik: "Telefonların ping'i (en çok 4 telefon)", birim: "ms", enAz: 20 }, PING_RENK.map((renk) => ({ ad: "boş", renk })));
const gPaket = canliGrafik(th, { baslik: "UDP durum paketleri", birim: "adet / s", enAz: 40 }, [{ ad: "gönderilen", renk: MAVI }, { ad: "ulaşan", renk: ACIK }, { ad: "kaybolan", renk: KIRMIZI }]);
const gKayip = canliGrafik(th, { baslik: "Kayıp oranı", birim: "%", enAz: 100 }, [{ ad: "kaybolan / gönderilen", renk: KIRMIZI }]);
const gGecikme = canliGrafik(th, { baslik: "Tahtaya gecikme (gidiş-dönüş)", birim: "ms", enAz: 40 }, [{ ad: "ölçülen", renk: MAVI }]);
const gTekrar = canliGrafik(th, { baslik: "TCP komutunu tekrar gönderme", birim: "adet / s", enAz: 4 }, [{ ad: "cevap gelmediği için tekrar", renk: MAVI }]);

// Her telefon bağlı kaldığı sürece aynı çizgide ve aynı renkte kalır.
const pingYeri = [null, null, null, null];
function ornekEkle(o, ciz = true) {
  gDurum.ekle([o.durum], ciz);
  gKb.ekle([o.kb], ciz);
  gGelen.ekle([o.gelen, o.red], ciz);
  for (let i = 0; i < 4; i++) if (pingYeri[i] && !o.ping.some((p) => p.ad === pingYeri[i])) pingYeri[i] = null;
  for (const p of o.ping) if (!pingYeri.includes(p.ad)) { const bos = pingYeri.indexOf(null); if (bos >= 0) pingYeri[bos] = p.ad; }
  pingYeri.forEach((ad, i) => gPing.ad(i, ad ?? "boş"));
  gPing.ekle(pingYeri.map((ad) => o.ping.find((p) => p.ad === ad)?.ms ?? null), ciz);
  const t = o.tahta;
  gPaket.ekle([t.gonderilen, t.ulasan, t.kaybolan], ciz);
  gKayip.ekle([t.kaybolan === null || t.ulasan + t.kaybolan === 0 ? null : (100 * t.kaybolan) / (t.ulasan + t.kaybolan)], ciz);
  gGecikme.ekle([t.gecikme], ciz);
  gTekrar.ekle([t.tekrar], ciz);
  if (!ciz) return;
  $("serit").replaceChildren(...[...t.seritler].map((c) => el("i", { class: c === "1" ? "" : "kayip", title: c === "1" ? "ulaştı" : "kayboldu" })));
  const kayip = [...t.seritler].filter((c) => c === "0").length;
  $("seritOzet").textContent = t.seritler ? `· son ${t.seritler.length} paketin ${kayip} tanesi kayıp (%${Math.round((100 * kayip) / t.seritler.length)})` : "";
}
(bilgi.ek.gecmis ?? []).forEach((o, i, hepsi) => ornekEkle(o, i === hepsi.length - 1));
dinle("ornek", (o) => ornekEkle(o));

sunumKur(bilgi, [
  { ad: "Cihaz bağlama", aciklama: "Telefon ve bilgisayar aynı ağda. Her telefon ayrı oyuncu olur; kopup dönse de numarası aynı kalır.", goster: ["qr", "fBaglan", "cihazlar", "akis"] },
  { ad: "Canlı kontrol ve yayın", aciklama: "Telefonda basılan tuş burada anında görünür; bütün telefonlar aynı durumu alır.", goster: ["cihazlar", "ozet", "gTelefon", "akis"] },
  { ad: "Canlı ağ grafikleri", aciklama: "Ne gidiyor, ne geliyor, ne kayboluyor: telefon ve tahta ağı yan yana.", goster: ["gTelefon", "gTahta"] },
  { ad: "Hatalı mesajlar", aciklama: "M2 her mesajı kontrol eder; hatalı olan oyuna ulaşmaz.", goster: ["fHata", "akis", "gTelefon", "cihazlar"] },
  { ad: "Admin komutları", aciklama: "Gerçek admin bağlantısı (/ws/admin). İstediğiniz komutu, istediğiniz değerle gönderin.", goster: ["fAdmin", "admin", "akis"] },
  { ad: "LED tahtası ve kötü ağ", aciklama: "Durum UDP ile gider ve kaybolabilir; titreşim ve deprem olayı TCP ile gider, kaybolmaz.", goster: ["fTahta", "gTahta", "tahta", "akis"] },
], { sonIslem: true, senaryolar: true });
adresYaz(bilgi.ek);
