import { $, el, eylem, dinle, bilgiAl, akisEkle, sunumKur, sunum, dugme, grup } from "./ortak.js";
import { grafik, canliGrafik } from "./grafik.js";
import { haritaKur, X } from "./harita.js";
import { kuyrukKur } from "./kuyruk.js";
import { GRUPLAR, acikla } from "./ayarlar.js";

const bilgi = await bilgiAl();
const { plan } = bilgi.ek;
let params = bilgi.ek.params;
const RENK = ["#2a78d6", "#008300", "#4a3aa7", "#eda100"];
const TAKIM = ["Alelade", "Über Eats", "Götür", "Zigros Yemek"];
const ASAMA = { lobby: "Lobi", countdown: "Geri sayım", playing: "Oyun", paused: "Duraklatıldı", ended: "Bitti" };
const ENGEL = { puddle: "su", road_work: "yol çalışması", accident: "kaza", heavy_traffic: "trafik" };
const ENGEL_ADI = { puddle: "Su birikintisi", road_work: "Yol çalışması", accident: "Kaza", heavy_traffic: "Yoğun trafik" };

let durum = { asama: "lobby", oyuncular: [], engeller: [], puan: [0, 0, 0, 0] };
const olaylar = [];
const CEVAP = new Set(["deprem", "depremSonuc", "depremBitti", "katildi", "katilRed", "komutTamam", "komutRed", "paramGitti", "dustu", "kaldir", "bul", "koptu", "dondu", "bot", "bitti", "teslim", "sifir"]);
const SERIT = new Set(["deprem", "depremSonuc", "katildi", "katilRed", "komutTamam", "komutRed", "paramGitti", "dustu", "bul", "koptu", "dondu", "sifir", "asama", "bitti", "engelBitti"]);
dinle("olay", (o) => {
  olaylar.push(o);
  if (CEVAP.has(o.tip)) akisEkle($("cevaplar"), o.metin, o.sinif, 6);
  if (SERIT.has(o.tip)) sunum.cikti(o.metin, o.sinif);
  akisEkle($("olaylar"), o.metin, o.sinif, 7);
});

async function komut(yazi, name, args) {
  const r = await eylem("komut", { yazi, name, args });
  if (r.params) { params = r.params; listeCiz(); ayarSec(secili, true); }
  return r;
}
const katil = (ad, takim) => eylem("katil", { ad, takim });
const alan = (yazi, e) => el("label", {}, yazi, e);
const secim = (id, secenekler) => el("select", { id }, ...secenekler.map(([v, y]) => el("option", { value: String(v) }, y)));
const kmt = (ad, alt, name, args, tur) => dugme(ad, alt, () => komut(ad, name, args), tur);

/* ------------------------------------------------ harita ------------------------------------------------ */
const canvas = $("harita");
const H = haritaKur(canvas, plan);
let arac = "puddle", serit = 0, imlec = null, engelModu = false, depremModu = false;
const yaricap = 13;

function ciz() {
  const c = H.c, d = durum;
  H.zemin();
  c.textAlign = "center"; c.textBaseline = "middle";
  for (const s of plan.stores) { c.fillStyle = RENK[s.team]; c.fillRect(X(s.pickup.x) - 16, X(s.pickup.z) - 16, 32, 32); c.fillStyle = "#fff"; c.font = "bold 15px system-ui"; c.fillText("D", X(s.pickup.x), X(s.pickup.z)); }
  for (const e of d.engeller) {
    const p = H.nokta(e.segment, e.pos);
    if (e.lane === 0 && e.type === "road_work") { c.strokeStyle = "rgba(239,68,68,.55)"; c.lineWidth = 24; H.cizgi(e.segment); }
    if (e.source === "quake") continue;
    c.fillStyle = e.type === "puddle" ? "#38bdf8" : e.type === "heavy_traffic" ? "#f59e0b" : "#ef4444";
    c.fillRect(X(p.x) - yaricap, X(p.z) - yaricap, 2 * yaricap, 2 * yaricap);
    c.fillStyle = "#fff"; c.font = "bold 17px system-ui"; c.fillText(ENGEL[e.type] + (e.lane ? ` · şerit ${e.lane}` : ""), X(p.x), X(p.z) - 25);
  }
  if (depremModu) {
    c.strokeStyle = "rgba(255,255,255,.35)"; c.lineWidth = 2; c.setLineDash([4, 6]);
    for (let i = 0; i < 9; i++) {
      const x = X(((i % 3) * 500) / 3), z = X((Math.floor(i / 3) * 500) / 3), boy = X(500 / 3) - X(0);
      if (i === bolge || bolge === -1) { c.fillStyle = "rgba(255,255,255,.07)"; c.fillRect(x, z, boy, boy); }
      c.strokeRect(x, z, boy, boy);
      c.fillStyle = "#fff"; c.font = "bold 22px system-ui"; c.fillText(String(i), x + 24, z + 24);
    }
    c.setLineDash([]);
  }
  if (d.deprem) {
    const r = X(d.deprem.r) - X(0);
    c.beginPath(); c.arc(X(d.deprem.x), X(d.deprem.z), r, 0, 7);
    c.fillStyle = "rgba(239,68,68,.22)"; c.fill(); c.strokeStyle = "#ef4444"; c.lineWidth = 4; c.stroke();
    c.fillStyle = "#fff"; c.font = "bold 22px system-ui"; c.fillText(`Deprem ${d.deprem.guc} · ${Math.ceil(d.deprem.kalan)} s`, X(d.deprem.x), X(d.deprem.z));
  }
  for (const p of d.oyuncular) {
    if (p.x === undefined) continue;
    if (p.paket) { c.strokeStyle = RENK[p.takim]; c.lineWidth = 2; c.setLineDash([7, 6]); c.beginPath(); c.moveTo(X(p.x), X(p.z)); c.lineTo(X(p.hedef.x), X(p.hedef.z)); c.stroke(); c.setLineDash([]); c.strokeRect(X(p.hedef.x) - 8, X(p.hedef.z) - 8, 16, 16); }
    c.beginPath(); c.arc(X(p.x), X(p.z), p.insan ? 15 : 10, 0, 7);
    c.fillStyle = p.bulYaniyor ? "#fff" : RENK[p.takim]; c.fill();
    c.lineWidth = 4; c.strokeStyle = p.ceza > 0 ? "#ef4444" : p.paket ? "#fff" : "#1f262f"; c.stroke();
    if (p.insan) { c.fillStyle = "#fff"; c.font = "bold 18px system-ui"; c.fillText(p.ceza > 0 ? `${p.ad} · ceza ${Math.ceil(p.ceza)}` : p.ad, X(p.x), X(p.z) - 27); }
  }
  if (engelModu && imlec) {
    c.strokeStyle = arac === "sil" ? "#f87171" : "#fff"; c.lineWidth = 3; c.setLineDash([6, 4]);
    if (arac === "kapat") { c.globalAlpha = 0.6; c.lineWidth = 12; H.cizgi(imlec.segment); c.globalAlpha = 1; }
    else c.strokeRect(X(imlec.x) - 16, X(imlec.z) - 16, 32, 32);
    c.setLineDash([]);
  }
}
const silinecek = (n) => durum.engeller.filter((e) => e.segment === n.segment).sort((a, b) => Math.abs(a.pos - n.pos) - Math.abs(b.pos - n.pos))[0];
canvas.onmousemove = (e) => {
  if (!engelModu) return;
  const m = H.metre(e);
  imlec = H.enYakin(m.x, m.z);
  $("engelIpucu").textContent = imlec ? `Yol ${imlec.segment}, yerin %${Math.round(imlec.pos * 100)}'i` : "";
  ciz();
};
canvas.onmouseleave = () => { imlec = null; $("engelIpucu").textContent = ""; ciz(); };
canvas.onclick = (e) => {
  if (!engelModu) return;
  const m = H.metre(e), n = H.enYakin(m.x, m.z);
  if (!n) return;
  if (arac === "sil") {
    const hedef = silinecek(n);
    if (!hedef) { sunum.girdi(`Haritada yol ${n.segment}: sil`); sunum.cikti("Bu yolda engel yok", "hata"); return; }
    sunum.girdi(`Haritadan: ${ENGEL_ADI[hedef.type]} kaldır (yol ${hedef.segment})`);
    komut(`${ENGEL_ADI[hedef.type]} kaldır`, "obstacle_remove", { id: hedef.id });
  } else if (arac === "kapat") {
    sunum.girdi(`Haritadan: yol ${n.segment} kapat`);
    komut(`Yol ${n.segment} kapat`, "road_close", { segment: n.segment });
  } else {
    const yazi = `${ENGEL_ADI[arac]}, yol ${n.segment}${serit ? `, şerit ${serit}` : ", tüm yol"}`;
    sunum.girdi(`Haritadan: ${yazi}`);
    komut(yazi, "obstacle_add", { type: arac, segment: n.segment, lane: serit, pos: n.pos });
  }
};

function secici(kap, secenekler, simdiki, sec) {
  kap.replaceChildren(...secenekler.map(([v, y]) => el("button", { class: v === simdiki ? "secili" : "", onclick: () => { sec(v); secici(kap, secenekler, v, sec); } }, y)));
}
secici($("araclar"), [...Object.entries(ENGEL_ADI), ["kapat", "Yolu kapat"], ["sil", "Engel sil"]], arac, (v) => (arac = v));
secici($("seritler"), [[0, "Tüm yol"], [1, "1"], [2, "2"], [3, "3"], [4, "4"]], serit, (v) => (serit = v));
$("engelEk").append(
  kmt("Hatalı örnek: yol 99", "reddedilmeli", "road_close", { segment: 99 }, "kotu"));

/* ------------------------------------------------ deprem ------------------------------------------------ */
const BOLGE = ["Kuzeybatı", "Kuzey", "Kuzeydoğu", "Batı", "Orta", "Doğu", "Güneybatı", "Güney", "Güneydoğu"];
let bolge = 4, guc = 8;
const bolgeYazi = () => (bolge === -1 ? "bütün şehir" : `${BOLGE[bolge]} bölgesi`);
secici($("bolgeler"), [...BOLGE.map((a, i) => [i, `${i} · ${a}`]), [-1, "Bütün şehir"]], bolge, (v) => { bolge = v; ciz(); });
secici($("gucler"), [2, 4, 6, 8, 10].map((g) => [g, String(g)]), guc, (v) => (guc = v));
$("depremEk").append(
  dugme("Admin: deprem başlat", "quake komutu", () => komut(`Deprem, güç ${guc}, ${bolgeYazi()}`, "quake", { mag: guc, zone: bolge }), "ana"),
  dugme("Tahtaya el vur", "M6 yerine taklit olay", () => { sunum.girdi(`Tahtaya el vurma, güç ${guc}, ${bolgeYazi()}`); eylem("elvur", { mag: guc, zone: bolge }); }));

/** Her aşamadan maça geçer: gerekirse lobiye döner, oyuncu yoksa iki oyuncu katar. */
async function macBaslat() {
  if (durum.asama === "ended") await komut("Lobiye dön", "reset");
  if (!durum.oyuncular.some((p) => p.insan)) { await katil("Ali", 0); await katil("Veli", 1); }
  await komut("Maçı başlat", "start");
}
let sonUyari = "";
function engelUyari() {
  const a = durum.asama;
  const gerek = !["playing", "paused"].includes(a);
  if (a === sonUyari) return;
  sonUyari = a;
  for (const [id, ne] of [["engelUyari", "engeli"], ["depremUyari", "depremi"]]) {
    $(id).hidden = !gerek;
    if (!gerek) continue;
    $(id).replaceChildren(`M1 ${ne} yalnız oyun sürerken ya da duraklatılmışken kabul eder. Şu an: ${ASAMA[a]}.`,
      a === "countdown" ? "" : el("button", { class: "buyukdugme ana", onclick: () => { sunum.girdi("Maçı başlat"); macBaslat(); } }, "Maçı başlat"));
  }
}

/* ------------------------------------------------ canlı durum ------------------------------------------------ */
const puanG = canliGrafik($("puanGrafik"), { baslik: "Takım puanları (son 60 saniye)", birim: "puan", enAz: 400, yukseklik: 150 }, TAKIM.map((a, i) => ({ ad: a, renk: RENK[i] })));
setInterval(() => { if (durum.asama === "playing") puanG.ekle(durum.puan); }, 1000);

let sonTakim = "", sonOyuncu = "", sonEngel = "";
// Tablolar yalnız değişince yenilenir, yoksa düğmeye basmak zorlaşır.
function tablolar(d) {
  const oy = d.oyuncular.map((p) => ({
    ...p, oyunda: p.x !== undefined,
    yazi: [p.insan ? (p.bagli ? "oyuncu" : p.bot ? "koptu, bot sürüyor" : `koptu, ${p.bekleme ?? 30} s bekleniyor`) : "bot", p.ceza > 0 ? `ceza ${Math.ceil(p.ceza)} s` : "", p.bulBekle > 0 ? `“Beni bul” ${Math.ceil(p.bulBekle)} s sonra` : ""].filter(Boolean).join(" · "),
    paketYazi: p.paket ? `${p.puan} puanlık` : "–",
  }));
  const a = JSON.stringify(oy.map((p) => [p.no, p.ad, p.takim, p.yazi, p.paketYazi, p.oyunda, p.bagli]));
  if (a !== sonOyuncu) {
    sonOyuncu = a;
    const ver = (yazi, ad, veri) => el("button", { onclick: () => { sunum.girdi(yazi); eylem(ad, veri); } }, yazi.split(": ")[1]);
    $("oyuncuSatir").replaceChildren(...(oy.length ? oy.map((p) => el("tr", {},
      el("td", {}, String(p.no)), el("td", {}, el("b", {}, p.ad)), el("td", {}, TAKIM[p.takim]), el("td", {}, p.yazi), el("td", {}, p.paketYazi),
      el("td", {},
        p.oyunda ? ver(`${p.ad}: Düşür`, "dusur", { no: p.no }) : null,
        p.oyunda ? ver(`${p.ad}: Beni bul`, "bul", { no: p.no }) : null,
        p.oyunda ? el("button", { title: "Seçili engel türünü motorun önündeki yola koyar", onclick: () => {
          const tur = ENGEL_ADI[arac] ? arac : "puddle"; // “Yolu kapat” ya da “Engel sil” seçiliyken su birikintisi
          const yazi = `${p.ad}'in önüne ${ENGEL_ADI[tur].toLowerCase()} koy`;
          sunum.girdi(yazi);
          komut(yazi, "obstacle_ahead", { player: p.no, type: tur });
        } }, "Önüne engel koy") : null,
        p.insan ? ver(`${p.ad}: ${p.bagli ? "Bağlantıyı kopar" : "Geri döndür"}`, "kopma", { no: p.no }) : null,
        !p.oyunda && !p.insan ? "–" : null))) : [el("tr", {}, el("td", { colspan: "6" }, "Henüz oyuncu yok."))]));
  }
  const b = JSON.stringify(d.engeller.map((e) => [e.id, Math.ceil(e.kalan)]));
  if (b !== sonEngel) {
    sonEngel = b;
    const depremYolu = d.engeller.filter((e) => e.source === "quake");
    const tekil = d.engeller.filter((e) => e.source !== "quake");
    const ozet = depremYolu.length ? el("tr", {}, el("td", {}, el("b", {}, "Yol çalışması (deprem)")),
      el("td", { colspan: "3" }, `${depremYolu.length} yol: ${depremYolu.slice(0, 8).map((e) => e.segment).join(", ")}${depremYolu.length > 8 ? "…" : ""} · en geç ${Math.ceil(Math.max(...depremYolu.map((e) => e.kalan)))} s sonra açılır`)) : null;
    $("engelSatir").replaceChildren(...(ozet ? [ozet] : []), ...(tekil.length ? tekil.map((e) => el("tr", {},
      el("td", {}, el("b", {}, ENGEL_ADI[e.type])), el("td", {}, `yol ${e.segment} · ${e.lane ? `şerit ${e.lane}` : "tüm yol"}`), el("td", {}, `${Math.ceil(e.kalan)} s kaldı`),
      el("td", {}, el("button", { onclick: () => { sunum.girdi(`${ENGEL_ADI[e.type]} kaldır (yol ${e.segment})`); komut(`${ENGEL_ADI[e.type]} kaldır`, "obstacle_remove", { id: e.id }); } }, "kaldır")))) : ozet ? [] : [el("tr", {}, el("td", {}, "Yolda engel yok."))]));
  }
}
const kuyrukCiz = kuyrukKur($("kuyruk"), TAKIM, RENK);
dinle("durum", (d) => {
  durum = d;
  kuyrukCiz(d);
  tablolar(d);
  engelUyari();
  $("asama").textContent = ASAMA[d.asama] + (d.asama === "countdown" ? ` ${d.gerisayim}` : "");
  $("kalan").textContent = `${Math.floor(d.kalan / 60)}:${String(d.kalan % 60).padStart(2, "0")}`;
  $("puan").replaceChildren(...d.puan.map((p, i) => el("span", { style: `color:${RENK[i]};margin-right:22px` }, String(p))));
  $("hizYazi").textContent = d.hizKati > 1 ? `· oyun saati ×${d.hizKati}` : "";
  ciz();
  const veri = JSON.stringify(d.oyuncular.map((p) => [p.no, p.ad, p.takim, p.insan, p.bagli, p.bot, p.bekleme]));
  if (veri === sonTakim) return;
  sonTakim = veri;
  $("takimlar").replaceChildren(...TAKIM.map((ad, t) => {
    const uye = d.oyuncular.filter((p) => p.takim === t);
    return el("div", { class: "takim", style: `border-top-color:${RENK[t]}` }, el("h4", {}, `${ad} takım`),
      ...[0, 1].map((i) => {
        const p = uye[i];
        if (!p) return el("div", { class: "yer bos" }, "boş yer");
        return el("div", { class: "yer" }, p.ad, el("small", {}, !p.insan ? "bot" : p.bagli ? "oyuncu" : p.bot ? "koptu, bot sürüyor" : `koptu, ${p.bekleme ?? 30} s bekleniyor`));
      }));
  }));
});

/* ------------------------------------------------ ayarlar ------------------------------------------------ */
let grupSecili = "game", oyuncuSecili = 0, secili = "game.delivery_bonus", istek = 0;
const bul = (ad) => params.find((p) => p.name === ad);
const gorunen = () => params.filter((p) => p.group === grupSecili && (!["players", "net"].includes(grupSecili) || p.name.split(".")[1] === String(oyuncuSecili)));

function listeCiz() {
  secici($("aGrup"), Object.entries(GRUPLAR), grupSecili, (v) => { grupSecili = v; listeCiz(); ayarSec(gorunen()[0].name); });
  const oyunculu = ["players", "net"].includes(grupSecili);
  $("aOyuncu").hidden = !oyunculu;
  if (oyunculu) secici($("aOyuncu"), [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i, `Oyuncu ${i}`]), oyuncuSecili, (v) => { const son = secili.split(".").slice(2).join("."); oyuncuSecili = v; listeCiz(); ayarSec(gorunen().find((p) => p.name.endsWith(son))?.name ?? gorunen()[0].name); });
  $("aListe").replaceChildren(...gorunen().map((p) => {
    const a = acikla(p);
    return el("li", { class: p.name === secili ? "secili" : "", "data-ad": p.name, onclick: () => ayarSec(p.name) }, el("i", { class: `nokta ${a.durum}` }), el("span", {}, a.ad), el("b", {}, String(p.value)));
  }));
}

function ayarSec(ad, degeriKoru = false) {
  const p = bul(ad), a = acikla(p);
  secili = ad;
  for (const li of $("aListe").children) li.classList.toggle("secili", li.dataset.ad === ad);
  $("aAd").textContent = a.ad;
  $("aTeknik").textContent = p.name;
  $("aNe").textContent = a.ne;
  $("aEtki").textContent = a.etki;
  const adim = p.integer ? 1 : p.max - p.min <= 2 ? 0.05 : p.max - p.min <= 50 ? 0.5 : 1;
  for (const i of [$("aKaydir")]) Object.assign(i, { min: p.min, max: p.max, step: adim });
  if (!degeriKoru) { $("aKaydir").value = p.value; $("aSayi").value = p.value; }
  $("aSinir").textContent = `Şu an: ${p.value} · izin verilen: ${p.min} – ${p.max}${p.integer ? " (tam sayı)" : ""} · sınır dışı değer yazıp “uygula” derseniz M1 reddeder.`;
  grafikCiz();
}

async function grafikCiz() {
  const p = bul(secili), a = acikla(p), kap = $("aGrafik"), n = ++istek, deger = Number($("aSayi").value);
  if (a.durum !== "m1") {
    kap.replaceChildren(...(a.durum === "gonderilir"
      ? [el("div", { class: "etiket" }, "Değerin yolu"), el("div", { class: "akisyolu" }, el("span", {}, "Admin"), el("i", {}, "→"), el("span", { class: "m1" }, "M1: sınır kontrolü"), el("i", {}, "→"), el("span", {}, `${a.modul}: ${deger}`)),
        el("p", { class: "grafiknotu" }, `M1 bu değeri kendisi kullanmaz; kabul edince ${a.modul} modülüne gönderir. Etkisi o modülde görülür. ${a.not}`)]
      : [el("div", { class: "uyari" }, a.not)]));
    return;
  }
  const r = await eylem("etki", { ad: secili, deger });
  if (n !== istek) return;
  if (!r.ok) return kap.replaceChildren(el("div", { class: "uyari" }, `Bu değer kabul edilmez: ${r.error}`));
  const e = r.etki;
  if (!e) return kap.replaceChildren();
  kap.replaceChildren();
  const renkler = ["#9aa3ae", "#2a78d6"];
  if (e.tur === "cizgi" || e.tur === "cubuk") {
    grafik(kap, { baslik: e.baslik, birim: e.birim, xAd: e.xAd, tur: e.tur, yukseklik: 210 }).ciz({ x: e.x, seriler: e.seriler.map((q, i) => ({ ...q, renk: renkler[i], kesik: i === 0 && e.tur === "cizgi" })) });
  } else if (e.tur === "sure") {
    kap.append(el("b", {}, e.baslik), ...[["şimdiki", e.simdi, renkler[0]], ["yeni değer", e.yeni, renkler[1]]].map(([y, v, renk]) =>
      el("div", { class: "surebar" }, el("span", {}, y), el("div", { class: "iz" }, el("div", { style: `width:${(100 * v) / Math.max(e.enCok, v)}%;background:${renk}` })), el("b", {}, `${Math.round(v * 10) / 10} s`))));
  } else {
    const k = 150 / Math.max(16, e.simdi, e.yeni);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 640 320"); svg.setAttribute("style", "width:100%;max-width:640px;display:block");
    svg.innerHTML = `<circle cx="200" cy="160" r="${e.yeni * k}" fill="rgba(42,120,214,.15)" stroke="#2a78d6" stroke-width="2"/><circle cx="200" cy="160" r="${e.simdi * k}" fill="none" stroke="#9aa3ae" stroke-width="2" stroke-dasharray="6 5"/><rect x="193" y="153" width="14" height="14" fill="#131a24"/><text x="390" y="130" font-size="16" fill="#66717f">■ teslimat adresi (ortada)</text><text x="390" y="165" font-size="18" fill="#66717f">şimdiki: ${e.simdi} m (kesik)</text><text x="390" y="200" font-size="18" font-weight="700" fill="#131a24">yeni değer: ${e.yeni} m</text>`;
    kap.append(el("b", {}, e.baslik), svg);
  }
  kap.append(el("p", { class: "grafiknotu" }, e.not));
}

let bekleyen;
const degisti = () => { clearTimeout(bekleyen); bekleyen = setTimeout(grafikCiz, 150); };
$("aKaydir").oninput = () => { $("aSayi").value = $("aKaydir").value; degisti(); };
$("aSayi").oninput = () => { $("aKaydir").value = $("aSayi").value; degisti(); };
$("aGonder").onclick = async () => {
  const p = bul(secili), v = Number($("aSayi").value), yazi = `${acikla(p).ad} = ${v}`;
  sunum.girdi(yazi);
  const r = await komut(yazi, "param_set", { name: secili, value: v });
  if (r.ok) ayarSec(secili);
};
listeCiz();
ayarSec(secili);

/* ------------------------------------------------ oyuncu ve maç formları ------------------------------------------------ */
$("fKatil").append(
  grup("Oyuncu kat (istediğiniz isim ve takım)",
    alan("İsim", el("input", { id: "ad", value: "Ali", size: "14" })), alan("Takım", secim("takim", TAKIM.map((a, i) => [i, `${a} (${i})`]))),
    dugme("Katıl", "join isteği", () => { sunum.girdi(`${$("ad").value} → ${TAKIM[$("takim").value]} takımına katılmak istiyor`); katil($("ad").value, +$("takim").value); }, "ana")),
  grup("Hazır oyuncular", ...[["Ali", 0], ["Veli", 0], ["Ayşe", 0], ["Can", 1], ["Elif", 2]].map(([a, tk]) => dugme(`${a} → ${TAKIM[tk]}`, "", () => katil(a, tk))),
    el("span", { class: "ipucu" }, "Bir takımda en fazla 2 oyuncu olabilir.")));
$("fMac").append(
  grup("Maç komutları (her aşamada basılabilir; yanlış aşamada M1 reddeder)",
    kmt("Başlat", "start", "start", undefined, "ana"), kmt("Duraklat", "pause", "pause"), kmt("Devam et", "resume", "resume"),
    kmt("Bitir", "end", "end"), kmt("Lobiye dön", "reset", "reset"), kmt("Yeni oyun kodu", "new_code", "new_code"), kmt("Bütün ayarları başlangıca döndür", "param_reset", "param_reset")));

const ayarDugmesi = (ad, name, value, yazi) => kmt(`${ad}: ${yazi}`, "", "param_set", { name, value });
$("fKuyruk").append(
  grup("Maç", dugme("Maçı başlat", "oyuncu yoksa Ali ve Veli katılır, boş yerlere bot gelir", macBaslat, "ana"), kmt("Bitir", "end", "end")),
  grup("Kuyruk ayarları (hemen uygulanır)",
    ...[5, 30, 60].map((v) => ayarDugmesi("Yeni paket", "game.queue_every_s", v, `${v} s'de bir`)),
    ...[2, 5, 10].map((v) => ayarDugmesi("Kuyruk boyu", "game.queue_size", v, String(v))),
    el("span", { class: "ipucu" }, "Yeni aralık, yoldaki paket geldikten sonra başlar. Paketi kaçırmayı görmek için kuyruk boyunu 2, aralığı 5 saniye yapın.")));

for (const b of document.querySelectorAll("[data-hiz]")) b.onclick = () => { sunum.girdi(`Oyun saati: ${b.textContent}`); sunum.cikti("Demo saati değişti"); eylem("hiz", { kat: +b.dataset.hiz }); };
$("sifirla").onclick = async () => { sunum.girdi("Demoyu sıfırla"); const r = await eylem("sifirla"); params = r.params; listeCiz(); ayarSec(secili); olaylar.length = 0; $("olaylar").replaceChildren(); };

sunumKur(bilgi, [
  { ad: "Oyuncular ve lobi", aciklama: "Oyuncu katın; her oyuncunun bağlantısını koparıp geri döndürebilirsiniz.", goster: ["durum", "fKatil", "oyuncular", "takimlar", "akis"] },
  { ad: "Maç akışı", aciklama: "Başlat, duraklat, devam et, bitir, sıfırla.", goster: ["durum", "fMac", "takimlar", "harita"] },
  { ad: "Teslimat, düşme ve bot", aciklama: "Haritada paket ve teslimatı izleyin; oyunculara düşme ve bağlantı olayı verin.", goster: ["durum", "oyuncular", "harita", "puanGrafik"] },
  { ad: "Paket kuyruğu", aciklama: "Depoya gelen, bekleyen, kuryenin aldığı, teslim edilen ve kaçan paketleri takım takım izleyin.", goster: ["durum", "kuyruk", "fKuyruk", "harita"] },
  { ad: "Engeller", aciklama: "Aracı seçip haritada yola tıklayın.", goster: ["durum", "fEngel", "harita"] },
  { ad: "Deprem", aciklama: "Bölgeyi ve gücü seçin; admin düğmesiyle ya da tahtaya el vurarak depremi başlatın.", goster: ["fDeprem", "harita"] },
  { ad: "Ayarlar", aciklama: "Bir ayar seçin: ne işe yaradığını okuyun, kaydırıcıyla değeri değiştirip etkisini görün, sonra uygulayın.", goster: ["ayar"] },
], { sonIslem: true, senaryolar: true, secildi: (ad) => { depremModu = ad === "Deprem"; engelModu = ad === "Engeller"; canvas.classList.toggle("secilir", engelModu); $("engelKart").hidden = !engelModu && !depremModu; imlec = null; ciz(); } });
